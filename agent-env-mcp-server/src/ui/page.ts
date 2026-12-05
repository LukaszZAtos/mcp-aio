/**
 * The dashboard, as one self-contained HTML document. It talks to the JSON API
 * served by ui/server.ts: no build step, no CDN, no third-party script.
 */
export const DASHBOARD_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>agent-env console</title>
<style>
:root {
  --bg: #0a0f10;
  --panel: #101819;
  --panel-2: #0d1415;
  --line: #1f2d2c;
  --line-2: #2b3d3b;
  --text: #d9e7e4;
  --dim: #7d928e;
  --accent: #3ddc97;
  --accent-2: #5cc8ff;
  --warn: #ffb454;
  --bad: #ff6b6b;
  --radius: 10px;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: radial-gradient(1200px 600px at 20% -10%, #12201f 0%, var(--bg) 60%) no-repeat, var(--bg);
  color: var(--text);
  font: 13.5px/1.55 ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
  min-height: 100vh;
}
h1, h2, h3, h4 { margin: 0; font-weight: 600; letter-spacing: -0.01em; }
h2 { font-size: 18px; margin-bottom: 14px; }
h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.12em; color: var(--dim); margin-bottom: 10px; }
a { color: var(--accent-2); text-decoration: none; }
a:hover { text-decoration: underline; }
.hidden { display: none !important; }
.dim { color: var(--dim); }
.accent { color: var(--accent); }
.bad { color: var(--bad); }
.ok { color: var(--accent); }
.warn { color: var(--warn); }
code, pre { font-family: inherit; }
pre {
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 10px 12px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
}
header {
  display: flex; flex-wrap: wrap; align-items: center; gap: 12px; row-gap: 6px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--line);
  background: rgba(10, 15, 16, 0.86);
  backdrop-filter: blur(8px);
  position: sticky; top: 0; z-index: 5;
}
.brand { font-size: 15px; font-weight: 700; letter-spacing: 0.02em; }
.brand .dot { color: var(--accent); }
.spacer { flex: 1; }
nav.tabs { display: flex; gap: 6px; padding: 10px 20px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
nav.tabs button {
  background: transparent; color: var(--dim); border: 1px solid transparent;
  padding: 6px 12px; border-radius: 999px; cursor: pointer; font: inherit;
}
nav.tabs button:hover { color: var(--text); border-color: var(--line-2); }
nav.tabs button.active { color: #04120c; background: var(--accent); border-color: var(--accent); font-weight: 700; }
main { padding: 20px; max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 12px; }
@media (min-width: 1100px) { .cards { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px 16px; overflow-x: auto; }
.kpi .label { color: var(--dim); font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; }
.kpi .value { font-size: 24px; font-weight: 700; margin-top: 4px; letter-spacing: -0.02em; }
.kpi .note { color: var(--dim); font-size: 11px; margin-top: 2px; overflow-wrap: anywhere; }
.split { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th { text-align: left; color: var(--dim); font-weight: 500; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.1em; padding: 6px 8px; border-bottom: 1px solid var(--line); }
td { padding: 7px 8px; border-bottom: 1px solid rgba(31, 45, 44, 0.6); vertical-align: top; overflow-wrap: anywhere; }
td a { word-break: break-all; }
td button { white-space: nowrap; }
tbody tr:hover { background: rgba(61, 220, 151, 0.04); }
tbody tr:last-child td { border-bottom: none; }
.pill { display: inline-block; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--line-2); font-size: 11px; color: var(--dim); white-space: nowrap; }
.pill.ok { color: var(--accent); border-color: rgba(61, 220, 151, 0.4); background: rgba(61, 220, 151, 0.08); }
.pill.bad { color: var(--bad); border-color: rgba(255, 107, 107, 0.4); background: rgba(255, 107, 107, 0.08); }
.pill.warn { color: var(--warn); border-color: rgba(255, 180, 84, 0.35); background: rgba(255, 180, 84, 0.08); }
button, .btn {
  font: inherit; cursor: pointer; border-radius: 8px;
  border: 1px solid var(--line-2); background: var(--panel-2); color: var(--text);
  padding: 6px 12px;
}
button:hover { border-color: var(--accent); color: var(--accent); }
button.primary { background: var(--accent); border-color: var(--accent); color: #04120c; font-weight: 700; }
button.primary:hover { filter: brightness(1.08); color: #04120c; }
button.danger:hover { border-color: var(--bad); color: var(--bad); }
button.ghost { background: transparent; }
td select { min-width: 96px; }
select { background: var(--panel); color: var(--text); border: 1px solid var(--line-2); border-radius: 8px; padding: 4px 6px; font: inherit; font-size: 12px; }
select:disabled { opacity: 0.6; }
input, select, textarea {
  font: inherit; background: var(--panel-2); color: var(--text);
  border: 1px solid var(--line-2); border-radius: 8px; padding: 7px 10px; width: 100%;
}
input:focus, select:focus, textarea:focus { outline: 2px solid rgba(61, 220, 151, 0.35); outline-offset: 1px; }
.gate { display: flex; justify-content: center; padding: 60px 20px; }
.gate form { width: 100%; max-width: 460px; background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 26px; display: flex; flex-direction: column; gap: 12px; }
.gate h1 { font-size: 20px; }
.error { color: var(--bad); min-height: 18px; font-size: 12px; margin: 0; }
.toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.toolbar input, .toolbar select { width: auto; min-width: 130px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border: 1px solid var(--line); border-radius: 8px; padding: 5px 9px; font-size: 11.5px; color: var(--dim); }
.chip b { color: var(--text); font-weight: 600; }
.list { display: flex; flex-direction: column; gap: 6px; }
.item { text-align: left; width: 100%; background: var(--panel-2); border: 1px solid var(--line); border-radius: 8px; padding: 9px 11px; }
.item:hover { border-color: var(--line-2); }
.item.active { border-color: var(--accent); }
.item .t { font-weight: 600; }
.item .m { color: var(--dim); font-size: 11.5px; margin-top: 2px; }
.insights { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
.insights li { color: var(--text); }
.bar { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; min-width: 60px; }
.bar > span { display: block; height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent-2)); }
.timeline { display: flex; align-items: flex-end; gap: 6px; height: 90px; padding-top: 8px; }
.timeline .day { flex: 1 1 0; max-width: 36px; display: flex; flex-direction: column; justify-content: flex-end; gap: 2px; min-width: 8px; }
.timeline .day .b { background: var(--accent-2); border-radius: 3px 3px 0 0; min-height: 2px; opacity: 0.8; }
.timeline .day .e { background: var(--bad); border-radius: 3px 3px 0 0; min-height: 0; }
.timeline .day span { font-size: 9px; color: var(--dim); text-align: center; }
.tag { display: inline-block; font-size: 10.5px; color: var(--dim); border: 1px solid var(--line); border-radius: 5px; padding: 0 5px; margin-right: 4px; }
.reveal { border: 1px solid rgba(61, 220, 151, 0.45); background: rgba(61, 220, 151, 0.06); border-radius: var(--radius); padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.reveal .token { font-size: 15px; word-break: break-all; color: var(--accent); }
ul.plain { margin: 0; padding-left: 18px; }
ul.plain li { margin-bottom: 3px; }
.muted-box { border: 1px dashed var(--line-2); border-radius: 8px; padding: 18px; color: var(--dim); text-align: center; }
.toast { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); background: #1b2a28; border: 1px solid var(--line-2); border-left: 3px solid var(--accent); padding: 9px 14px; border-radius: 8px; z-index: 20; box-shadow: 0 10px 30px rgba(0,0,0,0.45); }
.toast.bad { border-left-color: var(--bad); }
.mono-small { font-size: 11.5px; color: var(--dim); word-break: break-all; }
@media (max-width: 640px) {
  main { padding: 14px; gap: 12px; }
  header { padding: 10px 14px; }
  nav.tabs { padding: 8px 14px; gap: 4px; }
  nav.tabs button { padding: 5px 10px; font-size: 12.5px; }
  #who { font-size: 11px; }
  h2 { font-size: 16px; }
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpi .value { font-size: 20px; }
  td, th { padding: 6px; }
}
@media (max-width: 1100px) { .medium-hide { display: none !important; } }
@media (max-width: 560px) { .narrow-hide { display: none !important; } }
</style>
</head>
<body>
<header>
  <div class="brand"><span class="dot">&#9679;</span> agent-env <span class="dim">console</span></div>
  <span id="version" class="pill hidden"></span>
  <div class="spacer"></div>
  <span id="who" class="dim"></span>
  <button id="signout" class="ghost hidden" type="button">sign out</button>
</header>

<div id="gate" class="gate">
  <form id="gate-form">
    <h1>Connect</h1>
    <p class="dim" style="margin:0">Paste a token. The console prints a fresh admin token the first time it starts; agent tokens only unlock what their scopes allow.</p>
    <p class="dim" style="font-size:11.5px;margin:0">Started with <code>AGENT_ENV_UI_TOKEN</code>? Paste that value — a local convention keeps it in <code>.agent-env/ui-token</code>. An embedded preview panel cannot carry <code>#token=…</code>, so paste it once here: this tab keeps it, and a plain tab can use <code>/#token=…</code> instead.</p>
    <input id="token-input" type="password" placeholder="aenv_..." autocomplete="off" spellcheck="false">
    <button class="primary" type="submit">Open console</button>
    <p id="gate-error" class="error"></p>
    <p class="dim" style="font-size:11.5px;margin:0">Create one: <code>agent-env-mcp --token-create "my-agent"</code></p>
  </form>
</div>

<nav id="tabs" class="tabs hidden">
  <button type="button" data-view="overview">Overview</button>
  <button type="button" data-view="apps">Apps</button>
  <button type="button" data-view="pages">Pages</button>
  <button type="button" data-view="dns">DNS</button>
  <button type="button" data-view="traces">Traces</button>
  <button type="button" data-view="analysis">Analysis</button>
  <button type="button" data-view="assist">Assist</button>
      <button type="button" data-view="handovers">Handovers</button>
    <button type="button" data-view="tasks">Tasks</button>
  <button type="button" data-view="tokens">Tokens</button>
  <button type="button" data-view="memory">Memory</button>
  <button type="button" data-view="skills">Skills</button>
      <button type="button" data-view="sources">Sources</button>
    <button type="button" data-view="secrets">Secrets</button>
</nav>

<main id="main" class="hidden"></main>

<script>
(function () {
  'use strict';

  var state = {
    token: sessionStorage.getItem('agent-env-token') || '',
    label: '',
    role: '',
    scopes: [],
    view: 'overview',
    timer: 0,
    traceStatus: '',
    traceTool: '',
    handoverId: '',
    tokenReveal: null,
    memoryKey: '',
    skillName: '',
    sourceBrowse: null,
    sourceImport: null,
    sourceQuery: '',
    appLogs: null,
    pagesNotice: null,
    pagesHistory: null,
    pagesDomains: null,
    dnsZone: '',
    dnsNotice: null,
    dnsRecords: [],
    dnsEdit: null
  };

  function el(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function fmtDay(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString(undefined, { month: 'short', day: '2-digit' });
  }

  function fmtMs(ms) {
    if (ms === null || ms === undefined) return '—';
    if (ms < 1000) return Math.round(ms) + ' ms';
    if (ms < 60000) return (ms / 1000).toFixed(2) + ' s';
    return Math.round(ms / 60000) + ' min';
  }

  function fmtPct(value) { return (Number(value || 0) * 100).toFixed(1) + '%'; }

  // What is left of a lease, in the largest unit that stays readable.
  function fmtLeft(seconds) {
    var s = Math.max(0, Math.round(Number(seconds || 0)));
    if (s >= 3600) return Math.floor(s / 3600) + 'h ' + Math.round((s % 3600) / 60) + 'm';
    if (s >= 60) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    return s + 's';
  }
  function fmtTokens(value) {
    var n = Number(value || 0);
    if (n < 1000) return String(n);
    if (n < 100000) return (n / 1000).toFixed(1) + 'k';
    return Math.round(n / 1000) + 'k';
  }

  function plural(count, word) {
    if (Number(count) === 1) return count + ' ' + word;
    return count + ' ' + (/[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's');
  }

  function shortId(id) { return id ? String(id).slice(0, 10) : '—'; }

  function toast(message, bad) {
    var node = document.createElement('div');
    node.className = 'toast' + (bad ? ' bad' : '');
    node.textContent = message;
    document.body.appendChild(node);
    setTimeout(function () { node.remove(); }, 3200);
  }

  function api(path, options) {
    options = options || {};
    var headers = { 'content-type': 'application/json' };
    if (state.token) headers.authorization = 'Bearer ' + state.token;
    return fetch(path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    }).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (data) {
        if (response.status === 401) {
          showGate((data && data.error) || 'Token rejected.');
          throw new Error('unauthorized');
        }
        if (!response.ok) throw new Error((data && (data.error || data.message)) || ('HTTP ' + response.status));
        return data;
      });
    });
  }

  function can(scope) {
    return state.role === 'admin' || state.scopes.indexOf('admin') >= 0 || state.scopes.indexOf(scope) >= 0;
  }

  function showGate(message) {
    stopPolling();
    el('gate').classList.remove('hidden');
    el('tabs').classList.add('hidden');
    el('main').classList.add('hidden');
    el('signout').classList.add('hidden');
    el('gate-error').textContent = message || '';
    el('token-input').value = '';
    el('token-input').focus();
  }

  function startSession(token) {
    state.token = token;
    sessionStorage.setItem('agent-env-token', token);
    return api('/api/me').then(function (me) {
      state.label = me.label;
      state.role = me.role;
      state.scopes = me.scopes || [];
      el('gate').classList.add('hidden');
      el('tabs').classList.remove('hidden');
      el('main').classList.remove('hidden');
      el('signout').classList.remove('hidden');
      el('who').textContent = me.label + ' · ' + me.role;
      if (me.version) {
        el('version').textContent = 'v' + me.version;
        el('version').classList.remove('hidden');
      }
      render();
    }).catch(function (error) {
      if (error && error.message === 'unauthorized') return;
      showGate(error && error.message ? error.message : 'Could not connect.');
      throw error;
    });
  }

  function stopPolling() {
    if (state.timer) { clearInterval(state.timer); state.timer = 0; }
  }

  function startPolling() {
    stopPolling();
    if (state.view === 'traces' || state.view === 'overview' || state.view === 'analysis' || state.view === 'apps') {
      state.timer = setInterval(function () {
        if (document.hidden) return;
        render(true);
      }, 5000);
    }
  }

  function setActiveTab() {
    var buttons = document.querySelectorAll('nav.tabs button');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].className = buttons[i].getAttribute('data-view') === state.view ? 'active' : '';
    }
  }

  var renderId = 0;

  function paint(id, html) {
    if (id !== renderId) return;
    el('main').innerHTML = html;
  }

  function render(quiet) {
    setActiveTab();
    if (!quiet) el('main').innerHTML = '<div class="card dim">Loading…</div>';
    var view = state.view;
    var run = views[view] || views.overview;
    var id = ++renderId;
    run(id).catch(function (error) {
      if (error && error.message === 'unauthorized') return;
      if (id !== renderId) return;
      el('main').innerHTML = '<div class="card bad">' + esc(error && error.message ? error.message : String(error)) + '</div>';
    });
    if (!quiet) startPolling();
  }

  function kpi(label, value, note) {
    return '<div class="card kpi"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + '</div>' +
      (note ? '<div class="note">' + esc(note) + '</div>' : '') + '</div>';
  }

  var views = {};

  function capabilityRow(name, available, version, required) {
    return '<tr><td><b>' + esc(name) + '</b>' + (required ? ' <span class="pill">required</span>' : '') + '</td>' +
      '<td>' + (available ? '<span class="pill ok">ready</span>' : '<span class="pill bad">missing</span>') + '</td>' +
      '<td class="mono-small medium-hide">' + esc(version || '—') + '</td></tr>';
  }

  views.overview = function (renderId) {
    return Promise.all([api('/api/overview'), api('/api/capabilities')]).then(function (results) {
      var data = results[0];
      var caps = results[1];
      var counts = data.counts;
      var html = '<h2>Overview</h2><div class="cards">' +
        kpi('Sessions', counts.sessions, counts.activeSessions + ' active now') +
        kpi('Tool calls', counts.toolCalls, counts.events + ' trace events') +
        kpi('Failures', counts.errors, fmtPct(counts.errorRate) + ' of calls') +
        kpi('p95 latency', fmtMs(counts.p95Ms), 'median ' + fmtMs(counts.p50Ms)) +
        kpi('Memory notes', counts.memory, 'one JSON file per key') +
        kpi('Skills', counts.skills, 'SKILL.md folders') +
        kpi('Handovers', counts.handovers, counts.handoverCoverage + ' of ' + counts.sessions + ' sessions covered') +
        kpi('Open tasks', counts.openTasks, counts.tasks + ' on the shared plan') +
        kpi('Secrets', counts.secrets, 'names only, values encrypted') +
        kpi('API tokens', counts.tokens, counts.activeTokens + ' active') +
        kpi('Context (est.)', fmtTokens(counts.contextTokens), fmtTokens(counts.contextAverageTokens) + ' per call') +
        kpi('Hosted apps', counts.apps, counts.runningApps + ' running in Docker') +
        '</div>';

      html += '<div class="split"><section class="card"><h3>Roots</h3><table><tbody>';
      Object.keys(data.roots).forEach(function (key) {
        html += '<tr><td class="dim" style="width:110px">' + esc(key) + '</td><td class="mono-small">' + esc(data.roots[key]) + '</td></tr>';
      });
      html += '</tbody></table></section>';

      var limits = data.limits;
      html += '<section class="card"><h3>Limits</h3><table><tbody>' +
        '<tr><td class="dim" style="width:160px">shell</td><td>' + esc(limits.shell) + '</td></tr>' +
        '<tr><td class="dim">command timeout</td><td>' + esc(limits.command_timeout_ms) + ' ms</td></tr>' +
        '<tr><td class="dim">max output chars</td><td>' + esc(limits.max_output_chars) + '</td></tr>' +
        '<tr><td class="dim">unsafe commands</td><td>' + (limits.unsafe_commands_allowed ? '<span class="pill warn">allowed</span>' : '<span class="pill ok">blocked</span>') + '</td></tr>' +
        '<tr><td class="dim">trace retention</td><td>' + esc(data.traceRetention) + ' events</td></tr>' +
        '<tr><td class="dim">agent label</td><td>' + esc(data.agent) + '</td></tr>' +
        '</tbody></table></section></div>';

      var docker = caps.docker || {};
      var otherTools = (caps.tools || []).filter(function (tool) { return tool.name !== 'browser' && tool.name !== 'docker'; });
      html += '<section class="card"><h3>Toolchain</h3>' +
        '<div class="dim" style="margin-bottom:8px">What this machine can actually run. <b>env_check</b> returns the same list to an agent; <b>agent-env-mcp --check</b> prints it in a terminal.</div>' +
        '<table><thead><tr><th>tool</th><th>status</th><th class="medium-hide">version</th></tr></thead><tbody>' +
        capabilityRow('browser', caps.browser && caps.browser.available, caps.browser && caps.browser.version, (caps.required || []).indexOf('browser') >= 0) +
        capabilityRow('docker', docker.available, docker.available ? 'server ' + (docker.serverVersion || 'unknown') : (docker.error || ''), (caps.required || []).indexOf('docker') >= 0) +
        otherTools.map(function (tool) {
          return capabilityRow(tool.name, tool.available, tool.version, tool.required);
        }).join('') +
        '</tbody></table>';

      var fixes = (caps.install_hints || []).filter(function (hint) {
        return hint.tool === 'browser' || (caps.required || []).indexOf(hint.tool) >= 0;
      });
      if (fixes.length) {
        html += '<div class="muted-box" style="margin-top:10px">' + fixes.map(function (hint) {
          return '<div><b>' + esc(hint.tool) + '</b> · ' + esc(hint.hint) + '</div>';
        }).join('') + '</div>';
      }
      html += '</section>';

      html += '<section class="card"><h3>Tool groups</h3><div class="chips">';
      data.toolGroups.forEach(function (group) {
        html += '<span class="chip"><b>' + esc(group.group) + '</b> · ' + esc(group.tools.join(', ')) + '</span>';
      });
      html += '</div></section>';

      if (data.latestHandover) {
        html += '<section class="card"><h3>Latest handover</h3><div class="t">' + esc(data.latestHandover.title) + '</div>' +
          '<div class="m mono-small">' + esc(data.latestHandover.sessionId) + ' · ' + esc(fmtTime(data.latestHandover.updatedAt)) + '</div></section>';
      }

      paint(renderId, html);
    });
  };

  function appStatusPill(status) {
    var kind = status === 'running' ? 'ok' : (status === 'missing' || status === 'error' ? 'bad' : 'warn');
    return '<span class="pill ' + kind + '">' + esc(status) + '</span>';
  }

  views.apps = function (renderId) {
    return api('/api/apps').then(function (data) {
      var engine = data.engine;
      var html = '<h2>Apps</h2>';

      html += '<section class="card"><h3>Docker engine</h3>' +
        (engine.available
          ? '<span class="pill ok">ready</span> <span class="dim">server ' + esc(engine.serverVersion || 'unknown') +
            (engine.clientVersion ? ' · client ' + esc(engine.clientVersion) : '') + ' · <code>' + esc(engine.command) + '</code></span>'
          : '<span class="pill bad">not reachable</span> <div class="mono-small" style="margin-top:8px">' + esc(engine.error || 'no answer') +
            '</div><div class="dim" style="margin-top:8px">' + esc(engine.hint || '') + '</div>') +
        '</section>';

      if (!data.apps.length) {
        html += '<div class="card muted-box">Nothing hosted yet. An agent runs <b>app_deploy</b> with a folder that has a Dockerfile, an image, or a compose file; the URL it answers on appears here.</div>';
      } else {
        html += '<section class="card"><table><thead><tr><th>app</th><th>status</th><th>url</th><th class="medium-hide">image</th><th class="medium-hide">port</th><th class="medium-hide">updated</th><th></th></tr></thead><tbody>';
        data.apps.forEach(function (app) {
          html += '<tr><td><b>' + esc(app.name) + '</b><div class="mono-small">' + esc(app.mode) +
            (app.envNames && app.envNames.length ? ' · ' + esc(app.envNames.length) + ' env' : '') + '</div></td>' +
            '<td>' + appStatusPill(app.status) + '</td>' +
            '<td>' + (app.url ? '<a href="' + esc(app.url) + '" target="_blank" rel="noreferrer">' + esc(app.url) + '</a>' : '<span class="dim">no port</span>') + '</td>' +
            '<td class="mono-small medium-hide">' + esc(app.image) + '</td>' +
            '<td class="mono-small medium-hide">' + (app.port ? esc(app.port.host || 'auto') + ' → ' + esc(app.port.container) : '—') + '</td>' +
            '<td class="mono-small medium-hide">' + esc(fmtTime(app.updatedAt)) + '</td>' +
            '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button type="button" data-action="app-logs" data-name="' + esc(app.name) + '">logs</button>' +
            (!can('apps:write') ? '' :
              (app.status === 'running'
                ? '<button type="button" data-action="app-stop" data-name="' + esc(app.name) + '">stop</button>'
                : '<button type="button" data-action="app-start" data-name="' + esc(app.name) + '">start</button>') +
              '<button type="button" class="danger" data-action="app-remove" data-name="' + esc(app.name) + '">remove</button>') +
            '</div></td></tr>';
        });
        html += '</tbody></table></section>';
      }

      if (state.appLogs) {
        html += '<section class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:10px">' +
          '<h3 style="margin:0">Logs · ' + esc(state.appLogs.name) + '</h3>' +
          '<div style="display:flex;gap:6px"><button type="button" data-action="app-logs" data-name="' + esc(state.appLogs.name) + '">refresh</button>' +
          '<button type="button" class="ghost" data-action="close-app-logs">close</button></div></div>' +
          '<pre>' + esc(state.appLogs.text) + '</pre></section>';
      }

      paint(renderId, html);
    });
  };

  views.pages = function (renderId) {
    return api('/api/pages').then(function (data) {
      var html = '<h2>Cloudflare Pages</h2>';

      html += '<section class="card"><h3>Publish a built folder</h3>' +
        '<div class="dim" style="margin-bottom:8px">Uploads the folder with Cloudflare\'s Direct Upload API and returns <code>https://&lt;project&gt;.pages.dev</code>. Build it first: the folder must hold <code>index.html</code>. The API token and account id come from <code>AGENT_ENV_CLOUDFLARE_*</code> or the encrypted secret store; neither is shown or logged here.</div>';
      if (can('apps:write')) {
        html += '<div class="toolbar">' +
          '<input id="pages-directory" placeholder="folder, e.g. dist" autocomplete="off">' +
          '<input id="pages-project" placeholder="project (folder name)" autocomplete="off">' +
          '<input id="pages-branch" placeholder="branch (main)" autocomplete="off">' +
          '<button type="button" class="primary" data-action="pages-deploy">deploy</button>' +
          '</div>';
      } else {
        html += '<div class="dim">A token with the <code>apps:write</code> scope can publish and delete.</div>';
      }
      if (state.pagesNotice) {
        html += '<p class="' + (state.pagesNotice.kind === 'error' ? 'error' : 'dim') + '" style="margin:8px 0 0">' + esc(state.pagesNotice.text) + '</p>';
      }
      html += '</section>';

      if (!data.projects || !data.projects.length) {
        html += '<div class="card muted-box">No Pages project on this account yet. Publish a folder above, or let an agent call <b>pages_deploy</b>; the project appears here.</div>';
      } else {
        html += '<section class="card"><table><thead><tr><th>project</th><th>url</th><th>latest deployment</th><th class="medium-hide">deployed from</th><th class="medium-hide">updated</th><th></th></tr></thead><tbody>';
        data.projects.forEach(function (project) {
          var latest = project.latestDeployment;
          var pill = latest && latest.status
            ? '<span class="pill ' + (latest.status === 'success' ? 'ok' : (latest.status === 'failure' ? 'bad' : 'warn')) + '">' + esc(latest.status) + '</span>'
            : '<span class="pill">no deployment</span>';
          html += '<tr><td><b>' + esc(project.project) + '</b>' +
            (project.deployedFrom ? ' <span class="tag">this server</span>' : '') + '</td>' +
            '<td><a href="' + esc(project.url) + '" target="_blank" rel="noreferrer">' + esc(project.url) + '</a></td>' +
            '<td>' + pill + (latest && latest.stage ? ' <span class="mono-small">' + esc(latest.stage) + '</span>' : '') +
            (latest && latest.url ? '<div class="mono-small"><a href="' + esc(latest.url) + '" target="_blank" rel="noreferrer">' + esc(latest.url) + '</a></div>' : '') + '</td>' +
            '<td class="mono-small medium-hide">' + (project.deployedFrom ? esc(project.deployedFrom.directory) : '<span class="dim">not from this home</span>') + '</td>' +
            '<td class="mono-small medium-hide">' + esc(fmtTime(project.deployedFrom ? project.deployedFrom.updatedAt : project.createdAt)) + '</td>' +
            '<td><button type="button" data-action="pages-history" data-project="' + esc(project.project) + '">history</button> ' +
            '<button type="button" data-action="pages-domains" data-project="' + esc(project.project) + '">domains</button> ' +
            (!can('apps:write') ? '' : '<button type="button" class="danger" data-action="pages-remove" data-project="' + esc(project.project) + '">delete</button>') + '</td></tr>';
        });
        html += '</tbody></table></section>';
      }

      if (state.pagesHistory) {
        var historyProject = state.pagesHistory;
        html += '<section class="card"><h3>Deployments · ' + esc(historyProject.project) + '</h3>';
        if (historyProject.error) {
          html += '<p class="error">' + esc(historyProject.error) + '</p>';
        } else if (historyProject.loading) {
          html += '<div class="dim">Reading the deployment history…</div>';
        } else if (!historyProject.deployments.length) {
          html += '<div class="dim">No deployment on this project yet.</div>';
        } else {
          html += '<div class="dim" style="margin-bottom:8px">Newest first, 10 at a time. <b>Roll back</b> moves production to that deployment; the newer one stays in the list.</div>';
          html += '<table><thead><tr><th>deployment</th><th>created</th><th>environment</th><th>status</th><th class="medium-hide">commit</th><th></th></tr></thead><tbody>';
          historyProject.deployments.forEach(function (deployment, index) {
            var deploymentStatus = deployment.status
              ? '<span class="pill ' + (deployment.status === 'success' ? 'ok' : (deployment.status === 'failure' ? 'bad' : 'warn')) + '">' + esc(deployment.status) + '</span>'
              : '<span class="pill">—</span>';
            var canRollBack = can('apps:write') && index > 0 && deployment.status === 'success' && deployment.environment === 'production';
            html += '<tr><td class="mono-small">' +
              (deployment.url
                ? '<a href="' + esc(deployment.url) + '" target="_blank" rel="noreferrer">' + esc(deployment.shortId || deployment.id) + '</a>'
                : esc(deployment.shortId || deployment.id)) +
              (deployment.isSkipped ? ' <span class="tag">skipped</span>' : '') + '</td>' +
              '<td class="mono-small">' + esc(fmtTime(deployment.createdAt)) + '</td>' +
              '<td class="mono-small">' + esc(deployment.environment || '—') + '</td>' +
              '<td>' + deploymentStatus + '</td>' +
              '<td class="mono-small medium-hide">' + esc(deployment.commitMessage || '—') + '</td>' +
              '<td>' + (canRollBack ? '<button type="button" data-action="pages-rollback" data-project="' + esc(historyProject.project) + '" data-deployment="' + esc(deployment.id) + '">roll back</button>' : '') + '</td></tr>';
          });
          html += '</tbody></table>';
        }
        html += '</section>';
      }

      if (state.pagesDomains) {
        var domainsState = state.pagesDomains;
        html += '<section class="card"><h3>Custom domains · ' + esc(domainsState.project) + '</h3>';
        if (can('apps:write')) {
          html += '<div class="toolbar">' +
            '<input id="pages-domain" placeholder="www.example.com" autocomplete="off">' +
            '<button type="button" class="primary" data-action="pages-domain-add" data-project="' + esc(domainsState.project) + '">attach</button>' +
            '<span class="dim">A hostname in a zone on this Cloudflare account is wired up automatically; any other one needs the CNAME the result names.</span></div>';
        }
        if (domainsState.error) {
          html += '<p class="error">' + esc(domainsState.error) + '</p>';
        } else if (domainsState.loading) {
          html += '<div class="dim">Reading the domains…</div>';
        } else if (!domainsState.domains.length) {
          html += '<div class="dim">No custom domain on this project yet. It keeps answering on its pages.dev address.</div>';
        } else {
          html += '<table><thead><tr><th>domain</th><th>status</th><th class="medium-hide">DNS</th><th class="medium-hide">created</th><th></th></tr></thead><tbody>';
          domainsState.domains.forEach(function (domain) {
            var domainStatus = domain.status
              ? '<span class="pill ' + (domain.status === 'active' ? 'ok' : (domain.status === 'error' || domain.status === 'blocked' ? 'bad' : 'warn')) + '">' + esc(domain.status) + '</span>'
              : '<span class="pill">—</span>';
            var dnsHint = domain.validation && domain.validation.txtName
              ? 'TXT ' + domain.validation.txtName
              : (domain.zoneTag ? 'automatic (zone here)' : '—');
            html += '<tr><td><b>' + esc(domain.name) + '</b></td>' +
              '<td>' + domainStatus + '</td>' +
              '<td class="mono-small medium-hide">' + esc(dnsHint) + '</td>' +
              '<td class="mono-small medium-hide">' + esc(fmtTime(domain.createdAt)) + '</td>' +
              '<td>' + (!can('apps:write') ? '' : '<button type="button" class="danger" data-action="pages-domain-remove" data-project="' + esc(domainsState.project) + '" data-domain="' + esc(domain.name) + '">detach</button>') + '</td></tr>';
          });
          html += '</tbody></table>';
        }
        html += '</section>';
      }

      paint(renderId, html);
    });
  };

  views.dns = function (renderId) {
    return api('/api/dns/zones').then(function (data) {
      var zones = data.zones || [];
      var active = state.dnsZone;
      if (active && !zones.some(function (zone) { return zone.name === active; })) active = '';
      if (!active && zones.length) active = zones[0].name;
      state.dnsZone = active;
      var recordsRequest = active
        ? api('/api/dns/zones/' + encodeURIComponent(active) + '/records?limit=200')
        : Promise.resolve({ records: [], count: 0 });
      return recordsRequest.then(function (records) {
        var html = '<h2>DNS</h2>';
        html += '<section class="card"><h3>Zones on this Cloudflare account</h3>';
        if (!zones.length) {
          html += '<div class="dim">No zone this token can read. A domain whose DNS is hosted elsewhere is not a zone here: create the Pages CNAME at that provider — <b>pages_domain_add</b> names it in <code>dnsSetup</code>.</div>';
        } else {
          html += '<div class="toolbar"><select id="dns-zone">' + zones.map(function (zone) {
            return '<option value="' + esc(zone.name) + '"' + (zone.name === active ? ' selected' : '') + '>' + esc(zone.name) + (zone.status ? ' · ' + esc(zone.status) : '') + '</option>';
          }).join('') + '</select>' +
            '<button type="button" data-action="dns-zone">show records</button>' +
            '<span class="dim">' + esc(plural(zones.length, 'zone')) + ' · Cloudflare serves their DNS</span></div>';
        }
        if (state.dnsNotice) {
          html += '<p class="' + (state.dnsNotice.kind === 'error' ? 'error' : 'dim') + '" style="margin:8px 0 0">' + esc(state.dnsNotice.text) + '</p>';
        }
        html += '</section>';

        if (active) {
          var rows = records.records || [];
          state.dnsRecords = rows;
          html += '<section class="card"><h3>Records · ' + esc(active) + '</h3>';
          if (can('dns:write')) {
            html += '<div class="toolbar">' +
              '<select id="dns-type"><option>A</option><option>AAAA</option><option selected>CNAME</option><option>TXT</option><option>MX</option><option>NS</option><option>PTR</option></select>' +
              '<input id="dns-name" placeholder="@ or www" autocomplete="off">' +
              '<input id="dns-content" placeholder="value, e.g. my-site.pages.dev" autocomplete="off">' +
              '<input id="dns-ttl" placeholder="ttl (1 = auto)" autocomplete="off" size="10">' +
              '<label class="dim"><input type="checkbox" id="dns-proxied"> proxied</label>' +
              '<button type="button" class="primary" data-action="dns-record-add" data-zone="' + esc(active) + '">add record</button></div>' +
              '<div class="dim" style="margin-bottom:8px">A Pages custom domain needs the CNAME <b>pages_domain_add</b> names: <code>www</code> → <code>&lt;project&gt;.pages.dev</code>. A proxied CNAME is fine.</div>';
          } else {
            html += '<div class="dim">A token with the <code>dns:write</code> scope can add and delete records.</div>';
          }
          if (state.dnsEdit) {
            var editRecord = state.dnsEdit;
            var editableTypes = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'PTR'];
            var typeKnown = editableTypes.indexOf(editRecord.type) >= 0;
            html += '<div class="muted-box" style="margin:10px 0"><h3 style="margin:0 0 8px">Edit record · ' + esc(editRecord.name) + '</h3>';
            if (!typeKnown) {
              html += '<div class="dim">This is a ' + esc(editRecord.type) + ' record with a structured data map, which this form cannot change. Edit it in the Cloudflare dashboard.</div>' +
                '<div class="toolbar"><button type="button" class="ghost" data-action="dns-record-cancel">cancel</button></div>';
            } else {
              html += '<div class="toolbar">' +
                '<select id="dns-edit-type">' + editableTypes.map(function (t) {
                  return '<option value="' + t + '"' + (t === editRecord.type ? ' selected' : '') + '>' + t + '</option>';
                }).join('') + '</select>' +
                '<input id="dns-edit-name" value="' + esc(editRecord.name) + '" autocomplete="off">' +
                '<input id="dns-edit-content" value="' + esc(editRecord.content === null ? '' : editRecord.content) + '" autocomplete="off">' +
                '<input id="dns-edit-ttl" value="' + esc(editRecord.ttl === null ? '' : editRecord.ttl) + '" size="8" placeholder="ttl" autocomplete="off">' +
                '<input id="dns-edit-priority" value="' + esc(editRecord.priority === null ? '' : editRecord.priority) + '" size="8" placeholder="priority" autocomplete="off">' +
                '<label class="dim"><input type="checkbox" id="dns-edit-proxied"' + (editRecord.proxied ? ' checked' : '') + '> proxied</label>' +
                '<button type="button" class="primary" data-action="dns-record-save" data-zone="' + esc(active) + '" data-record="' + esc(editRecord.id) + '">save changes</button>' +
                '<button type="button" class="ghost" data-action="dns-record-cancel">cancel</button></div>' +
                '<div class="dim">Only the fields you send change; the record is read back from Cloudflare after the PATCH. Saving asks for confirmation.</div>';
            }
            html += '</div>';
          }
          if (!rows.length) {
            html += '<div class="dim">No record in this zone.</div>';
          } else {
            html += '<table><thead><tr><th>type</th><th>name</th><th>content</th><th class="medium-hide">ttl</th><th class="medium-hide">proxy</th><th></th></tr></thead><tbody>';
            rows.forEach(function (record) {
              html += '<tr><td><span class="pill">' + esc(record.type) + '</span></td>' +
                '<td class="mono-small">' + esc(record.name) + '</td>' +
                '<td class="mono-small">' + esc(record.content === null ? '—' : record.content) +
                  (record.priority !== null ? ' <span class="tag">priority ' + esc(record.priority) + '</span>' : '') + '</td>' +
                '<td class="mono-small medium-hide">' + esc(record.ttl === 1 ? 'auto' : record.ttl) + '</td>' +
                '<td class="medium-hide">' + (record.proxied ? '<span class="pill ok">proxied</span>' : '<span class="pill">dns only</span>') + '</td>' +
                '<td>' + (!can('dns:write') ? '' :
                  '<button type="button" data-action="dns-record-edit" data-record="' + esc(record.id) + '">edit</button> ' +
                  '<button type="button" class="danger" data-action="dns-record-remove" data-zone="' + esc(active) + '" data-record="' + esc(record.id) + '" data-name="' + esc(record.name) + '">delete</button>') + '</td></tr>';
            });
            html += '</tbody></table>';
          }
          html += '</section>';
        }
        paint(renderId, html);
      });
    });
  };

  views.traces = function (renderId) {
    var query = '/api/traces?limit=150';
    if (state.traceStatus) query += '&status=' + encodeURIComponent(state.traceStatus);
    if (state.traceTool) query += '&tool=' + encodeURIComponent(state.traceTool);
    return api(query).then(function (data) {
      var html = '<h2>Traces</h2><div class="toolbar">' +
        '<select id="trace-status"><option value="">all statuses</option><option value="ok">ok</option><option value="error">error</option></select>' +
        '<input id="trace-tool" placeholder="filter by tool" value="' + esc(state.traceTool) + '">' +
        '<button type="button" data-action="reload">refresh</button>' +
        '<span class="dim">' + esc(plural(data.total, 'event')) + ' in the window · auto-refresh 5s</span></div>';

      if (!data.events.length) {
        html += '<div class="card muted-box">No trace events yet. Start the MCP server and call a tool, or POST to /api/traces with an agent token.</div>';
      } else {
        html += '<section class="card"><table><thead><tr><th>time</th><th>session</th><th>tool / step</th><th class="narrow-hide">kind</th><th>status</th><th>duration</th><th class="narrow-hide">detail</th></tr></thead><tbody>';
        data.events.slice().reverse().forEach(function (event) {
          html += '<tr>' +
            '<td class="dim mono-small">' + esc(fmtTime(event.ts)) + '</td>' +
            '<td class="mono-small" title="' + esc(event.sessionId) + '">' + esc(shortId(event.sessionId)) + '</td>' +
            '<td>' + esc(event.tool || '—') + '</td>' +
            '<td class="dim narrow-hide">' + esc(event.kind) + '</td>' +
            '<td><span class="pill ' + (event.status === 'error' ? 'bad' : 'ok') + '">' + esc(event.status) + '</span></td>' +
            '<td>' + esc(fmtMs(event.durationMs)) + '</td>' +
            '<td class="mono-small narrow-hide" title="' + esc(event.error || event.args || '') + '">' + esc((event.error || event.args || '').slice(0, 90)) + '</td>' +
            '</tr>';
        });
        html += '</tbody></table></section>';
      }
      paint(renderId, html);
      var statusSelect = el('trace-status');
      if (statusSelect) {
        statusSelect.value = state.traceStatus;
        statusSelect.addEventListener('change', function () { state.traceStatus = statusSelect.value; render(); });
      }
      var toolInput = el('trace-tool');
      if (toolInput) {
        toolInput.addEventListener('change', function () { state.traceTool = toolInput.value.trim(); render(); });
      }
    });
  };

  views.analysis = function (renderId) {
    return api('/api/analysis').then(function (data) {
      var totals = data.totals;
      var html = '<h2>Analysis</h2><section class="card"><h3>Findings</h3><ul class="insights">';
      data.insights.forEach(function (line) { html += '<li>' + esc(line) + '</li>'; });
      html += '</ul></section>';

      html += '<div class="cards">' +
        kpi('Calls', totals.calls, fmtPct(totals.errorRate) + ' failed') +
        kpi('Average', fmtMs(totals.averageMs), 'p50 ' + fmtMs(totals.p50Ms)) +
        kpi('p95', fmtMs(totals.p95Ms), 'max ' + fmtMs(totals.maxMs)) +
        kpi('Tokens (est.)', fmtTokens(totals.tokens), 'avg ' + fmtTokens(totals.averageTokens) + ' per call') +
        kpi('Sessions', data.sessions.length, data.handovers.covered + ' with a handover') +
        kpi('Window', plural(data.window.events, 'event'), data.window.from ? fmtDay(data.window.from) + ' → ' + fmtDay(data.window.to) : 'empty') +
        '</div>';

      html += '<section class="card"><h3>Per tool</h3><table><thead><tr><th>tool</th><th>calls</th><th>errors</th><th>tokens</th><th class="narrow-hide">avg</th><th>p50</th><th>p95</th><th>max</th><th class="narrow-hide" style="width:22%">share</th><th class="narrow-hide">last</th></tr></thead><tbody>';
      var maxCalls = 1;
      data.tools.forEach(function (tool) { if (tool.calls > maxCalls) maxCalls = tool.calls; });
      if (!data.tools.length) html += '<tr><td colspan="10" class="dim">No calls recorded.</td></tr>';
      data.tools.forEach(function (tool) {
        html += '<tr><td>' + esc(tool.tool) + '</td><td>' + esc(tool.calls) + '</td>' +
          '<td class="' + (tool.errors > 0 ? 'bad' : 'dim') + '">' + esc(tool.errors) + '</td>' +
          '<td>' + esc(fmtTokens(tool.tokens)) + '</td><td class="dim narrow-hide">' + esc(fmtTokens(tool.averageTokens)) + '</td>' +
          '<td>' + esc(fmtMs(tool.p50Ms)) + '</td><td>' + esc(fmtMs(tool.p95Ms)) + '</td><td>' + esc(fmtMs(tool.maxMs)) + '</td>' +
          '<td class="narrow-hide"><div class="bar"><span style="width:' + Math.round((tool.calls / maxCalls) * 100) + '%"></span></div></td>' +
          '<td class="dim mono-small narrow-hide">' + esc(fmtTime(tool.lastAt)) + '</td></tr>';
      });
      html += '</tbody></table></section>';

      if (data.timeline.length) {
        var maxDay = 1;
        data.timeline.forEach(function (day) { if (day.calls > maxDay) maxDay = day.calls; });
        html += '<section class="card"><h3>Timeline</h3><div class="timeline">';
        data.timeline.slice(-30).forEach(function (day) {
          var height = Math.max(2, Math.round((day.calls / maxDay) * 66));
          var errHeight = Math.round((day.errors / Math.max(1, day.calls)) * height);
          html += '<div class="day" title="' + esc(day.date + ': ' + day.calls + ' calls, ' + day.errors + ' errors') + '">' +
            '<div class="e" style="height:' + errHeight + 'px"></div>' +
            '<div class="b" style="height:' + height + 'px"></div>' +
            '<span>' + esc(day.date.slice(5)) + '</span></div>';
        });
        html += '</div><div class="dim mono-small" style="margin-top:6px">blue = calls, red = errors</div></section>';
      }

      html += '<div class="split"><section class="card"><h3>Slowest calls</h3><table><tbody>';
      if (!data.slowest.length) html += '<tr><td class="dim">Nothing measured yet.</td></tr>';
      data.slowest.forEach(function (item) {
        html += '<tr><td>' + esc(item.tool) + '</td><td>' + esc(fmtMs(item.durationMs)) + '</td><td class="dim mono-small">' + esc(fmtTime(item.ts)) + '</td></tr>';
      });
      html += '</tbody></table></section><section class="card"><h3>Failures</h3><table><tbody>';
      if (!data.failures.length) html += '<tr><td class="dim">No failures in this window.</td></tr>';
      data.failures.forEach(function (item) {
        html += '<tr><td>' + esc(item.tool) + '</td><td class="bad">' + esc(item.count) + '×</td><td class="mono-small">' + esc(item.message.slice(0, 160)) + '</td></tr>';
      });
      html += '</tbody></table></section></div>';

      html += '<section class="card"><h3>Token-heavy calls <span class="dim mono-small">estimated</span></h3><table><thead><tr><th>tool</th><th>tokens</th><th>chars</th><th class="narrow-hide">when</th></tr></thead><tbody>';
      if (!data.expensive || !data.expensive.length) html += '<tr><td colspan="4" class="dim">Nothing measured yet.</td></tr>';
      (data.expensive || []).forEach(function (item) {
        html += '<tr><td>' + esc(item.tool) + '</td><td>' + esc(fmtTokens(item.tokens)) + '</td><td class="dim">' + esc(item.chars) + '</td>' +
          '<td class="dim mono-small narrow-hide">' + esc(fmtTime(item.ts)) + '</td></tr>';
      });
      html += '</tbody></table></section>';

      if (data.handovers.sessions > 0) {
        html += '<section class="card"><h3>Sessions without a handover</h3>';
        if (!data.handovers.missing.length) {
          html += '<div class="accent">Every session has one. Nothing to backfill.</div>';
        } else {
          html += '<table><tbody>';
          data.handovers.missing.forEach(function (sessionId) {
            html += '<tr><td class="mono-small">' + esc(sessionId) + '</td><td class="dim">recorded, no handover yet</td></tr>';
          });
          html += '</tbody></table>';
        }
        html += '</section>';
      }

      paint(renderId, html);
    });
  };

  views.handovers = function (renderId) {
    return api('/api/handovers').then(function (data) {
      var html = '<h2>Handovers</h2><div class="split"><section class="card"><h3>By session · ' + esc(plural(data.count, 'handover')) + '</h3><div class="list">';
      if (!data.count) {
        html += '<div class="muted-box">No handovers yet. An agent writes one with <b>handover_save</b>; the analysis tab flags sessions that never did.</div>';
      }
      data.handovers.forEach(function (item) {
        html += '<button type="button" class="item' + (item.id === state.handoverId ? ' active' : '') + '" data-action="open-handover" data-id="' + esc(item.id) + '">' +
          '<div class="t">' + esc(item.title) + '</div>' +
          '<div class="m">' + esc(item.sessionId) + ' · ' + esc(fmtTime(item.updatedAt)) + '</div>' +
          '<div class="m">' + esc(item.preview || '') + '</div>' +
          '<div class="m"><span class="tag">done ' + esc(item.counts.done) + '</span><span class="tag">next ' + esc(item.counts.next) + '</span>' +
          '<span class="tag">blockers ' + esc(item.counts.blockers) + '</span></div></button>';
      });
      html += '</div></section><section class="card" id="handover-detail"><h3>Detail</h3><div class="dim">Select a handover.</div></section></div>';
      paint(renderId, html);
      if (state.handoverId) openHandover(state.handoverId);
    });
  };

  function openHandover(id) {
    return api('/api/handovers/' + encodeURIComponent(id)).then(function (h) {
      state.handoverId = id;
      var box = el('handover-detail');
      if (!box) return;
      function list(title, items) {
        if (!items || !items.length) return '';
        return '<h4 style="margin:12px 0 6px">' + esc(title) + '</h4><ul class="plain">' +
          items.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>';
      }
      box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">' +
        '<div><div style="font-size:15px;font-weight:600">' + esc(h.title) + '</div>' +
        '<div class="mono-small">' + esc(h.sessionId) + ' · ' + esc(h.agent) + ' · updated ' + esc(fmtTime(h.updatedAt)) + '</div></div>' +
        '<button type="button" class="danger" data-action="delete-handover" data-id="' + esc(h.id) + '">delete</button></div>' +
        (h.summary ? '<h4 style="margin:12px 0 6px">Summary</h4><pre>' + esc(h.summary) + '</pre>' : '') +
        list('Done', h.done) + list('Next', h.next) + list('Blockers', h.blockers) + list('Artifacts', h.artifacts);
    }).catch(function (error) {
      toast(error.message, true);
    });
  }

  var TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'];

  views.tasks = function (renderId) {
    return api('/api/tasks').then(function (data) {
      var counts = data.counts;
      var html = '<h2>Tasks · ' + esc(plural(counts.open, 'open task')) + '</h2><div class="cards">' +
        kpi('Open', counts.open, counts.doing + ' in progress') +
        kpi('Done', counts.done, counts.total + ' on the plan') +
        kpi('Dropped', counts.dropped, 'kept as a record') +
        '</div><section class="card"><h3>Plan</h3>' +
        '<div class="dim" style="margin-bottom:8px">One list every agent reads and writes: <b>task_add</b>, <b>task_update</b>, <b>task_list</b>, <b>task_remove</b>, and <b>task_claim</b>/<b>task_release</b> for the lease. It is a plain file, <span class="mono-small">' + esc(data.file) + '</span>.</div>';
      if (can('admin')) {
        html += '<form id="new-task-form" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
          '<input id="new-task-title" placeholder="what needs doing" style="flex:2;min-width:170px" />' +
          '<input id="new-task-note" placeholder="note (optional)" style="flex:1;min-width:120px" />' +
          '<button type="submit" class="primary">add task</button></form>';
      }
      if (!data.count) {
        html += '<div class="muted-box">No tasks yet. An agent puts the first step on the plan with <b>task_add</b>.</div>';
      } else {
        html += '<table><thead><tr><th>task</th><th class="medium-hide">agent</th><th>lease</th><th></th></tr></thead><tbody>';
        data.tasks.forEach(function (task) {
          var pill = task.status === 'done' ? 'ok' : (task.status === 'doing' ? 'warn' : (task.status === 'dropped' ? 'bad' : ''));
          var lease = task.lease;
          var mine = !!lease && lease.owner === 'dashboard:' + state.label;
          var leaseCell = !lease
            ? '<span class="dim mono-small">—</span>'
            : '<b>' + esc(lease.owner) + '</b><div class="mono-small">' +
              (lease.active ? esc(fmtLeft(lease.secondsLeft)) + ' left' : 'expired') +
              ' · until ' + esc(fmtTime(lease.expiresAt)) + '</div>';
          var leaseButtons = !can('admin') ? ''
            : !lease || !lease.active
              ? ' <button type="button" class="ghost" data-action="claim-task" data-id="' + esc(task.id) + '">' + (lease ? 'take over' : 'claim') + '</button>'
              : mine
                ? ' <button type="button" class="ghost" data-action="release-task" data-id="' + esc(task.id) + '">release</button>'
                : '';
          html += '<tr><td><span class="pill ' + pill + '">' + esc(task.status) + '</span> <b>' + esc(task.title) + '</b>' +
            (task.note ? '<div class="mono-small">' + esc(task.note) + '</div>' : '') +
            '<div class="mono-small dim">' + esc(fmtTime(task.updatedAt)) + '</div></td>' +
            '<td class="medium-hide mono-small">' + esc(task.agent) + '</td>' +
            '<td>' + leaseCell + leaseButtons + '</td>' +
            '<td>' + (can('admin')
              ? '<select data-action="set-task" data-id="' + esc(task.id) + '" aria-label="status of ' + esc(task.title) + '">' +
                TASK_STATUSES.map(function (status) {
                  return '<option value="' + esc(status) + '"' + (status === task.status ? ' selected' : '') + '>' + esc(status) + '</option>';
                }).join('') + '</select>'
              : '<span class="dim mono-small">' + esc(task.status) + '</span>') +
              (can('admin') ? ' <button type="button" class="danger" data-action="delete-task" data-id="' + esc(task.id) + '" aria-label="remove task">×</button>' : '') + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '</section>';
      paint(renderId, html);
      var taskForm = el('new-task-form');
      if (taskForm) {
        taskForm.addEventListener('submit', function (event) {
          event.preventDefault();
          api('/api/tasks', { method: 'POST', body: { title: el('new-task-title').value.trim(), note: el('new-task-note').value.trim() } })
            .then(function (result) { toast('Task added'); render(); })
            .catch(function (error) { toast(error.message, true); });
        });
      }
    });
  };

  views.secrets = function (renderId) {
    return api('/api/secrets').then(function (data) {
      var html = '<h2>Secrets · ' + esc(plural(data.count, 'secret')) + '</h2><div class="split"><section class="card"><h3>Stored</h3>' +
        '<div class="dim" style="margin-bottom:8px">Encrypted with AES-256-GCM; the key is ' +
        (data.keySource === 'env' ? '<b>AGENT_ENV_SECRET_KEY</b>' : 'a generated file next to the store') +
        '. A value is never shown here, to an agent or in a log: <b>http_request</b> spends it through <span class="mono-small">{{secret:name}}</span>.</div>' +
        '<div class="mono-small dim" style="margin-bottom:8px">' + esc(data.file) + ' · mode ' + esc(data.mode) + '</div>';
      if (!data.count) {
        html += '<div class="muted-box">No secrets yet. Add the first one on the right; its value never comes back.</div>';
      } else {
        html += '<table><thead><tr><th>name</th><th class="medium-hide">length</th><th></th></tr></thead><tbody>';
        data.secrets.forEach(function (secret) {
          html += '<tr><td><b>' + esc(secret.name) + '</b>' +
            (secret.description ? '<div class="mono-small">' + esc(secret.description) + '</div>' : '') +
            '<div class="mono-small dim">' + esc(fmtTime(secret.updatedAt)) + ' · ' + esc(secret.author) + '</div></td>' +
            '<td class="medium-hide mono-small">' + esc(secret.length) + ' chars</td>' +
            '<td>' + (can('admin')
              ? '<button type="button" class="danger" data-action="delete-secret" data-name="' + esc(secret.name) + '">delete</button>'
              : '<span class="dim mono-small">admin</span>') + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '</section><section class="card"><h3>Add a secret</h3>' +
        (can('admin')
          ? '<form id="new-secret-form">' +
            '<label class="dim mono-small">name</label><input id="new-secret-name" placeholder="github-token" style="width:100%;margin:4px 0 10px" />' +
            '<label class="dim mono-small">value</label><input id="new-secret-value" type="password" autocomplete="off" placeholder="paste it once; it is not shown again" style="width:100%;margin:4px 0 10px" />' +
            '<label class="dim mono-small">description</label><input id="new-secret-desc" placeholder="what it is for" style="width:100%;margin:4px 0 10px" />' +
            '<label class="mono-small"><input id="new-secret-overwrite" type="checkbox" /> replace an existing name</label>' +
            '<div style="margin-top:10px"><button type="submit" class="primary">store secret</button></div></form>'
          : '<div class="muted-box">Storing and deleting needs an <b>admin</b> token; this one can read the list.</div>') +
        '</section></div>';
      paint(renderId, html);
      var form = el('new-secret-form');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          api('/api/secrets', {
            method: 'POST',
            body: {
              name: el('new-secret-name').value.trim(),
              value: el('new-secret-value').value,
              description: el('new-secret-desc').value.trim(),
              overwrite: el('new-secret-overwrite').checked
            }
          }).then(function (result) {
            el('new-secret-value').value = '';
            toast('Secret ' + result.name + ' ' + result.status);
            render();
          }).catch(function (error) { toast(error.message, true); });
        });
      }
    });
  };

  var ASSIST_NUMBERS = {
    ai_summarize: 'assist-max-points',
    explain_error: 'assist-max-frames',
    diff_review: 'assist-max-findings',
    commit_message: 'assist-max-length',
    changelog_draft: 'assist-limit'
  };

  views.assist = function (renderId) {
    return Promise.all([api('/api/assist'), api('/api/assist/files')]).then(function (results) {
      var catalog = results[0];
      var listing = results[1];
      var tools = catalog.tools || [];
      var html = '<h2>Assist</h2>' +
        '<div class="split"><section class="card"><h3>Run a tool</h3>' +
        '<p class="dim" style="margin:0 0 10px">' + esc(catalog.hint) + '</p>' +
        '<form id="assist-form" style="display:flex;flex-direction:column;gap:10px">' +
        '<label class="dim">tool<select id="assist-tool">' +
        tools.map(function (tool) {
          return '<option value="' + esc(tool.name) + '">' + esc(tool.name) + ' — ' + esc(tool.title) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="mono-small dim" id="assist-desc"></div>' +
        '<label class="dim assist-field" data-field="text">text or log<textarea id="assist-text" rows="7" placeholder="paste a stack trace, a build log, notes or a page…"></textarea></label>' +
        '<label class="dim assist-field" data-field="path">file in the workspace<input id="assist-path" list="assist-files" placeholder="logs/build.log">' +
        '<datalist id="assist-files">' + (listing.files || []).map(function (file) { return '<option value="' + esc(file) + '"></option>'; }).join('') + '</datalist></label>' +
        '<label class="dim assist-field" data-field="cwd">folder<input id="assist-cwd" value="."></label>' +
        '<div class="assist-field" data-field="from" style="display:flex;gap:8px">' +
        '<label class="dim" style="flex:1">from<input id="assist-from" placeholder="v1.2.0"></label>' +
        '<label class="dim" style="flex:1">to<input id="assist-to" placeholder="HEAD"></label></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<label class="assist-field dim" data-field="max_points" style="width:110px">max_points<input id="assist-max-points" type="number" value="5" min="1" max="20"></label>' +
        '<label class="assist-field dim" data-field="max_frames" style="width:110px">max_frames<input id="assist-max-frames" type="number" value="8" min="1" max="50"></label>' +
        '<label class="assist-field dim" data-field="max_findings" style="width:110px">max_findings<input id="assist-max-findings" type="number" value="20" min="1" max="100"></label>' +
        '<label class="assist-field dim" data-field="max_length" style="width:110px">max_length<input id="assist-max-length" type="number" value="72" min="20" max="200"></label>' +
        '<label class="assist-field dim" data-field="limit" style="width:110px">limit<input id="assist-limit" type="number" value="200" min="1" max="1000"></label>' +
        '</div>' +
        '<label class="assist-field" data-field="staged" style="display:flex;align-items:center;gap:6px"><input id="assist-staged" type="checkbox" style="width:auto"> <span class="dim">staged — the index, not the working tree</span></label>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<label class="dim" style="flex:1">provider<select id="assist-provider"><option value="">local (no provider)</option>' +
        (catalog.ready_providers || []).map(function (provider) {
          return '<option value="' + esc(provider) + '"' + (catalog.default_provider === provider ? ' selected' : '') + '>' + esc(provider) + '</option>';
        }).join('') + '</select></label>' +
        '<label class="dim" style="flex:1">model<input id="assist-model" placeholder="required with a provider"></label>' +
        '</div>' +
        '<div class="toolbar" style="margin:0"><button type="submit" class="primary">run</button><span class="dim mono-small" id="assist-note"></span></div>' +
        '</form></section>' +
        '<section class="card"><h3>Result</h3><div id="assist-result"><div class="muted-box">Nothing run yet. The local modes need no provider and no key; naming a provider and a model is optional.</div></div></section></div>';
      paint(renderId, html);

      function syncFields() {
        var chosen = el('assist-tool').value;
        var info = null;
        tools.forEach(function (tool) { if (tool.name === chosen) info = tool; });
        var fields = (info && info.fields) || [];
        var nodes = document.querySelectorAll('#assist-form .assist-field');
        for (var i = 0; i < nodes.length; i += 1) {
          if (fields.indexOf(nodes[i].getAttribute('data-field')) >= 0) nodes[i].classList.remove('hidden');
          else nodes[i].classList.add('hidden');
        }
        el('assist-desc').textContent = info ? info.summary + ' Local: ' + info.local + ' Model: ' + info.model_mode : '';
        el('assist-note').textContent = catalog.model_mode ? '' : 'no provider key — the local mode is the only one available';
      }

      function renderResult(data) {
        var meta = [];
        if (data.provider) meta.push(data.provider + ' · ' + (data.model || ''));
        if (data.usage) meta.push('tokens ' + (data.usage.input === null || data.usage.input === undefined ? '?' : data.usage.input) + ' in / ' + (data.usage.output === null || data.usage.output === undefined ? '?' : data.usage.output) + ' out');
        if (data.stats && data.stats.truncated) meta.push('input truncated');
        var html = '<div class="toolbar" style="margin-bottom:8px">' +
          (data.cancelled ? '<span class="pill warn">cancelled</span>' : (data.mode === 'model' ? '<span class="pill ok">model</span>' : '<span class="pill">local</span>')) +
          '<span class="dim mono-small">' + esc(meta.join(' · ')) + '</span></div>';
        if (data.summary) html += '<p style="margin:0 0 8px">' + esc(data.summary) + '</p>';
        if (data.clean) html += '<div class="pill ok">no error signal</div>';
        if (data.explanation) html += '<h4>Explanation</h4><pre>' + esc(data.explanation) + '</pre>';
        if (data.next_step) html += '<h4>Next step</h4><pre>' + esc(data.next_step) + '</pre>';
        if (data.markdown) html += '<h4>Release notes</h4><pre>' + esc(data.markdown) + '</pre>';
        if (data.sections && data.sections.length) {
          html += '<div class="chips" style="margin-top:8px">' + data.sections.map(function (section) {
            return '<span class="chip"><b>' + esc(section.title) + '</b> ' + esc(section.entries.length) + '</span>';
          }).join('') + '</div>';
        }
        if (data.findings && data.findings.length) {
          html += '<h4>Findings</h4><table><thead><tr><th>finding</th><th>where</th><th>detail</th></tr></thead><tbody>' +
            data.findings.map(function (finding) {
              var pill = finding.severity === 'high' ? 'bad' : (finding.severity === 'medium' ? 'warn' : '');
              return '<tr><td><span class="pill ' + pill + '">' + esc(finding.severity) + '</span> ' + esc(finding.rule) + '</td>' +
                '<td class="mono-small">' + esc((finding.file || '—') + (finding.line ? ':' + finding.line : '')) + '</td>' +
                '<td>' + esc(finding.detail) + '</td></tr>';
            }).join('') + '</tbody></table>';
        }
        if (data.causes && data.causes.length) {
          html += '<h4>Candidate causes</h4><ul class="plain">' + data.causes.map(function (cause) {
            return '<li><span class="pill ' + (cause.confidence === 'high' ? 'warn' : '') + '">' + esc(cause.confidence) + '</span> <b>' + esc(cause.rule) + '</b> ' + esc(cause.cause) +
              (cause.evidence && cause.evidence.length ? '<div class="mono-small dim">' + esc(cause.evidence.join(' | ')) + '</div>' : '') +
              '<div class="mono-small">next: ' + esc(cause.next) + '</div></li>';
          }).join('') + '</ul>';
        }
        if (data.signal && data.signal.error) {
          html += '<h4>Signal</h4><pre>' + esc(data.signal.error.type + ': ' + data.signal.error.message) + '</pre>' +
            (data.signal.code_frames && data.signal.code_frames.length
              ? '<div class="mono-small dim">resolved frames: ' + esc(data.signal.code_frames.map(function (frame) { return frame.file + ':' + frame.line; }).join(', ')) + '</div>'
              : '');
        }
        if (data.subject) html += '<h4>Commit message</h4><pre>' + esc(data.subject + (data.body ? '\n\n' + data.body : '')) + '</pre>';
        if (data.points && data.points.length) {
          html += '<h4>Points</h4><ul class="plain">' + data.points.map(function (point) { return '<li>' + esc(point) + '</li>'; }).join('') + '</ul>';
        }
        html += '<details style="margin-top:10px"><summary class="dim mono-small">raw JSON</summary><pre>' + esc(JSON.stringify(data, null, 2)) + '</pre></details>';
        el('assist-result').innerHTML = html;
      }

      el('assist-tool').addEventListener('change', syncFields);
      syncFields();

      el('assist-form').addEventListener('submit', function (event) {
        event.preventDefault();
        var tool = el('assist-tool').value;
        var body = {};
        var text = el('assist-text').value;
        var path = el('assist-path').value.trim();
        if (tool === 'ai_summarize' || tool === 'explain_error') {
          if (text.trim()) body.text = text;
          if (path) body.path = path;
        } else if (path) {
          body.path = path;
        }
        var cwd = el('assist-cwd').value.trim();
        if (cwd) body.cwd = cwd;
        var numeric = ASSIST_NUMBERS[tool];
        if (numeric && el(numeric)) body[numeric.replace(/^assist-/, '').replace(/-/g, '_')] = Number(el(numeric).value);
        if (tool === 'changelog_draft') {
          var from = el('assist-from').value.trim();
          var to = el('assist-to').value.trim();
          if (from) body.from = from;
          if (to) body.to = to;
        }
        if (tool === 'diff_review' || tool === 'commit_message') body.staged = el('assist-staged').checked;
        var provider = el('assist-provider').value;
        if (provider) {
          var model = el('assist-model').value.trim();
          if (!model) { toast('A provider needs a model id', true); return; }
          body.provider = provider;
          body.model = model;
        }
        el('assist-result').innerHTML = '<div class="dim">Running…</div>';
        api('/api/assist/' + encodeURIComponent(tool), { method: 'POST', body: body })
          .then(renderResult)
          .catch(function (error) {
            el('assist-result').innerHTML = '<div class="bad">' + esc(error.message) + '</div>';
          });
      });
    });
  };

  views.tokens = function (renderId) {
    if (!can('admin')) {
      el('main').innerHTML = '<h2>Tokens</h2><div class="card muted-box">This token is not an admin token, so it cannot manage tokens.</div>';
      return Promise.resolve();
    }
    return api('/api/tokens').then(function (data) {
      var html = '<h2>Tokens</h2>';
      if (state.tokenReveal) {
        html += '<section class="reveal"><div><b>Token created.</b> <span class="dim">Shown once — copy it now.</span></div>' +
          '<div class="token">' + esc(state.tokenReveal.token) + '</div>' +
          '<div class="mono-small">' + esc(state.tokenReveal.label) + ' · ' + esc(state.tokenReveal.scopes.join(', ')) + '</div>' +
          '<pre>' + esc('curl -H "Authorization: Bearer ' + state.tokenReveal.token + '" ' + location.origin + '/api/overview') + '</pre>' +
          '<div style="display:flex;gap:8px"><button type="button" class="primary" data-action="copy-token">copy token</button>' +
          '<button type="button" class="ghost" data-action="hide-token">hide</button></div></section>';
      }

      html += '<div class="split"><section class="card"><h3>New token</h3><form id="create-token-form" style="display:flex;flex-direction:column;gap:10px">' +
        '<label class="dim">label<input id="new-label" placeholder="triage-bot" required maxlength="80"></label>' +
        '<label class="dim">role<select id="new-role"><option value="agent">agent (scoped)</option><option value="admin">admin (everything)</option></select></label>' +
        '<div class="dim">scopes<div class="chips" id="scope-chips">' +
        ['traces:read', 'traces:write', 'handovers:read', 'handovers:write', 'memory:read', 'apps:read', 'apps:write'].map(function (scope) {
          return '<label class="chip" style="cursor:pointer"><input type="checkbox" value="' + scope + '" ' + (scope === 'admin' ? '' : 'checked') +
            ' style="width:auto;margin-right:5px">' + esc(scope) + '</label>';
        }).join('') +
        '</div></div>' +
        '<label class="dim">expires<select id="new-expiry"><option value="0">never</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></label>' +
        '<button class="primary" type="submit">Generate token</button></form></section>';

      html += '<section class="card"><h3>Issued · ' + esc(data.active) + ' active of ' + esc(data.count) + '</h3><table><thead><tr><th>label</th><th>role</th><th class="narrow-hide">scopes</th><th class="narrow-hide">uses</th><th>last used</th><th class="narrow-hide">expires</th><th></th></tr></thead><tbody>';
      if (!data.count) html += '<tr><td colspan="7" class="dim">No tokens yet.</td></tr>';
      data.tokens.forEach(function (token) {
        var status = token.revokedAt ? '<span class="pill bad">revoked</span>' : (token.expired ? '<span class="pill warn">expired</span>' : '<span class="pill ok">active</span>');
        html += '<tr><td>' + esc(token.label) + ' ' + status + '<div class="mono-small">' + esc(token.prefix) + '</div></td>' +
          '<td>' + esc(token.role) + '</td>' +
          '<td class="mono-small narrow-hide">' + esc(token.scopes.join(', ')) + '</td>' +
          '<td class="narrow-hide">' + esc(token.uses) + '</td>' +
          '<td class="dim mono-small">' + esc(fmtTime(token.lastUsedAt)) + '</td>' +
          '<td class="dim mono-small narrow-hide">' + esc(token.expiresAt ? fmtTime(token.expiresAt) : 'never') + '</td>' +
          '<td>' + (token.revokedAt ? '' : '<button type="button" class="danger" data-action="revoke-token" data-id="' + esc(token.id) + '">revoke</button>') + '</td></tr>';
      });
      html += '</tbody></table></section></div>';
      paint(renderId, html);

      var form = el('create-token-form');
      if (form) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var role = el('new-role').value;
          var scopes = [];
          var boxes = document.querySelectorAll('#scope-chips input');
          for (var i = 0; i < boxes.length; i += 1) if (boxes[i].checked) scopes.push(boxes[i].value);
          var days = parseInt(el('new-expiry').value, 10);
          api('/api/tokens', {
            method: 'POST',
            body: { label: el('new-label').value.trim(), role: role, scopes: role === 'admin' ? ['admin'] : scopes, expiresInDays: days > 0 ? days : null }
          }).then(function (created) {
            state.tokenReveal = created;
            toast('Token created — copy it now');
            render();
          }).catch(function (error) { toast(error.message, true); });
        });
      }
    });
  };

  views.memory = function (renderId) {
    return api('/api/memory').then(function (data) {
      var html = '<h2>Memory · ' + esc(plural(data.count, 'note')) + '</h2><div class="split"><section class="card"><h3>Notes</h3><div class="list">';
      if (!data.count) html += '<div class="muted-box">No notes yet.</div>';
      data.items.forEach(function (item) {
        html += '<button type="button" class="item' + (item.key === state.memoryKey ? ' active' : '') + '" data-action="open-memory" data-key="' + esc(item.key) + '">' +
          '<div class="t">' + esc(item.key) + '</div>' +
          '<div class="m">' + esc(fmtTime(item.updatedAt)) + ' · ' + esc(item.chars) + ' chars' +
          (item.author ? ' · by ' + esc(item.author) : '') + '</div>' +
          '<div class="m">' + (item.tags || []).map(function (tag) { return '<span class="tag">' + esc(tag) + '</span>'; }).join('') +
          ((item.authors || []).length > 1 ? '<span class="tag">' + esc(item.authors.length) + ' agents</span>' : '') + '</div>' +
          '<div class="m">' + esc(item.preview || '') + '</div></button>';
      });
      html += '</div></section><section class="card" id="memory-detail"><h3>Detail</h3><div class="dim">Select a note.</div></section></div>';
      paint(renderId, html);
      if (state.memoryKey) openMemory(state.memoryKey);
    });
  };

  function openMemory(key) {
    return api('/api/memory/' + encodeURIComponent(key)).then(function (record) {
      state.memoryKey = key;
      var box = el('memory-detail');
      if (!box) return;
      box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">' +
        '<div><div style="font-size:15px;font-weight:600">' + esc(record.key) + '</div>' +
        '<div class="mono-small">' + esc(fmtTime(record.updatedAt)) + (record.tags.length ? ' · ' + record.tags.map(function (t) { return '#' + t; }).join(' ') : '') +
        (record.authors && record.authors.length ? ' · by ' + esc(record.authors.join(', ')) : '') + '</div></div>' +
        (can('admin') ? '<button type="button" class="danger" data-action="delete-memory" data-key="' + esc(record.key) + '">delete</button>' : '') + '</div>' +
        '<pre style="margin-top:10px">' + esc(record.value) + '</pre>';
    }).catch(function (error) { toast(error.message, true); });
  }

  views.skills = function (renderId) {
    return api('/api/skills').then(function (data) {
      var html = '<h2>Skills · ' + esc(data.count) + '</h2><div class="split"><section class="card"><h3>Library</h3><div class="list">';
      if (!data.count) html += '<div class="muted-box">No skills yet. An agent creates one with <b>skill_create</b>.</div>';
      data.skills.forEach(function (skill) {
        html += '<button type="button" class="item' + (skill.slug === state.skillName ? ' active' : '') + '" data-action="open-skill" data-name="' + esc(skill.slug) + '">' +
          '<div class="t">' + esc(skill.name) + '</div>' +
          '<div class="m">' + esc(skill.description) + '</div>' +
          '<div class="m">' + esc(skill.files.length) + ' files · ' + esc(fmtTime(skill.updatedAt)) +
          (skill.author ? ' · by ' + esc(skill.author) : '') +
          (skill.source ? ' <span class="tag">imported</span>' : '') + '</div></button>';
      });
      html += '</div></section><section class="card" id="skill-detail"><h3>Detail</h3><div class="dim">Select a skill.</div></section></div>';
      paint(renderId, html);
      if (state.skillName) openSkill(state.skillName);
    });
  };

  function openSkill(name) {
    return api('/api/skills/' + encodeURIComponent(name)).then(function (skill) {
      state.skillName = name;
      var box = el('skill-detail');
      if (!box) return;
      box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:10px;align-items:start">' +
        '<div><div style="font-size:15px;font-weight:600">' + esc(skill.name) + '</div>' +
        '<div class="mono-small">' + esc(skill.description) + '</div>' +
        (skill.source ? '<div class="mono-small">source: ' + esc(skill.source) + '</div>' : '') +
        (skill.sourceUrl ? '<div class="mono-small">' + esc(skill.sourceUrl) + '</div>' : '') + '</div>' +
        (can('admin') ? '<button type="button" class="danger" data-action="delete-skill" data-name="' + esc(skill.slug) + '">delete</button>' : '') + '</div>' +
        '<pre style="margin-top:10px">' + esc(skill.instructions) + '</pre>' +
        (skill.files.length ? '<h4 style="margin:12px 0 6px">Files</h4><ul class="plain">' + skill.files.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '');
    }).catch(function (error) { toast(error.message, true); });
  }

  function sourcePanel() {
    var browse = state.sourceBrowse;
    if (!browse) {
      return '<h3>Catalog</h3><div class="dim">Choose a source and press <b>browse</b>. The skills.sh catalog is a search service, so it needs a search term.</div>';
    }
    if (browse.loading) return '<h3>Catalog · ' + esc(browse.id) + '</h3><div class="dim">Reading ' + esc(browse.id) + ' …</div>';
    if (browse.error) return '<h3>Catalog · ' + esc(browse.id) + '</h3><div class="card bad">' + esc(browse.error) + '</div>';
    var id = browse.source || browse.id;
    var html = '<h3>Catalog · ' + esc(id) + '</h3>';
    html += '<div class="mono-small">' + esc(plural(browse.count, 'skill')) +
      (browse.cached ? ' · cached ' + esc(fmtTime(browse.fetchedAt)) : ' · fetched now') + '</div>';
    if (state.sourceImport) {
      var imported = state.sourceImport;
      if (imported.error) {
        html += '<section class="card bad" style="margin:10px 0"><div><b>Could not import ' + esc(imported.name || 'that skill') + '</b></div>' +
          '<div class="mono-small">' + esc(imported.error) + '</div>' +
          (imported.conflict
            ? '<button type="button" class="primary" data-action="import-skill" data-source="' + esc(imported.source) + '" data-name="' + esc(imported.name) + '" data-path="' + esc(imported.path) + '" data-overwrite="1">replace it</button>'
            : '') + '</section>';
      } else {
        html += '<section class="reveal" style="margin:10px 0"><div><b>Imported ' + esc(imported.skill.name) + '</b> <span class="dim">' + esc(imported.status) + '</span></div>' +
          '<div class="mono-small">source: ' + esc(imported.skill.source || '—') + '</div>' +
          '<div class="mono-small">source_url: ' + esc(imported.skill.sourceUrl || '—') + '</div>' +
          '<div class="mono-small">files: ' + esc((imported.skill.files || []).join(', ') || '(none)') + '</div>' +
          '<button type="button" class="primary" data-action="show-skill" data-name="' + esc(imported.skill.slug) + '">open in Skills</button></section>';
      }
    }
    html += '<input id="source-filter" placeholder="filter these skills" autocomplete="off" style="margin:8px 0">';
    html += '<table><thead><tr><th>skill</th><th class="narrow-hide">description</th><th>files</th><th></th></tr></thead><tbody id="source-entries">';
    browse.skills.forEach(function (skill) {
      html += '<tr data-entry="' + esc((skill.name + ' ' + skill.description + ' ' + skill.path).toLowerCase()) + '">' +
        '<td><b>' + esc(skill.name) + '</b><div class="mono-small">' + esc(skill.path) + '</div></td>' +
        '<td class="narrow-hide dim">' + esc(skill.description || '—') + '</td>' +
        '<td>' + esc(skill.files) + '</td>' +
        '<td>' + (can('admin')
          ? '<button type="button" class="primary" data-action="import-skill" data-source="' + esc(id) + '" data-name="' + esc(skill.name) + '" data-path="' + esc(skill.path) + '">import</button>'
          : '<span class="dim mono-small">admin to import</span>') + '</td></tr>';
    });
    if (!browse.skills.length) html += '<tr><td colspan="4" class="dim">No skills matched.</td></tr>';
    html += '</tbody></table>';
    return html;
  }

  views.sources = function (renderId) {
    return api('/api/sources').then(function (data) {
      var html = '<h2>Sources · ' + esc(plural(data.count, 'source')) + '</h2>' +
        '<div class="card dim" style="margin-bottom:12px">Browse a source and import a skill right here. An agent does the same with <b>skill_browse</b>, <b>skill_import</b> and <b>skill_sync</b>, and finds MCP tool servers with <b>tool_search</b>. Cache: <span class="mono-small">' + esc(data.cacheDir) + '</span></div>';
      html += '<div class="split"><section class="card"><h3>Configured</h3>' +
        '<input id="source-query" placeholder="search terms (skills.sh needs one)" value="' + esc(state.sourceQuery || '') + '" autocomplete="off" style="margin:0 0 8px">' +
        '<table><thead><tr><th>source</th><th class="medium-hide">catalog</th><th></th></tr></thead><tbody>';
      if (!data.count) html += '<tr><td colspan="3" class="dim">No sources configured.</td></tr>';
      data.sources.forEach(function (source) {
        var badge = source.lastError
          ? '<span class="pill bad">error</span>'
          : (source.catalog ? '<span class="pill ok">cached</span>' : '<span class="pill">not fetched</span>');
        html += '<tr><td><b>' + esc(source.id) + '</b>' + (source.builtin ? ' <span class="tag">builtin</span>' : '') +
          ' <span class="tag">' + esc(source.kind) + '</span>' +
          '<div class="mono-small">' + esc(source.target) + '</div><div>' + badge + '</div></td>' +
          '<td class="medium-hide mono-small">' + (source.catalog ? esc(plural(source.catalog.count, 'entry')) + '<div class="dim">' + esc(fmtTime(source.catalog.fetchedAt)) + '</div>' : '<span class="dim">—</span>') + '</td>' +
          '<td>' + (source.kind === 'mcp'
            ? '<span class="dim mono-small">tool_search</span>'
            : '<button type="button" data-action="browse-source" data-id="' + esc(source.id) + '">browse</button>') + '</td></tr>';
      });
      html += '</tbody></table><div class="dim mono-small" style="margin-top:8px">A github source takes "owner/repo"; add one with source_add.</div></section>';
      html += '<section class="card" id="source-panel">' + sourcePanel() + '</section></div>';
      paint(renderId, html);

      var query = el('source-query');
      if (query) {
        query.addEventListener('input', function () { state.sourceQuery = query.value; });
      }
      var filter = el('source-filter');
      if (filter) {
        filter.addEventListener('input', function () {
          var needle = filter.value.trim().toLowerCase();
          var rows = document.querySelectorAll('#source-entries tr[data-entry]');
          for (var i = 0; i < rows.length; i += 1) {
            rows[i].style.display = !needle || rows[i].getAttribute('data-entry').indexOf(needle) >= 0 ? '' : 'none';
          }
        });
      }
    });
  };

  document.addEventListener('change', function (event) {
    var select = event.target;
    if (!select || !select.matches || !select.matches('select[data-action="set-task"]')) return;
    var taskId = select.getAttribute('data-id');
    select.disabled = true;
    api('/api/tasks/' + encodeURIComponent(taskId), { method: 'POST', body: { status: select.value } })
      .then(function (result) { toast('Task ' + result.task.status); render(); })
      .catch(function (error) { toast(error.message, true); select.disabled = false; });
  });

  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target.closest('[data-view],[data-action]') : null;
    if (!target) return;

    var view = target.getAttribute('data-view');
    if (view) {
      state.view = view;
      state.tokenReveal = null;
      stopPolling();
      render();
      return;
    }

    var action = target.getAttribute('data-action');
    if (action === 'reload') { render(); return; }
    if (action === 'hide-token') { state.tokenReveal = null; render(); return; }
    if (action === 'copy-token') {
      if (state.tokenReveal) {
        navigator.clipboard.writeText(state.tokenReveal.token).then(function () { toast('Copied'); }, function () { toast('Copy failed — select it manually', true); });
      }
      return;
    }
    if (action === 'close-app-logs') { state.appLogs = null; render(); return; }
    if (action === 'app-logs') {
      var logName = target.getAttribute('data-name');
      api('/api/apps/' + encodeURIComponent(logName) + '/logs?tail=200').then(function (result) {
        state.appLogs = { name: logName, text: result.logs || '(no output yet)' };
        render();
      }).catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'app-start' || action === 'app-stop' || action === 'app-remove') {
      var appName = target.getAttribute('data-name');
      if (action === 'app-remove') {
        if (!confirm('Remove app "' + appName + '"? The container goes; named volumes stay unless you remove them from the CLI.')) return;
        api('/api/apps/' + encodeURIComponent(appName), { method: 'DELETE' }).then(function () {
          state.appLogs = null;
          toast('App removed');
          render();
        }).catch(function (error) { toast(error.message, true); });
        return;
      }
      var step = action === 'app-start' ? 'start' : 'stop';
      api('/api/apps/' + encodeURIComponent(appName) + '/' + step, { method: 'POST' }).then(function () {
        toast(step === 'start' ? 'App started' : 'App stopped');
        render();
      }).catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'pages-deploy') {
      var pagesDirectory = el('pages-directory') ? el('pages-directory').value.trim() : '';
      if (!pagesDirectory) { toast('Name the folder to publish', true); return; }
      var pagesProject = el('pages-project') ? el('pages-project').value.trim() : '';
      var pagesBranch = el('pages-branch') ? el('pages-branch').value.trim() : '';
      target.disabled = true;
      state.pagesNotice = { kind: 'dim', text: 'Uploading ' + pagesDirectory + ' to Cloudflare…' };
      render();
      api('/api/pages/deploy', { method: 'POST', body: { directory: pagesDirectory, project: pagesProject, branch: pagesBranch } })
        .then(function (result) {
          state.pagesNotice = { kind: 'ok', text: 'Published ' + result.url + ' · ' + plural(result.files, 'file') + ' · ' + result.stage + ': ' + result.stageStatus };
          toast('Published ' + result.url);
          render();
        })
        .catch(function (error) { state.pagesNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'pages-history') {
      var historyName = target.getAttribute('data-project');
      state.pagesHistory = { project: historyName, deployments: [], loading: true };
      render();
      api('/api/pages/' + encodeURIComponent(historyName) + '/deployments')
        .then(function (data) { state.pagesHistory = { project: data.project, deployments: data.deployments || [] }; render(); })
        .catch(function (error) { state.pagesHistory = { project: historyName, deployments: [], error: error.message }; render(); });
      return;
    }
    if (action === 'pages-domains') {
      var domainsName = target.getAttribute('data-project');
      state.pagesDomains = { project: domainsName, domains: [], loading: true };
      render();
      api('/api/pages/' + encodeURIComponent(domainsName) + '/domains')
        .then(function (data) { state.pagesDomains = { project: data.project, domains: data.domains || [] }; render(); })
        .catch(function (error) { state.pagesDomains = { project: domainsName, domains: [], error: error.message }; render(); });
      return;
    }
    if (action === 'pages-domain-add') {
      var addProject = target.getAttribute('data-project');
      var domainInput = el('pages-domain') ? el('pages-domain').value.trim() : '';
      if (!domainInput) { toast('Name the hostname to attach', true); return; }
      target.disabled = true;
      api('/api/pages/' + encodeURIComponent(addProject) + '/domains', { method: 'POST', body: { domain: domainInput } })
        .then(function (result) {
          state.pagesNotice = {
            kind: 'ok',
            text: 'Attached ' + result.domain.name + ' · ' + (result.domain.status || 'pending') +
              (result.dnsSetup ? ' · add CNAME ' + result.dnsSetup.name + ' → ' + result.dnsSetup.target : ' · DNS is handled here')
          };
          toast('Domain attached');
          state.pagesDomains = { project: addProject, domains: [], loading: true };
          render();
          api('/api/pages/' + encodeURIComponent(addProject) + '/domains')
            .then(function (data) { state.pagesDomains = { project: data.project, domains: data.domains || [] }; render(); })
            .catch(function (error) { state.pagesDomains = { project: addProject, domains: [], error: error.message }; render(); });
        })
        .catch(function (error) { state.pagesNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'pages-domain-remove') {
      var detachProject = target.getAttribute('data-project');
      var detachDomain = target.getAttribute('data-domain');
      if (!confirm('Detach "' + detachDomain + '" from "' + detachProject + '"? The hostname stops serving this project; its pages.dev address keeps working.')) return;
      target.disabled = true;
      api('/api/pages/' + encodeURIComponent(detachProject) + '/domains/' + encodeURIComponent(detachDomain) + '?confirm=true', { method: 'DELETE' })
        .then(function () {
          state.pagesNotice = { kind: 'ok', text: 'Detached ' + detachDomain };
          toast('Domain detached');
          state.pagesDomains = { project: detachProject, domains: [], loading: true };
          render();
          api('/api/pages/' + encodeURIComponent(detachProject) + '/domains')
            .then(function (data) { state.pagesDomains = { project: data.project, domains: data.domains || [] }; render(); })
            .catch(function (error) { state.pagesDomains = { project: detachProject, domains: [], error: error.message }; render(); });
        })
        .catch(function (error) { state.pagesNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'pages-rollback') {
      var rollbackProject = target.getAttribute('data-project');
      var rollbackTarget = target.getAttribute('data-deployment');
      if (!confirm('Roll production of "' + rollbackProject + '" back to ' + rollbackTarget + '? Visitors get that deployment again; the newer one stays in the history.')) return;
      target.disabled = true;
      api('/api/pages/' + encodeURIComponent(rollbackProject) + '/rollback', { method: 'POST', body: { deployment_id: rollbackTarget, confirm: true } })
        .then(function (result) {
          state.pagesNotice = { kind: 'ok', text: 'Rolled back to ' + result.rolledBackTo + ' · ' + result.stage + ': ' + result.stageStatus };
          toast('Rolled back to ' + result.rolledBackTo);
          state.pagesHistory = { project: rollbackProject, deployments: [], loading: true };
          render();
          api('/api/pages/' + encodeURIComponent(rollbackProject) + '/deployments')
            .then(function (data) { state.pagesHistory = { project: data.project, deployments: data.deployments || [] }; render(); })
            .catch(function (error) { state.pagesHistory = { project: rollbackProject, deployments: [], error: error.message }; render(); });
        })
        .catch(function (error) { state.pagesNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'pages-remove') {
      var pagesProjectName = target.getAttribute('data-project');
      if (!confirm('Delete Pages project "' + pagesProjectName + '"? Its pages.dev address stops answering. The files in the workspace stay.')) return;
      target.disabled = true;
      api('/api/pages/' + encodeURIComponent(pagesProjectName), { method: 'DELETE' })
        .then(function () { state.pagesNotice = { kind: 'ok', text: 'Deleted ' + pagesProjectName }; toast('Project deleted'); render(); })
        .catch(function (error) { state.pagesNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'dns-zone') {
      state.dnsZone = el('dns-zone') ? el('dns-zone').value : '';
      render();
      return;
    }
    if (action === 'dns-record-edit') {
      var editId = target.getAttribute('data-record');
      var found = (state.dnsRecords || []).filter(function (record) { return record.id === editId; })[0] || null;
      state.dnsEdit = found;
      state.dnsNotice = null;
      render();
      return;
    }
    if (action === 'dns-record-cancel') {
      state.dnsEdit = null;
      render();
      return;
    }
    if (action === 'dns-record-save') {
      var saveZone = target.getAttribute('data-zone');
      var saveId = target.getAttribute('data-record');
      if (!state.dnsEdit) return;
      var saveType = el('dns-edit-type') ? el('dns-edit-type').value : state.dnsEdit.type;
      var saveName = el('dns-edit-name') ? el('dns-edit-name').value.trim() : '';
      var saveContent = el('dns-edit-content') ? el('dns-edit-content').value.trim() : '';
      var saveTtl = el('dns-edit-ttl') ? el('dns-edit-ttl').value.trim() : '';
      var savePriority = el('dns-edit-priority') ? el('dns-edit-priority').value.trim() : '';
      var saveProxied = el('dns-edit-proxied') ? el('dns-edit-proxied').checked : false;
      if (!saveName || !saveContent) { toast('A record needs a name and a value', true); return; }
      if (!confirm('Save ' + saveName + ' as ' + saveType + ' → ' + saveContent + '? Visitors resolve the new value once Cloudflare applies it.')) return;
      var saveBody = { confirm: true, type: saveType, name: saveName, content: saveContent };
      if (saveTtl) saveBody.ttl = Number(saveTtl);
      if (savePriority) saveBody.priority = Number(savePriority);
      if (saveProxied) saveBody.proxied = true;
      else if (state.dnsEdit.proxied) saveBody.proxied = false;
      target.disabled = true;
      api('/api/dns/zones/' + encodeURIComponent(saveZone) + '/records/' + encodeURIComponent(saveId), { method: 'PATCH', body: saveBody })
        .then(function (result) {
          state.dnsNotice = {
            kind: 'ok',
            text: 'Updated ' + result.record.type + ' ' + result.record.name + ' → ' + result.record.content +
              (result.changed && result.changed.length ? ' · changed ' + result.changed.join(', ') : '')
          };
          state.dnsEdit = null;
          toast('Record updated');
          render();
        })
        .catch(function (error) { state.dnsNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'dns-record-add') {
      var dnsZoneName = target.getAttribute('data-zone');
      var dnsType = el('dns-type') ? el('dns-type').value : 'CNAME';
      var dnsName = el('dns-name') ? el('dns-name').value.trim() : '';
      var dnsContent = el('dns-content') ? el('dns-content').value.trim() : '';
      var dnsTtl = el('dns-ttl') ? el('dns-ttl').value.trim() : '';
      var dnsProxied = el('dns-proxied') ? el('dns-proxied').checked : false;
      if (!dnsName || !dnsContent) { toast('Give the record a name and a value', true); return; }
      var dnsBody = { type: dnsType, name: dnsName, content: dnsContent };
      if (dnsTtl) dnsBody.ttl = Number(dnsTtl);
      if (dnsProxied) dnsBody.proxied = true;
      target.disabled = true;
      api('/api/dns/zones/' + encodeURIComponent(dnsZoneName) + '/records', { method: 'POST', body: dnsBody })
        .then(function (result) {
          state.dnsNotice = { kind: 'ok', text: 'Added ' + result.record.type + ' ' + result.record.name + ' → ' + result.record.content };
          toast('Record added');
          render();
        })
        .catch(function (error) { state.dnsNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'dns-record-remove') {
      var removeZone = target.getAttribute('data-zone');
      var removeRecord = target.getAttribute('data-record');
      var removeName = target.getAttribute('data-name');
      if (!confirm('Delete the DNS record ' + removeName + '? Whatever it points at stops resolving.')) return;
      target.disabled = true;
      api('/api/dns/zones/' + encodeURIComponent(removeZone) + '/records/' + encodeURIComponent(removeRecord) + '?confirm=true', { method: 'DELETE' })
        .then(function (result) {
          state.dnsNotice = { kind: 'ok', text: 'Deleted ' + removeName + (result.alreadyGone ? ' (already gone)' : '') };
          toast('Record deleted');
          render();
        })
        .catch(function (error) { state.dnsNotice = { kind: 'error', text: error.message }; render(); });
      return;
    }
    if (action === 'browse-source') {
      var browseId = target.getAttribute('data-id');
      state.sourceBrowse = { id: browseId, loading: true };
      state.sourceImport = null;
      render();
      api('/api/sources/' + encodeURIComponent(browseId) + '/browse', { method: 'POST', body: { query: state.sourceQuery || '' } })
        .then(function (result) { state.sourceBrowse = result; render(); })
        .catch(function (error) { state.sourceBrowse = { id: browseId, error: error.message }; render(); });
      return;
    }
    if (action === 'import-skill') {
      var importSource = target.getAttribute('data-source');
      var importName = target.getAttribute('data-name');
      var importPath = target.getAttribute('data-path');
      var importOverwrite = target.getAttribute('data-overwrite') === '1';
      target.disabled = true;
      api('/api/sources/' + encodeURIComponent(importSource) + '/import', {
        method: 'POST',
        body: { name: importName, path: importPath, overwrite: importOverwrite }
      })
        .then(function (result) { state.sourceImport = result; toast('Imported ' + result.skill.name); render(); })
        .catch(function (error) {
          // Kept on the page, not only in the toast: the reason stays readable
          // and a conflict offers the one action that resolves it. The API
          // names its flag in the message; here the button is that flag.
          var conflict = /already exists/.test(error.message);
          state.sourceImport = {
            name: importName,
            path: importPath,
            source: importSource,
            conflict: conflict,
            error: conflict ? error.message.replace(/\s*Pass overwrite to replace it\.?$/, '') : error.message
          };
          toast(error.message, true);
          render();
        });
      return;
    }
    if (action === 'show-skill') {
      state.skillName = target.getAttribute('data-name');
      state.view = 'skills';
      state.tokenReveal = null;
      render();
      return;
    }
    if (action === 'claim-task') {
      var claimTaskId = target.getAttribute('data-id');
      target.disabled = true;
      api('/api/tasks/' + encodeURIComponent(claimTaskId) + '/claim', { method: 'POST', body: { ttl_minutes: 30 } })
        .then(function (result) {
          toast('Lease ' + result.status + ' with ' + fmtLeft(result.lease.secondsLeft) + ' left');
          render();
        })
        .catch(function (error) { toast(error.message, true); target.disabled = false; });
      return;
    }
    if (action === 'release-task') {
      var releaseTaskId = target.getAttribute('data-id');
      target.disabled = true;
      api('/api/tasks/' + encodeURIComponent(releaseTaskId) + '/release', { method: 'POST', body: {} })
        .then(function (result) { toast(result.released ? 'Lease released' : 'Nobody held that task'); render(); })
        .catch(function (error) { toast(error.message, true); target.disabled = false; });
      return;
    }
    if (action === 'set-task') return;
    if (action === 'delete-task') {
      var deleteTaskId = target.getAttribute('data-id');
      if (!confirm('Remove this task from the plan?')) return;
      api('/api/tasks/' + encodeURIComponent(deleteTaskId), { method: 'DELETE' })
        .then(function () { toast('Task removed'); render(); })
        .catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'delete-secret') {
      var secretName = target.getAttribute('data-name');
      if (!confirm('Delete secret "' + secretName + '"? The value is gone and http_request can no longer use it.')) return;
      api('/api/secrets/' + encodeURIComponent(secretName), { method: 'DELETE' })
        .then(function () { toast('Secret deleted'); render(); })
        .catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'open-handover') { openHandover(target.getAttribute('data-id')); return; }
    if (action === 'open-memory') { openMemory(target.getAttribute('data-key')); return; }
    if (action === 'open-skill') { openSkill(target.getAttribute('data-name')); return; }

    if (action === 'revoke-token') {
      var id = target.getAttribute('data-id');
      if (!confirm('Revoke token ' + id + '? Requests using it start failing immediately.')) return;
      api('/api/tokens/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () { toast('Token revoked'); render(); }).catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'delete-handover') {
      var handoverId = target.getAttribute('data-id');
      if (!confirm('Delete handover ' + handoverId + '?')) return;
      api('/api/handovers/' + encodeURIComponent(handoverId), { method: 'DELETE' }).then(function () {
        state.handoverId = '';
        toast('Handover deleted');
        render();
      }).catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'delete-memory') {
      var key = target.getAttribute('data-key');
      if (!confirm('Delete memory "' + key + '"?')) return;
      api('/api/memory/' + encodeURIComponent(key), { method: 'DELETE' }).then(function () {
        state.memoryKey = '';
        toast('Note deleted');
        render();
      }).catch(function (error) { toast(error.message, true); });
      return;
    }
    if (action === 'delete-skill') {
      var name = target.getAttribute('data-name');
      if (!confirm('Delete skill "' + name + '"? The whole folder goes.')) return;
      api('/api/skills/' + encodeURIComponent(name), { method: 'DELETE' }).then(function () {
        state.skillName = '';
        toast('Skill deleted');
        render();
      }).catch(function (error) { toast(error.message, true); });
    }
  });

  el('gate-form').addEventListener('submit', function (event) {
    event.preventDefault();
    el('gate-error').textContent = '';
    startSession(el('token-input').value.trim()).catch(function () {});
  });

  el('signout').addEventListener('click', function () {
    sessionStorage.removeItem('agent-env-token');
    state.token = '';
    showGate('');
  });

  var fromHash = /(?:^|[#&])token=([^&]+)/.exec(location.hash || '');
  if (fromHash) {
    history.replaceState(null, '', location.pathname);
    startSession(decodeURIComponent(fromHash[1])).catch(function () {});
  } else if (state.token) {
    startSession(state.token).catch(function () {});
  } else {
    showGate('');
  }
})();
</script>
</body>
</html>`
