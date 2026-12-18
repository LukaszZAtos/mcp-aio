import { __t } from '../lib/i18n'
/**
 * Every text the Agent Control Center renders. One place, so a wording change
 * or a language switch never needs a hunt through the view.
 *
 * New product text is English (point 1 of the plan). The rest of the console
 * keeps its Polish labels.
 */
export const AGENT_TEXT = {
  get title() {
    return __t('nav.agents')
  },
  get subtitle() {
    return __t('one-place-for-every-agent-that-sk5die')
  },
  get refresh() {
    return __t('audit.refresh')
  },
  get loading() {
    return __t('reading-the-agent-registry-4wrvvu')
  },
  get loadError() {
    return __t('could-not-read-the-agent-registry-jvxxmc')
  },
  get retry() {
    return __t('ponow-probe-igzocu')
  },

  tiles: {
    get agents() {
      return __t('active-agents-hv1fmf')
    },
    get calls() {
      return __t('audit.section.calls')
    },
    get cost() {
      return __t('cost-usd-3jfye3')
    },
    get errors() {
      return __t('callHealth.chartErrors')
    },
    get openCommands() {
      return __t('open-commands-g56xfl')
    },
    ofTotal: (enabled: number, total: number) => __t('agent.ofTotal', { enabled, total }),
    get fromTraces() {
      return __t('ze-sladow-rvcql0')
    },
    get fromLedger() {
      return __t('z-rejestru-kosztow-4eoaeq')
    },
  },

  charts: {
    get calls() {
      return __t('tool-calls-per-agent-rk4488')
    },
    get cost() {
      return __t('cost-per-agent-usd-qf46b9')
    },
    get success() {
      return __t('success-rate-per-agent-vt75d0')
    },
    get states() {
      return __t('agent-states-mggay4')
    },
    get timeline() {
      return __t('fleet-activity-timeline-calls-per-day-v0vfzc')
    },
    get empty() {
      return __t('no-call-is-recorded-yet-send-kfl9pm')
    },
    get noValue() {
      return __t('brak-danych-4bkj8y')
    },
  },

  registry: {
    get heading() {
      return __t('agent-registry-95o05l')
    },
    get description() {
      return __t('each-agent-has-a-stable-id-mdn4eq')
    },
    get create() {
      return __t('register-agent-kwohdt')
    },
    get cancel() {
      return __t('tasks.cancel')
    },
    get submit() {
      return __t('create-agent-and-token-rtd6qc')
    },
    submitting: 'Creating...',
    get emptyTitle() {
      return __t('no-agent-is-registered-yet-tloqpd')
    },
    get emptyBody() {
      return __t('register-the-first-agent-it-gets-0bk040')
    },
    columns: {
      get agent() {

        return __t('agent-w5o8jq')

      },
      role: 'Role',
      status: 'Status',
      get calls() {

        return __t('costs.table.calls')

      },
      get success() {

        return __t('audit.result.success')

      },
      get cost() {

        return __t('cost-t05i6w')

      },
      get lastActive() {

        return __t('last-active-p6iil1')

      },
      get token() {

        return __t('token-g5fefm')

      },
      get actions() {

        return __t('actions-rx51qc')

      },
    },
    get select() {
      return __t('otworz-o0dqqk')
    },
    get disable() {
      return __t('wylacz-tcpl7l')
    },
    get enable() {
      return __t('wlacz-5by6k6')
    },
    get rotate() {
      return __t('rotate-token-7fuiuj')
    },
    get revoke() {
      return __t('revoke-token-k4t60u')
    },
    get history() {
      return __t('change-history-7anqux')
    },
    get noHistory() {
      return __t('no-change-was-recorded-yet-agwtu7')
    },
    get detail() {
      return __t('selected-agent-pnbpkl')
    },
    get limits() {
      return __t('limits-765wbp')
    },
    get costLimit() {
      return __t('cost-limit-urrwbf')
    },
    get taskLimit() {
      return __t('tasks-per-day-c0tats')
    },
    get noLimit() {
      return __t('bez-limitu-8fzg3o')
    },
    get limitAvailable() {
      return __t('agent-limit-available-r155')
    },
    get limitBlocked() {
      return __t('agent-limit-blocked-r155')
    },
    get profile() {
      return __t('profil-mcp-l6zvhn')
    },
    get groups() {
      return __t('allowed-tool-groups-pqxwg1')
    },
    model: 'Model',
    get session() {
      return __t('pinned-session-dvhupb')
    },
    get created() {
      return __t('created-2qkacb')
    },
    get updated() {
      return __t('zaktualizowano-cdweci')
    },
    get commands() {
      return __t('command-inbox-5wsncm')
    },
    get noCommands() {
      return __t('no-command-was-sent-to-this-ux91my')
    },
  },

  form: {
    name: 'Name',
    get nameHint() {
      return __t('unique-name-2-to-80-characters-qt4ei4')
    },
    role: 'Role',
    get roleHint() {
      return __t('what-this-agent-is-responsible-for-pryp8j')
    },
    get description() {
      return __t('opis-jjirfi')
    },
    model: 'Model',
    get modelHint() {
      return __t('provider-model-id-or-auto-7ye7k0')
    },
    get profile() {
      return __t('profil-mcp-l6zvhn')
    },
    get groups() {
      return __t('allowed-tool-groups-pqxwg1')
    },
    get groupsHint() {
      return __t('the-token-can-call-only-these-m3dt66')
    },
    get maxCost() {
      return __t('cost-limit-usd-kad9q4')
    },
    get maxTasks() {
      return __t('tasks-per-day-c0tats')
    },
    get expires() {
      return __t('token-valid-for-days-focsfu')
    },
    get expiresHint() {
      return __t('leave-empty-for-no-expiry-sn1ocy')
    },
  },

  token: {
    get onceTitle() {
      return __t('copy-this-token-now-ije5kh')
    },
    get onceBody() {
      return __t('the-server-stores-only-a-hash-2vda9i')
    },
    get copy() {
      return __t('copy-token-xktj2h')
    },
    get copied() {
      return __t('skopiowano-qkqmur')
    },
    get close() {
      return __t('audit.details.close')
    },
    prefix: 'prefix',
    get none() {
      return __t('brak-tokenu-79jcg3')
    },
  },

  commands: {
    get heading() {
      return __t('wyslij-polecenie-utcdrb')
    },
    get text() {
      return __t('polecenie-f9rq5t')
    },
    get priority() {
      return __t('priorytet-6zsmwr')
    },
    get privileged() {
      return __t('privileged-command-needs-operator-consen-k9vbvf')
    },
    get send() {
      return __t('send-to-inbox-urcfn0')
    },
    sending: 'Sending...',
    statuses: {
      queued: 'queued',
      sent: 'sent',
      ack: 'acknowledged',
      done: 'done',
      failed: 'failed',
    },
    get sent() {
      return __t('command-queued-the-agent-reads-it-isnhix')
    },
    get empty() {
      return __t('the-inbox-is-empty-a-command-s2tnz6')
    },
  },

  swarms: {
    get heading() {
      return __t('swarms-7ux8ys')
    },
    get description() {
      return __t('a-swarm-gives-one-task-to-yz0art')
    },
    get create() {
      return __t('create-swarm-lx935d')
    },
    name: 'Swarm name',
    get task() {
      return __t('shared-task-c4ctah')
    },
    get lead() {
      return __t('lead-agent-cn1h3y')
    },
    get members() {
      return __t('members-ttovjk')
    },
    mode: 'Work mode',
    modes: {
      get parallel() {

        return __t('parallel-lj298y')

      },
      get sequential() {

        return __t('sequential-e9khv2')

      },
      get lead_decides() {

        return __t('lead-decides-xoteum')

      },
    },
    get run() {
      return __t('run-swarm-wx7uai')
    },
    running: 'Running...',
    get emptyTitle() {
      return __t('no-swarm-exists-yet-nj3cqq')
    },
    get emptyBody() {
      return __t('create-a-swarm-from-two-or-5xf31m')
    },
    get board() {
      return __t('who-did-what-p7vz1k')
    },
    get noBoard() {
      return __t('the-swarm-did-not-run-yet-3iy4ib')
    },
    get noMembers() {
      return __t('pick-at-least-one-member-cg7j6w')
    },
  },

  consent: {
    get title() {
      return __t('operator-consent-required-ija1u0')
    },
    get body() {
      return __t('this-action-is-in-the-irreversible-sni4lu')
    },
    action: 'Action',
    get digest() {
      return __t('call-digest-pwll17')
    },
    get reason() {
      return __t('reason-i36sl5')
    },
    get openGate() {
      return __t('open-approvals-gate-6vp2ng')
    },
    get retry() {
      return __t('i-granted-consent-retry-7fnnm1')
    },
    get close() {
      return __t('audit.details.close')
    },
  },

  errors: {
    get generic() {
      return __t('the-request-failed-3oxeis')
    },
    get nameRequired() {
      return __t('a-name-needs-at-least-2-9j4jpm')
    },
    get roleRequired() {
      return __t('a-role-needs-at-least-2-orc4fr')
    },
    get taskRequired() {
      return __t('a-task-needs-at-least-3-ev52qj')
    },
    get membersRequired() {
      return __t('pick-a-lead-and-at-least-7yferq')
    },
    get commandRequired() {
      return __t('a-command-needs-at-least-3-r41pk7')
    },
  },
} as const
