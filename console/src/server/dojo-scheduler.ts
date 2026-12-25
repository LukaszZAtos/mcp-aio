import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type {
  DojoScheduleExecutionRecord,
  DojoScheduledTaskRecord,
  DojoScheduleTriggerSource,
} from '../../agent-env-mcp-server/src/store/dojo-scheduler.js'
import { newSessionId } from '../../agent-env-mcp-server/src/tools/telemetry.js'
import { TERMINAL_RUN_STATUSES } from '../../agent-env-mcp-server/src/store/runs.js'
import type { AgentRunnerManager, ServerEventHub } from './ai-engine.js'
import type { GlobalResourceGovernorService } from './resource-governor.js'

// Runs last at most 90 s. A run this old that no live process tracks was cut off.
const ABANDONED_AFTER_MS = 10 * 60_000
const ABANDONED_SUMMARY = 'The server stopped before this scheduled run finished.'

export interface DojoSchedulerTriggerOutcome {
  task: DojoScheduledTaskRecord | null
  execution: DojoScheduleExecutionRecord
  runId: string | null
  skipped: boolean
}

export class DojoTaskSchedulerService {
  private timer: NodeJS.Timeout | null = null
  private tickBusy = false
  private readonly startedAtMs = Date.now()
  private unsubscribeHub: (() => void) | null = null
  private readonly trackedRunIds = new Set<string>()

  constructor(
    private readonly stores: UnifiedStores,
    private readonly runner: AgentRunnerManager,
    private readonly resourceGovernor: GlobalResourceGovernorService,
    private readonly hub: ServerEventHub,
    private readonly getActiveUiClients: () => number,
  ) {
    this.unsubscribeHub = this.hub.subscribe((evt) => {
      if (evt.type !== 'run_updated') return
      const runId = typeof evt.payload.runId === 'string' ? evt.payload.runId : null
      const status = typeof evt.payload.status === 'string' ? evt.payload.status : null
      if (!runId || !this.trackedRunIds.has(runId)) return
      if (!status || !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(status)) return

      this.trackedRunIds.delete(runId)
      void this.handleRunTerminalStatus(runId, status)
    })
  }

  private async handleRunTerminalStatus(runId: string, status: string, fallbackSummary?: string): Promise<void> {
    try {
      const run = await this.stores.runs.get(runId)
      const outcomeStatus: 'succeeded' | 'failed' = status === 'succeeded' ? 'succeeded' : 'failed'
      const durationMs =
        run?.startedAt && run?.finishedAt
          ? Math.max(0, Date.parse(run.finishedAt) - Date.parse(run.startedAt))
          : 0
      const summary =
        run?.finalOutput?.slice(0, 600) ||
        run?.errorReason ||
        fallbackSummary ||
        `Dojo run ${runId} finished with state ${status}.`

      const changed = await this.stores.dojoScheduler.finalizeExecutionByRunId(runId, {
        status: outcomeStatus,
        summary,
        durationMs,
      })
      if (!changed) return

      // Update any linked workstream whose lastRunId matches this run
      const projects = await this.stores.orchestrator.listProjects()
      for (const proj of projects) {
        const ws = proj.workstreams.find((w) => w.lastRunId === runId)
        if (ws) {
          await this.stores.orchestrator.upsertWorkstream(proj.id, {
            workstreamId: ws.id,
            agentId: ws.agentId,
            status: outcomeStatus === 'succeeded' ? 'done' : 'blocked',
            progressNote: `[Dojo Scheduler] Recurring run finished (${status}).`,
          })
          this.hub.publish('orchestrator_updated', {
            action: 'scheduled_run_finished',
            projectId: proj.id,
            workstreamId: ws.id,
            runId,
            status,
          })
        }
      }

      this.hub.publish('dojo_schedule_updated', { action: 'execution_finished', runId, status })
    } catch {
      // Keep scheduler listener resilient
    }
  }

  /**
   * A restart, or a run that ends before it is recorded, leaves a task marked
   * running without a terminal event. Such a task would never be due again.
   */
  private async reconcileRunningTasks(nowMs: number): Promise<void> {
    const { tasks } = await this.stores.dojoScheduler.listAll()
    for (const task of tasks) {
      if (task.lastStatus !== 'running') continue
      const abandoned = !(nowMs - Date.parse(task.lastRunAt ?? '') < ABANDONED_AFTER_MS)
      if (!task.lastRunId) {
        if (abandoned) await this.stores.dojoScheduler.failAbandonedStart(task.id, task.lastRunAt, ABANDONED_SUMMARY)
        continue
      }
      const run = await this.stores.runs.get(task.lastRunId)
      if (run && TERMINAL_RUN_STATUSES.has(run.status)) {
        this.trackedRunIds.delete(run.id)
        await this.handleRunTerminalStatus(run.id, run.status)
      } else if (abandoned && !this.trackedRunIds.has(task.lastRunId)) {
        await this.handleRunTerminalStatus(task.lastRunId, 'failed', ABANDONED_SUMMARY)
      }
    }
  }

  startBackgroundLoop(intervalMs = 15_000): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      if (this.tickBusy) return
      // R196 (L7): a background tick must never surface as an unhandled
      // rejection; the safe logger keeps error details out of logs.
      void this.tickDueTasks(Date.now(), 'cron_tick').catch((error: unknown) => {
        this.logTickFailure(error)
      })
    }, Math.max(2_000, intervalMs))
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.unsubscribeHub) {
      this.unsubscribeHub()
      this.unsubscribeHub = null
    }
  }

  isLoopActive(): boolean {
    return this.timer !== null
  }

  async tickDueTasks(
    nowMs = Date.now(),
    triggerSource: DojoScheduleTriggerSource = 'cron_tick',
  ): Promise<{ checkedAt: string; offlineMode: boolean; triggered: DojoSchedulerTriggerOutcome[] }> {
    if (this.tickBusy) {
      return {
        checkedAt: new Date(nowMs).toISOString(),
        offlineMode: this.getActiveUiClients() === 0,
        triggered: [],
      }
    }
    this.tickBusy = true
    try {
      await this.reconcileRunningTasks(nowMs)
      const due = await this.stores.dojoScheduler.listDueTasks(nowMs)
      const triggered: DojoSchedulerTriggerOutcome[] = []
      for (const candidate of due) {
        const task = await this.stores.dojoScheduler.markTaskStarted(candidate.id, nowMs, {
          onlyDue: true,
          schedulerStartedAt: this.startedAtMs,
        })
        if (!task) continue
        const effectiveSource: DojoScheduleTriggerSource =
          task.projectId && this.getActiveUiClients() === 0 && triggerSource === 'cron_tick'
            ? 'orchestrator_offline'
            : triggerSource
        const outcome = await this.executeScheduledTask(task, effectiveSource)
        triggered.push(outcome)
      }
      return {
        checkedAt: new Date(nowMs).toISOString(),
        offlineMode: this.getActiveUiClients() === 0,
        triggered,
      }
    } catch (error) {
      // R196 (L7): store/governor failures stop nothing; the tick answers an
      // empty result and the next timer tick runs normally.
      this.logTickFailure(error)
      return {
        checkedAt: new Date(nowMs).toISOString(),
        offlineMode: this.getActiveUiClients() === 0,
        triggered: [],
      }
    } finally {
      this.tickBusy = false
    }
  }

  private logTickFailure(error: unknown): void {
    // Safe log: only the error class name and a string error code, never the
    // message, task arguments, paths or secrets.
    const name = error instanceof Error && error.name ? error.name : 'Error'
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === 'string' ? rawCode : null
    console.error(`[dojo-scheduler] tick failed (${name}${code ? `, code ${code}` : ''})`)
  }

  async triggerTaskNow(
    taskId: string,
    triggerSource: DojoScheduleTriggerSource = 'manual_ui',
  ): Promise<DojoSchedulerTriggerOutcome> {
    const task = await this.stores.dojoScheduler.getTask(taskId)
    if (!task) {
      throw new Error(`No Dojo schedule task "${taskId}" found.`)
    }
    const claimed = await this.stores.dojoScheduler.markTaskStarted(taskId)
    if (!claimed) throw new Error(`Dojo schedule task "${taskId}" is already running.`)
    return this.executeScheduledTask(claimed, triggerSource)
  }

  async triggerProjectScheduledTasks(
    projectId: string,
    options?: { onlyDue?: boolean; triggerSource?: DojoScheduleTriggerSource },
  ): Promise<{ projectId: string; offlineMode: boolean; triggered: DojoSchedulerTriggerOutcome[] }> {
    const project = await this.stores.orchestrator.getProject(projectId)
    if (!project) {
      throw new Error(`No orchestrator project "${projectId}" found.`)
    }
    const nowMs = Date.now()
    const { tasks } = await this.stores.dojoScheduler.listAll(projectId)
    const candidates = tasks.filter((t) => {
      if (!t.enabled) return false
      if (t.lastStatus === 'running') return false
      if (options?.onlyDue) {
        return Boolean(t.nextRunAt && Date.parse(t.nextRunAt) <= nowMs)
      }
      return true
    })

    const source = options?.triggerSource ?? 'orchestrator_offline'
    const triggered: DojoSchedulerTriggerOutcome[] = []
    for (const candidate of candidates) {
      const task = await this.stores.dojoScheduler.markTaskStarted(candidate.id, nowMs, { onlyDue: options?.onlyDue })
      if (!task) continue
      triggered.push(await this.executeScheduledTask(task, source))
    }
    return {
      projectId,
      offlineMode: this.getActiveUiClients() === 0,
      triggered,
    }
  }

  private async executeScheduledTask(
    task: DojoScheduledTaskRecord,
    triggerSource: DojoScheduleTriggerSource,
  ): Promise<DojoSchedulerTriggerOutcome> {
    const offlineExecution = this.getActiveUiClients() === 0
    let scopedPrompt = task.prompt
    let boundSessionId = newSessionId()
    let allowedGroups = [...task.allowedToolGroups]
    let linkedProjectName: string | null = null
    let linkedWsAgentId: string | null = null

    if (task.projectId) {
      const project = await this.stores.orchestrator.getProject(task.projectId)
      if (!project) {
        const res = await this.stores.dojoScheduler.recordExecutionStarted({
          taskId: task.id,
          runId: null,
          triggerSource,
          offlineExecution,
          status: 'skipped_paused',
          summary: `Orchestrator project "${task.projectId}" does not exist — the run was skipped.`,
        })
        this.hub.publish('dojo_schedule_updated', { action: 'task_skipped', taskId: task.id })
        return { ...res, runId: null, skipped: true }
      }

      linkedProjectName = project.name
      if (project.status === 'paused' || project.status === 'completed') {
        const res = await this.stores.dojoScheduler.recordExecutionStarted({
          taskId: task.id,
          runId: null,
          triggerSource,
          offlineExecution,
          status: 'skipped_paused',
          summary: `Project "${project.name}" has state ${project.status} — the schedule is paused.`,
        })
        this.hub.publish('dojo_schedule_updated', { action: 'task_skipped', taskId: task.id })
        return { ...res, runId: null, skipped: true }
      }

      const governorReport = await this.resourceGovernor.computeReport(project.id)
      const govSnap = governorReport.projects[0]
      const targetWs = task.workstreamId
        ? project.workstreams.find((w) => w.id === task.workstreamId || w.agentId === task.workstreamId)
        : undefined

      if (targetWs) {
        linkedWsAgentId = targetWs.agentId
        if (targetWs.governorAction === 'paused_by_governor' || targetWs.status === 'paused') {
          const res = await this.stores.dojoScheduler.recordExecutionStarted({
            taskId: task.id,
            runId: null,
            triggerSource,
            offlineExecution,
            status: 'skipped_paused',
            summary: `Workstream ${targetWs.agentId} jest wstrzymany (${targetWs.governorAction !== 'none' ? 'Global Resource Governor' : 'stan paused'}).`,
          })
          this.hub.publish('dojo_schedule_updated', { action: 'task_skipped', taskId: task.id })
          return { ...res, runId: null, skipped: true }
        }
        allowedGroups = Array.from(new Set([...allowedGroups, ...(targetWs.allowedToolGroups ?? []), 'orchestrator']))
        const peerBlocked = project.workstreams
          .filter((p) => p.id !== targetWs.id && p.ownedPaths.length > 0)
          .flatMap((p) => p.ownedPaths.map((pt) => `${pt} (${p.agentId})`))
        scopedPrompt = [
          `[DOJO TASK SCHEDULER${offlineExecution ? ' · OFFLINE MODE' : ''} | Project: ${project.name} (${project.id})]`,
          `[Workstream: ${targetWs.agentName} (${targetWs.agentId}) | Priorytet: ${task.priority}]`,
          `Exclusive write paths (ownedPaths): ${targetWs.ownedPaths.join(', ') || '(none)'}`,
          `Edit ban (taken by others): ${peerBlocked.join(', ') || 'none'}`,
          '',
          task.prompt,
        ].join('\n')

        await this.stores.orchestrator.upsertWorkstream(project.id, {
          workstreamId: targetWs.id,
          agentId: targetWs.agentId,
          status: 'running',
          boundSessionId,
          progressNote: `[Dojo scheduler${offlineExecution ? ' · offline' : ''}] Running task "${task.name}".`,
        })
      } else if (
        govSnap &&
        govSnap.throttlingActive &&
        govSnap.budget.autoThrottleNonCritical &&
        (task.priority === 'low' || task.priority === 'normal')
      ) {
        const res = await this.stores.dojoScheduler.recordExecutionStarted({
          taskId: task.id,
          runId: null,
          triggerSource,
          offlineExecution,
          status: 'skipped_budget',
          summary: `The Global Resource Governor is throttling the non-critical tasks of the project "${project.name}" (${govSnap.effectiveUtilizationPct}% use).`,
        })
        this.hub.publish('dojo_schedule_updated', { action: 'task_throttled', taskId: task.id })
        return { ...res, runId: null, skipped: true }
      } else {
        allowedGroups = Array.from(new Set([...allowedGroups, 'orchestrator']))
        scopedPrompt = [
          `[DOJO TASK SCHEDULER${offlineExecution ? ' · OFFLINE MODE' : ''} | Project: ${project.name} (${project.id})]`,
          task.prompt,
        ].join('\n')
      }
    }

    try {
      const { run } = await this.runner.startRun({
        sessionId: boundSessionId,
        title: `[Scheduler${offlineExecution ? '·Offline' : ''}] ${task.name}`,
        prompt: scopedPrompt,
        skillSlug: task.skillSlug,
        providerId: task.providerId,
        model: task.model,
        allowedToolGroups: allowedGroups,
        maxSteps: task.maxSteps,
        maxDurationMs: 90_000,
        maxTokenBudget: task.maxTokenBudget,
      })

      if (task.projectId) {
        if (linkedWsAgentId) {
          await this.stores.orchestrator.upsertWorkstream(task.projectId, {
            agentId: linkedWsAgentId,
            boundSessionId: run.sessionId,
            lastRunId: run.id,
          })
        }
        await this.stores.orchestrator.postMessage(task.projectId, {
          fromAgent: 'dojo-scheduler',
          toAgent: linkedWsAgentId ?? 'all',
          kind: 'status_update',
          content: `[Dojo Task Scheduler${offlineExecution ? ' · OFFLINE' : ''}] Triggered task "${task.name}" (${task.cronExpr ?? `every ${task.intervalMinutes} min`}) -> run ${run.id}.`,
        })
        await this.stores.interactionLogs.record({
          projectId: task.projectId,
          workstreamId: task.workstreamId,
          sessionId: run.sessionId,
          fromAgent: 'dojo-scheduler',
          toAgent: linkedWsAgentId ?? 'orchestrator',
          speakerRole: 'system',
          kind: 'task_partition',
          tool: 'dojo_schedule_trigger',
          content: `The orchestrator triggered the recurring Dojo task "${task.name}" (${offlineExecution ? 'offline mode — no active UI clients' : 'active mode'}) -> run ${run.id}.`,
          source: 'orchestrator',
        })
        this.hub.publish('orchestrator_updated', {
          action: 'scheduled_run_started',
          projectId: task.projectId,
          taskId: task.id,
          runId: run.id,
        })
      }

      const recorded = await this.stores.dojoScheduler.recordExecutionStarted({
        taskId: task.id,
        runId: run.id,
        triggerSource,
        offlineExecution,
        status: 'started',
        summary: `Uruchomiono przebieg Dojo ${run.id}${linkedProjectName ? ` w projekcie "${linkedProjectName}"` : ''}${offlineExecution ? ' (offline)' : ''}.`,
      })

      // A terminal event is actionable only after the execution and its
      // workstream are persisted. Subscribe before checking for missed events.
      this.trackedRunIds.add(run.id)
      this.hub.publish('dojo_schedule_updated', {
        action: 'task_triggered',
        taskId: task.id,
        runId: run.id,
        offlineExecution,
      })
      // Never turn a reconciliation read failure into a second start record.
      // The next scheduler tick also reconciles persisted terminal runs.
      const current = await this.stores.runs.get(run.id).catch(() => null)
      if (current && TERMINAL_RUN_STATUSES.has(current.status) && this.trackedRunIds.delete(run.id)) {
        await this.handleRunTerminalStatus(run.id, current.status)
      }
      return { ...recorded, runId: run.id, skipped: false }
    } catch (error) {
      const recorded = await this.stores.dojoScheduler.recordExecutionStarted({
        taskId: task.id,
        runId: null,
        triggerSource,
        offlineExecution,
        status: 'failed',
        summary: describeError(error),
      })
      this.hub.publish('dojo_schedule_updated', { action: 'task_failed', taskId: task.id })
      return { ...recorded, runId: null, skipped: false }
    }
  }
}
