import type { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'

import {
  type NormalizedChatMessage,
  type NormalizedToolDef,
  type NormalizedToolResult,
  runInferenceChatTurn,
} from '../../agent-env-mcp-server/src/ai/router.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import { buildMcpServerInstance, type UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type {
  CollaborationAgentSpec,
  CollaborationSessionRecord,
  CollaborationStore,
} from '../../agent-env-mcp-server/src/store/collaborations.js'
import { newSessionId } from '../../agent-env-mcp-server/src/tools/telemetry.js'
import type { ServerEventHub } from './ai-engine.js'

interface PendingApprovalWaiter {
  resolve: (decision: 'approved' | 'rejected', note: string | null) => void
}

export class CollaborationRunnerManager {
  private readonly controllers = new Map<string, AbortController>()
  private readonly approvalWaiters = new Map<string, PendingApprovalWaiter>()

  constructor(
    private readonly stores: UnifiedStores,
    private readonly collaborations: CollaborationStore,
    private readonly hub: ServerEventHub,
  ) {}

  notifyApprovalDecided(approvalId: string, decision: 'approved' | 'rejected', note: string | null): void {
    const waiter = this.approvalWaiters.get(approvalId)
    if (waiter) {
      this.approvalWaiters.delete(approvalId)
      waiter.resolve(decision, note)
    }
  }

  async startCollaboration(input: {
    title: string
    problemPrompt: string
    agentAlpha: Omit<CollaborationAgentSpec, 'id'>
    agentBeta: Omit<CollaborationAgentSpec, 'id'>
    allowedToolGroups?: string[]
    maxRounds?: number
    maxTokenBudget?: number
    createdBy: string
  }): Promise<CollaborationSessionRecord> {
    const sessionId = newSessionId()
    const record = await this.collaborations.create({
      ...input,
      sessionId,
    })

    this.hub.publish('collab_updated', { collabId: record.id, status: record.status })

    void this.executeCollaborationLoop(record.id).catch(async (err) => {
      const latest = await this.collaborations.get(record.id)
      if (latest && !['succeeded', 'failed', 'cancelled'].includes(latest.status)) {
        const next = latest.status === 'cancelling' ? 'cancelled' : 'failed'
        await this.collaborations.updateStatus(record.id, next, {
          errorReason: describeError(err),
        })
        this.hub.publish('collab_updated', { collabId: record.id, status: next })
      }
    })

    return record
  }

  async requestCancel(collabId: string): Promise<CollaborationSessionRecord> {
    const current = await this.collaborations.get(collabId)
    if (!current) throw new Error(`Collaboration session ${collabId} was not found.`)
    if (['succeeded', 'failed', 'cancelled'].includes(current.status)) {
      return current
    }
    const updated = await this.collaborations.updateStatus(collabId, 'cancelling')
    this.hub.publish('collab_updated', { collabId, status: updated.status })
    const ctrl = this.controllers.get(collabId)
    if (ctrl) {
      ctrl.abort(new Error('The collaboration session was stopped by the operator.'))
    } else {
      const done = await this.collaborations.updateStatus(collabId, 'cancelled', {
        errorReason: 'Stopped by the operator.',
      })
      this.hub.publish('collab_updated', { collabId, status: done.status })
      return done
    }
    return updated
  }

  private waitForApprovalDecision(
    approvalId: string,
    signal: AbortSignal,
    timeoutMs = 120_000,
  ): Promise<{ decision: 'approved' | 'rejected' | 'timeout' | 'aborted'; note: string | null }> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.approvalWaiters.delete(approvalId)
        resolve({ decision: 'timeout', note: null })
      }, Math.max(2_000, timeoutMs))

      const onAbort = () => {
        clearTimeout(timer)
        this.approvalWaiters.delete(approvalId)
        resolve({ decision: 'aborted', note: null })
      }

      if (signal.aborted) {
        clearTimeout(timer)
        resolve({ decision: 'aborted', note: null })
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })

      this.approvalWaiters.set(approvalId, {
        resolve: (decision, note) => {
          clearTimeout(timer)
          signal.removeEventListener('abort', onAbort)
          resolve({ decision, note })
        },
      })
    })
  }

  private async buildAgentSystemPrompt(
    agent: CollaborationAgentSpec,
    partner: CollaborationAgentSpec,
    collabId: string,
  ): Promise<string> {
    let skillSection = ''
    if (agent.skillSlug) {
      const skill = await this.stores.skills.read(agent.skillSlug)
      if (skill) {
        skillSection = `\n\nTWOJA PROCEDURA SKILLA (${skill.name}):\n${skill.instructions.slice(0, 3500)}`
      }
    }

    return [
      `You are the agent "${agent.name}" acting as: ${agent.role}.`,
      `You work in real time in one MCP session with the other agent "${partner.name}" (role: ${partner.role}).`,
      agent.personaPrompt,
      `You share one MCP tool space and one memory (you can exchange artifacts under memory_set keys, for example "collab/${collabId}/findings").`,
      'Collaboration rules:',
      '- Refer directly to your partner findings and tool results, and do not repeat MCP calls your partner already made.',
      '- Use the MCP tools to collect hard evidence and verify hypotheses.',
      '- When the problem is fully solved and verified, end your answer with the [COLLAB_RESOLVED] marker and a complete summary for the operator.',
      skillSection,
    ]
      .filter(Boolean)
      .join('\n')
  }

  private async runSingleAgentSubTurn(params: {
    collab: CollaborationSessionRecord
    round: number
    agent: CollaborationAgentSpec
    partner: CollaborationAgentSpec
    sharedTranscript: string[]
    signal: AbortSignal
  }): Promise<{ resolved: boolean; summaryText: string }> {
    const { collab, round, agent, partner, sharedTranscript, signal } = params
    const resolvedProvider = await this.stores.inference.resolveActiveProvider(agent.providerId)
    const chosenModel = agent.model?.trim() || resolvedProvider.provider.defaultModel
    const agentTraceLabel = `collab:${agent.name}(${chosenModel})`

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const { server } = buildMcpServerInstance(this.stores, {
      sessionId: collab.sessionId,
      agent: agentTraceLabel,
      enforcePolicyGates: true,
      allowedGroups: collab.allowedToolGroups,
      onApprovalRequired: async (approvalId, tool, reason) => {
        this.hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
      },
    })
    await server.connect(serverTransport)

    const { Client } = await import('@modelcontextprotocol/client')
    const client = new Client({ name: `collab-${agent.id}`, version: this.stores.config.version })
    await client.connect(clientTransport)

    try {
      const { tools: mcpTools } = await client.listTools()
      const normalizedTools: NormalizedToolDef[] = mcpTools.map((t) => ({
        name: t.name,
        description: (t.description ?? t.name).slice(0, 900),
        inputSchema: (t.inputSchema && typeof t.inputSchema === 'object'
          ? t.inputSchema
          : { type: 'object', properties: {} }) as Record<string, unknown>,
      }))

      const systemInstruction = await this.buildAgentSystemPrompt(agent, partner, collab.id)

      const operatorNotes = await this.collaborations.drainOperatorQueue(collab.id)
      if (operatorNotes.length > 0) {
        for (const note of operatorNotes) {
          sharedTranscript.push(`[OPERATOR]: ${note}`)
        }
      }

      const isFinalSubTurn = round === collab.maxRounds && agent.id === 'beta'
      const contextPrompt = [
        `SHARED TASK: ${collab.problemPrompt}`,
        `RUNDA: ${round} z ${collab.maxRounds} · Twoja kolej jako ${agent.name} (${agent.role}).`,
        sharedTranscript.length > 0
          ? `\nCOLLABORATION SO FAR:\n${sharedTranscript.slice(-14).join('\n\n')}`
          : '\nYou start the session as the first agent. Explore the environment and the problem with the MCP tools and hand concrete findings and questions to your partner.',
        isFinalSubTurn
          ? '\nThis is the last turn of the session — verify the findings and state the shared final solution with the [COLLAB_RESOLVED] marker.'
          : '',
      ]
        .filter(Boolean)
        .join('\n')

      const messages: NormalizedChatMessage[] = [{ role: 'user', text: contextPrompt }]
      let finalAgentText = ''
      let lastHopUsageTokens = 0

      // Allow up to 3 internal tool-calling hops within a single agent's collaborative turn
      for (let hop = 0; hop < 3; hop += 1) {
        if (signal.aborted) break

        const latest = await this.collaborations.get(collab.id)
        if (latest && latest.tokensUsed >= collab.maxTokenBudget) {
          throw new Error(`The shared token budget of the session was exceeded (${latest.tokensUsed}/${collab.maxTokenBudget}).`)
        }
        // R467: do not start another model call that cannot fit the budget.
        // The previous call's total usage is a conservative floor for the next
        // call in the same turn, because the next prompt contains the previous
        // prompt, the assistant reply and the tool results.
        if (
          latest &&
          hop > 0 &&
          lastHopUsageTokens > 0 &&
          latest.tokensUsed + lastHopUsageTokens > collab.maxTokenBudget
        ) {
          throw new Error(
            `The next model call would exceed the shared token budget of the session (${latest.tokensUsed} used + ${lastHopUsageTokens} estimated, limit ${collab.maxTokenBudget}).`,
          )
        }

        const turn = await runInferenceChatTurn({
          provider: resolvedProvider.provider,
          apiKey: resolvedProvider.apiKey,
          model: chosenModel,
          systemInstruction,
          messages,
          tools: normalizedTools,
          allowLoopback: this.stores.inference.allowLoopback,
          timeoutMs: this.stores.config.inferenceTimeoutMs,
          signal,
        })
        lastHopUsageTokens = Math.max(0, Math.trunc(turn.usageTokens || 0))

        messages.push({
          role: 'assistant',
          text: turn.text || undefined,
          toolCalls: turn.toolCalls.length > 0 ? turn.toolCalls : undefined,
          geminiRawContent: turn.geminiRawContent,
        })

        let updatedCollab: CollaborationSessionRecord | null = null
        if (turn.text && turn.text.trim()) {
          finalAgentText = turn.text.trim()
          const isResolved = finalAgentText.includes('[COLLAB_RESOLVED]')
          const cleanDisplay = finalAgentText.replace('[COLLAB_RESOLVED]', '').trim()
          const turnTokens = Math.max(1, turn.usageTokens || Math.ceil(cleanDisplay.length / 4))
          updatedCollab = await this.collaborations.appendTurn(collab.id, {
            round,
            speaker: agent.id,
            speakerName: `${agent.name} (${agent.role})`,
            kind: isResolved && turn.toolCalls.length === 0 ? 'synthesis' : 'reasoning',
            content: cleanDisplay,
            tokens: turnTokens,
          })
          const turnIdx = updatedCollab.turns.at(-1)?.index ?? null
          await this.stores.interactionLogs.record({
            collaborationId: collab.id,
            sessionId: collab.sessionId,
            round,
            turnIndex: turnIdx,
            fromAgent: `${agent.name} (${agent.role})`,
            toAgent: `${partner.name} (${partner.role})`,
            speakerRole: agent.id,
            kind: isResolved && turn.toolCalls.length === 0 ? 'synthesis' : 'reasoning',
            content: cleanDisplay,
            tokens: turnTokens,
            source: 'collab_runner',
          })
          this.hub.publish('collab_updated', { collabId: collab.id, round, speaker: agent.id })
          this.hub.publish('interaction_log_updated', { collaborationId: collab.id })
        } else if (lastHopUsageTokens > 0) {
          // Tool-call-only replies also cost provider tokens; count them so a
          // loop of tool calls cannot bypass the budget.
          updatedCollab = await this.collaborations.addTokenUsage(collab.id, lastHopUsageTokens)
          this.hub.publish('collab_updated', { collabId: collab.id, round, speaker: agent.id })
        }

        const afterModel = updatedCollab ?? (await this.collaborations.get(collab.id))
        if (afterModel && afterModel.tokensUsed >= collab.maxTokenBudget) {
          throw new Error(
            `The shared token budget of the session was exceeded after a model call (${afterModel.tokensUsed}/${collab.maxTokenBudget}).`,
          )
        }

        if (turn.toolCalls.length === 0) {
          break
        }

        const toolResults: NormalizedToolResult[] = []
        for (const call of turn.toolCalls) {
          if (signal.aborted) break
          const toolName = call.name || 'unknown'
          const rawArgs = { ...call.args }
          delete rawArgs._context

          const serializedArgs = JSON.stringify(rawArgs)
          const callKind = toolName.startsWith('memory_') ? 'memory_share' : 'tool_call'
          const updatedCallCollab = await this.collaborations.appendTurn(collab.id, {
            round,
            speaker: agent.id,
            speakerName: agent.name,
            kind: 'tool_call',
            content: `Tool call ${toolName}`,
            tool: toolName,
            argsSummary: serializedArgs,
          })
          await this.stores.interactionLogs.record({
            collaborationId: collab.id,
            sessionId: collab.sessionId,
            round,
            turnIndex: updatedCallCollab.turns.at(-1)?.index ?? null,
            fromAgent: agent.name,
            toAgent: partner.name,
            speakerRole: agent.id,
            kind: callKind,
            tool: toolName,
            argsSummary: serializedArgs,
            content: `Tool call ${toolName}`,
            source: 'collab_runner',
          })
          this.hub.publish('collab_updated', { collabId: collab.id, round, tool: toolName })

          const t0 = Date.now()
          let mcpRes = await client.callTool({ name: toolName, arguments: rawArgs })
          let textOut = Array.isArray(mcpRes.content)
            ? mcpRes.content
                .map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : ''))
                .join('\n')
            : ''

          const approvalMatch = /APPROVAL_REQUIRED:(apr_[a-z0-9_]+)/i.exec(textOut)
          if (mcpRes.isError && approvalMatch) {
            const approvalId = approvalMatch[1]!
            const updatedAprCollab = await this.collaborations.appendTurn(collab.id, {
              round,
              speaker: agent.id,
              speakerName: agent.name,
              kind: 'approval_wait',
              content: textOut,
              tool: toolName,
              approvalId,
            })
            await this.stores.interactionLogs.record({
              collaborationId: collab.id,
              sessionId: collab.sessionId,
              round,
              turnIndex: updatedAprCollab.turns.at(-1)?.index ?? null,
              fromAgent: agent.name,
              toAgent: 'operator',
              speakerRole: agent.id,
              kind: 'approval_wait',
              tool: toolName,
              content: textOut,
              source: 'collab_runner',
            })
            await this.collaborations.updateStatus(collab.id, 'awaiting_approval', {
              pendingApprovalId: approvalId,
            })
            this.hub.publish('collab_updated', { collabId: collab.id, status: 'awaiting_approval', approvalId })

            const decision = await this.waitForApprovalDecision(approvalId, signal)
            if (decision.decision === 'aborted') {
              throw new Error('The session was cancelled while waiting for the tool approval.')
            }
            if (decision.decision === 'timeout') {
              throw new Error(`The wait for approval ${approvalId} timed out.`)
            }

            await this.collaborations.updateStatus(collab.id, 'running', { pendingApprovalId: null })
            this.hub.publish('collab_updated', { collabId: collab.id, status: 'running' })

            if (decision.decision === 'approved') {
              mcpRes = await client.callTool({ name: toolName, arguments: rawArgs })
              textOut = Array.isArray(mcpRes.content)
                ? mcpRes.content
                    .map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : ''))
                    .join('\n')
                : ''
            } else {
              textOut = `Error: the operator rejected the call "${toolName}"${decision.note ? `: ${decision.note}` : '.'}`
            }
          }

          const durMs = Date.now() - t0
          const tokEst = Math.max(1, Math.ceil(textOut.length / 4))
          const updatedResCollab = await this.collaborations.appendTurn(collab.id, {
            round,
            speaker: agent.id,
            speakerName: agent.name,
            kind: mcpRes.isError ? 'error' : 'tool_result',
            content: textOut.slice(0, 3000),
            tool: toolName,
            durationMs: durMs,
            tokens: tokEst,
            countTowardBudget: false,
          })
          await this.stores.interactionLogs.record({
            collaborationId: collab.id,
            sessionId: collab.sessionId,
            round,
            turnIndex: updatedResCollab.turns.at(-1)?.index ?? null,
            fromAgent: agent.name,
            toAgent: partner.name,
            speakerRole: agent.id,
            kind: mcpRes.isError ? 'error' : 'tool_result',
            tool: toolName,
            argsSummary: serializedArgs,
            content: textOut.slice(0, 3000),
            durationMs: durMs,
            tokens: tokEst,
            source: 'collab_runner',
          })
          this.hub.publish('collab_updated', { collabId: collab.id, round })
          this.hub.publish('interaction_log_updated', { collaborationId: collab.id })

          sharedTranscript.push(
            `[${agent.name} -> TOOL ${toolName}(${JSON.stringify(rawArgs).slice(0, 160)})]: ${textOut.slice(0, 900)}`,
          )

          toolResults.push({
            callId: call.id,
            name: toolName,
            isError: Boolean(mcpRes.isError),
            resultText: textOut.slice(0, 8000),
          })
        }

        messages.push({ role: 'tool_results', toolResults })
      }

      const resolved = finalAgentText.includes('[COLLAB_RESOLVED]')
      const cleanSummary = finalAgentText.replace('[COLLAB_RESOLVED]', '').trim()
      if (cleanSummary) {
        sharedTranscript.push(`[${agent.name} (${agent.role})]: ${cleanSummary}`)
      }
      return { resolved, summaryText: cleanSummary }
    } finally {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    }
  }

  private async executeCollaborationLoop(collabId: string): Promise<void> {
    const initial = await this.collaborations.get(collabId)
    if (!initial) return

    const controller = new AbortController()
    this.controllers.set(collabId, controller)

    try {
      await this.collaborations.updateStatus(collabId, 'running', { currentRound: 1 })
      this.hub.publish('collab_updated', { collabId, status: 'running', currentRound: 1 })

      this.stores.traces.record({
        sessionId: initial.sessionId,
        agent: `collab:${initial.agentAlpha.name}+${initial.agentBeta.name}`,
        kind: 'session-start',
        status: 'ok',
        meta: { collabId, title: initial.title },
      })

      await this.stores.interactionLogs.record({
        collaborationId: collabId,
        sessionId: initial.sessionId,
        round: 0,
        turnIndex: 0,
        fromAgent: initial.agentAlpha.name,
        toAgent: initial.agentBeta.name,
        speakerRole: 'system',
        kind: 'task_partition',
        content: `Role split of the session "${initial.title}": ${initial.agentAlpha.name} [${initial.agentAlpha.role}] ⇄ ${initial.agentBeta.name} [${initial.agentBeta.role}]. Budget: ${initial.maxTokenBudget} tok., max rounds: ${initial.maxRounds}.`,
        source: 'collab_runner',
      })
      this.hub.publish('interaction_log_updated', { collaborationId: collabId })

      const sharedTranscript: string[] = []
      let finalSynthesis = ''

      for (let round = 1; round <= initial.maxRounds; round += 1) {
        if (controller.signal.aborted) break
        await this.collaborations.updateStatus(collabId, 'running', { currentRound: round })

        // Agent Alpha turn
        const alphaOut = await this.runSingleAgentSubTurn({
          collab: initial,
          round,
          agent: initial.agentAlpha,
          partner: initial.agentBeta,
          sharedTranscript,
          signal: controller.signal,
        })
        if (alphaOut.summaryText) finalSynthesis = alphaOut.summaryText
        if (alphaOut.resolved && round > 1) break
        if (controller.signal.aborted) break

        // Agent Beta turn
        const betaOut = await this.runSingleAgentSubTurn({
          collab: initial,
          round,
          agent: initial.agentBeta,
          partner: initial.agentAlpha,
          sharedTranscript,
          signal: controller.signal,
        })
        if (betaOut.summaryText) finalSynthesis = betaOut.summaryText
        if (betaOut.resolved) break
      }

      if (controller.signal.aborted) {
        await this.collaborations.updateStatus(collabId, 'cancelled', {
          errorReason: 'Collaboration stopped by the operator.',
        })
        this.hub.publish('collab_updated', { collabId, status: 'cancelled' })
        return
      }

      await this.stores.memory.set(
        `collab/${collabId}/synthesis`,
        finalSynthesis || 'The collaboration session has ended.',
        ['collaboration', initial.agentAlpha.id, initial.agentBeta.id],
        'overwrite',
        { author: `${initial.agentAlpha.name}+${initial.agentBeta.name}`, sessionId: initial.sessionId },
      )
      await this.stores.interactionLogs.record({
        collaborationId: collabId,
        sessionId: initial.sessionId,
        round: initial.maxRounds,
        fromAgent: `${initial.agentAlpha.name} & ${initial.agentBeta.name}`,
        toAgent: 'operator',
        speakerRole: 'system',
        kind: 'memory_share',
        tool: 'memory_set',
        sharedMemoryKeys: [`collab/${collabId}/synthesis`],
        content: finalSynthesis || 'The collaboration session has ended.',
        source: 'collab_runner',
      })
      this.hub.publish('interaction_log_updated', { collaborationId: collabId })

      await this.stores.graph.addEdge({
        fromKind: 'memory',
        fromId: `collab/${collabId}/synthesis`,
        toKind: 'session',
        toId: initial.sessionId,
        relation: 'authored_in_session',
        note: `Shared synthesis: ${initial.title}`,
        author: 'collab-runner',
      })

      this.stores.traces.record({
        sessionId: initial.sessionId,
        agent: `collab:${initial.agentAlpha.name}+${initial.agentBeta.name}`,
        kind: 'session-end',
        status: 'ok',
      })

      try {
        const snapRes = await this.stores.snapshots.createCheckpoint(
          {
            memory: this.stores.memory,
            graph: this.stores.graph,
            skills: this.stores.skills,
          },
          {
            label: `Collaboration finished: ${initial.title}`,
            milestone: 'collab_resolved',
            triggeredBy: `${initial.agentAlpha.name}+${initial.agentBeta.name}`,
            sessionId: initial.sessionId,
            skillSlug: initial.agentAlpha.skillSlug ?? initial.agentBeta.skillSlug ?? null,
          },
        )
        if (snapRes.created) {
          this.hub.publish('snapshot_created', {
            snapshotId: snapRes.snapshot.id,
            milestone: 'collab_resolved',
            collabId,
            stateRootHash: snapRes.snapshot.envelope.stateRootHash,
          })
        }
      } catch {
        // Ignore non-fatal auto-snapshot error
      }

      await this.collaborations.updateStatus(collabId, 'succeeded', {
        sharedSynthesis: finalSynthesis || 'Every collaboration round has finished.',
      })
      this.hub.publish('collab_updated', { collabId, status: 'succeeded' })
    } catch (error) {
      const latest = await this.collaborations.get(collabId)
      if (latest && !['succeeded', 'failed', 'cancelled'].includes(latest.status)) {
        const nextStatus = controller.signal.aborted || latest.status === 'cancelling' ? 'cancelled' : 'failed'
        await this.collaborations.updateStatus(collabId, nextStatus, {
          errorReason: describeError(error),
        })
        this.hub.publish('collab_updated', { collabId, status: nextStatus })
      }
    } finally {
      this.controllers.delete(collabId)
    }
  }
}
