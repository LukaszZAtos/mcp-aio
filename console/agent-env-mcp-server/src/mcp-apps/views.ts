/**
 * Self-contained HTML for the MCP Apps views.
 *
 * Every view is one HTML5 document: no CDN, no external font, image or script.
 * The host renders it in a sandboxed iframe; the view speaks JSON-RPC over
 * `postMessage` with `ui/initialize` / `ui/notifications/initialized` and
 * renders the `ui/notifications/tool-result` payload. The palette is the
 * MCP-AIO console palette (phosphor orange on the dark glass surface), and
 * `prefers-reduced-motion` removes every transition and keyframe.
 */
import { MCP_APPS_PROTOCOL_VERSION } from './spec.js'

const VIEW_VERSION = '0.1.75'

const BASE_CSS = `
:root {
  color-scheme: dark;
  --bg: #0d0703;
  --bg-2: #170b04;
  --border: #33200c;
  --border-strong: #4a2d10;
  --text: #ffb03a;
  --muted: #c98c2d;
  --accent: #ff9f2e;
  --accent-2: #ffb45c;
  --success: #5cff86;
  --warn: #ffc23d;
  --error: #ff8a5c;
  --code: #ffd28a;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: var(--mono); font-size: 13px; line-height: 1.45; }
body { padding: 14px; }
.view { max-width: 960px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 14px; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
h1 { margin: 0; font-size: 15px; letter-spacing: 0.04em; color: var(--accent); text-transform: uppercase; }
.sub { color: var(--muted); font-size: 11px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
.card { background: var(--bg-2); border: 1px solid var(--border); border-radius: 6px; padding: 9px 11px; min-width: 0; }
.card .label { color: var(--muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; }
.card .value { color: var(--accent-2); font-size: 20px; font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
.card .hint { color: var(--muted); font-size: 10px; margin-top: 2px; overflow-wrap: anywhere; }
.panel { background: var(--bg-2); border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; min-width: 0; }
.panel h2 { margin: 0 0 6px; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
.row { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.k { color: var(--muted); }
.v { color: var(--text); overflow-wrap: anywhere; }
.muted { color: var(--muted); }
.empty { color: var(--muted); margin: 4px 0; }
.notice { color: var(--warn); margin: 4px 0; overflow-wrap: anywhere; }
.pill { display: inline-block; border: 1px solid var(--border-strong); border-radius: 999px; padding: 1px 8px; font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; }
.pill.ok, .pill.approved { color: var(--success); border-color: color-mix(in srgb, var(--success) 45%, transparent); }
.pill.warn, .pill.degrade, .pill.pending, .pill.warning { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 45%, transparent); }
.pill.stop, .pill.fail, .pill.rejected { color: var(--error); border-color: color-mix(in srgb, var(--error) 45%, transparent); }
.pill.expired, .pill.consumed { color: var(--muted); border-color: var(--border-strong); }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid var(--border); vertical-align: top; overflow-wrap: anywhere; }
th { color: var(--muted); font-weight: 500; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
td.num, th.num { text-align: right; white-space: nowrap; }
.scroll { overflow-x: auto; max-width: 100%; }
.hunk { border: 1px solid var(--border); border-radius: 4px; overflow: hidden; margin-top: 8px; }
.hunk-head { background: #1f1006; color: var(--muted); padding: 4px 8px; font-size: 11px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
.line { display: flex; gap: 8px; padding: 1px 8px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.line .sign { flex: 0 0 auto; width: 1ch; color: var(--muted); user-select: none; }
.line.add { background: color-mix(in srgb, var(--success) 10%, transparent); color: var(--success); }
.line.del { background: color-mix(in srgb, var(--error) 12%, transparent); color: var(--error); }
.line.ctx { color: var(--text); }
.profiles { display: flex; flex-wrap: wrap; gap: 5px; }
.profile { border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px; font-size: 11px; color: var(--text); }
.profile b { color: var(--accent-2); font-weight: 600; }
.actions { display: flex; flex-wrap: wrap; gap: 5px; }
.btn { font-family: var(--mono); font-size: 11px; min-height: 28px; padding: 3px 9px; border-radius: 5px; border: 1px solid var(--border-strong); background: #1f1006; color: var(--text); cursor: pointer; }
.btn:hover { border-color: var(--accent); }
.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn.approve { color: var(--success); border-color: color-mix(in srgb, var(--success) 45%, transparent); }
.btn.reject { color: var(--error); border-color: color-mix(in srgb, var(--error) 45%, transparent); }
footer { color: var(--muted); font-size: 10px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; }
.waiting { color: var(--muted); }
[data-standalone="true"] .waiting::after { content: " (preview only: open this tool in an MCP Apps host to see live data)"; }
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); margin-right: 6px; animation: pulse 1.6s ease-in-out infinite; vertical-align: middle; }
@keyframes pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@media (max-width: 520px) {
  body { padding: 10px; }
  .card .value { font-size: 17px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
  .dot { opacity: 0.8; }
}
`

const COMMON_JS = `
(function () {
  'use strict';
  var pending = Object.create(null);
  var nextId = 1;
  var hostOrigin = null;
  function postToHost(payload) {
    var target = hostOrigin && hostOrigin !== 'null' ? hostOrigin : '*';
    window.parent.postMessage(payload, target);
  }
  function acceptsHostMessage(event) {
    if (!event || window.parent === window) return false;
    if (event.source !== window.parent) return false;
    if (typeof event.origin !== 'string' || event.origin.length === 0) return false;
    if (hostOrigin === null) hostOrigin = event.origin;
    else if (event.origin !== hostOrigin) return false;
    var msg = event.data;
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
    if (msg.jsonrpc !== '2.0') return false;
    return true;
  }
  function send(method, params, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      var timer = null;
      function cleanup() {
        if (timer) { clearTimeout(timer); timer = null; }
        delete pending[id];
      }
      pending[id] = {
        resolve: function (value) { cleanup(); resolve(value); },
        reject: function (error) { cleanup(); reject(error); }
      };
      if (timeoutMs && timeoutMs > 0) {
        timer = setTimeout(function () {
          if (pending[id]) {
            delete pending[id];
            reject(new Error('Request timed out: ' + method));
          }
        }, timeoutMs);
      }
      try {
        postToHost({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }
  function notify(method, params) {
    try {
      postToHost({ jsonrpc: '2.0', method: method, params: params || {} });
    } catch (error) {}
  }
  function callTool(name, args) {
    return send('tools/call', { name: name, arguments: args || {} }, 10000);
  }
  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
    });
  }
  function fmtUsd(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '-';
    var digits = value !== 0 && Math.abs(value) < 0.01 ? 5 : 2;
    return '$' + value.toFixed(digits);
  }
  function fmtNum(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '-';
    try { return Math.round(value).toLocaleString('en-US'); } catch (error) { return String(Math.round(value)); }
  }
  function fmtPct(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '-';
    return value.toFixed(1) + '%';
  }
  function fmtTime(value) {
    if (!value) return '-';
    return String(value).replace('T', ' ').replace(/\\.\\d+Z$/, 'Z');
  }
  function fmtMs(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '-';
    return value < 1000 ? Math.round(value) + ' ms' : (value / 1000).toFixed(1) + ' s';
  }
  function extractPayload(params) {
    if (!params || typeof params !== 'object') return {};
    if (params.structuredContent && typeof params.structuredContent === 'object') return params.structuredContent;
    if (Array.isArray(params.content)) {
      for (var i = 0; i < params.content.length; i++) {
        var item = params.content[i];
        if (item && item.type === 'text' && typeof item.text === 'string') {
          try { return JSON.parse(item.text); } catch (error) {}
        }
      }
    }
    return {};
  }
  function errorFromResult(result) {
    if (result && Array.isArray(result.content)) {
      for (var i = 0; i < result.content.length; i++) {
        var item = result.content[i];
        if (item && item.type === 'text' && typeof item.text === 'string') {
          try {
            var body = JSON.parse(item.text);
            if (body && (body.message || body.error)) return String(body.message || body.error);
          } catch (error) {}
          return String(item.text).slice(0, 400);
        }
      }
    }
    return 'Request failed.';
  }
  function applyTheme(params) {
    var theme = params && params.hostContext && params.hostContext.theme;
    if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  }
  // R427 / T155: opt-in view state (ext-apps v2.2.0). State is small, JSON-safe
  // and versioned; the host stores it with ui/set-view-state and returns it in
  // hostContext.viewState on reopen. Every restored field is untrusted input.
  var VIEW_STATE_VERSION = 1;
  var VIEW_STATE_MAX_BYTES = 2048;
  var VIEW_STATE_MAX_SCROLL = 10000000;
  var viewStateCap = null;
  var saveTimer = null;
  var lastSavedViewState = null;
  var pendingScrollY = null;
  function utf8Bytes(text) {
    var bytes = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        var next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i += 1; }
        else bytes += 3;
      } else bytes += 3;
    }
    return bytes;
  }
  function sanitizeViewState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.version !== VIEW_STATE_VERSION) return null;
    var scrollY = raw.scrollY;
    if (typeof scrollY !== 'number' || !isFinite(scrollY) || scrollY < 0) return null;
    if (scrollY > VIEW_STATE_MAX_SCROLL) scrollY = VIEW_STATE_MAX_SCROLL;
    return { version: VIEW_STATE_VERSION, scrollY: Math.floor(scrollY) };
  }
  function viewStateByteLimit() {
    if (!viewStateCap) return 0;
    return viewStateCap.maxBytes < VIEW_STATE_MAX_BYTES ? viewStateCap.maxBytes : VIEW_STATE_MAX_BYTES;
  }
  function acceptViewStateCapabilities(hostCapabilities) {
    viewStateCap = null;
    if (!hostCapabilities || typeof hostCapabilities !== 'object' || Array.isArray(hostCapabilities)) return;
    var cap = hostCapabilities.viewState;
    if (!cap || typeof cap !== 'object' || Array.isArray(cap)) return;
    if (typeof cap.maxBytes !== 'number' || !isFinite(cap.maxBytes) || cap.maxBytes < 0) return;
    viewStateCap = { maxBytes: Math.floor(cap.maxBytes), readOnly: cap.readOnly === true };
  }
  function currentScrollY() {
    try {
      var y = null;
      if (typeof window.scrollY === 'number' && isFinite(window.scrollY)) y = window.scrollY;
      else if (typeof window.pageYOffset === 'number' && isFinite(window.pageYOffset)) y = window.pageYOffset;
      else if (document.documentElement && typeof document.documentElement.scrollTop === 'number' && isFinite(document.documentElement.scrollTop)) y = document.documentElement.scrollTop;
      else if (document.body && typeof document.body.scrollTop === 'number' && isFinite(document.body.scrollTop)) y = document.body.scrollTop;
      if (y !== null) return y > 0 ? y : 0;
    } catch (error) {}
    return 0;
  }
  function applyScroll(y) {
    try {
      if (typeof window.scrollTo === 'function') window.scrollTo(0, y);
      else if (document.documentElement) document.documentElement.scrollTop = y;
      else if (document.body) document.body.scrollTop = y;
    } catch (error) {}
  }
  function restoreViewState(raw) {
    var cleaned = sanitizeViewState(raw);
    if (!cleaned) return null;
    pendingScrollY = cleaned.scrollY;
    lastSavedViewState = JSON.stringify(cleaned);
    applyScroll(cleaned.scrollY);
    return cleaned;
  }
  function saveViewState(nextState) {
    if (!viewStateCap || viewStateCap.readOnly === true) return Promise.resolve(false);
    var candidate = nextState === undefined ? { version: VIEW_STATE_VERSION, scrollY: currentScrollY() } : nextState;
    var cleaned = sanitizeViewState(candidate);
    if (!cleaned) return Promise.resolve(false);
    var json = JSON.stringify(cleaned);
    if (utf8Bytes(json) > viewStateByteLimit()) return Promise.resolve(false);
    if (json === lastSavedViewState) return Promise.resolve(true);
    lastSavedViewState = json;
    return send('ui/set-view-state', { state: cleaned }, 5000).then(function () {
      return true;
    }).catch(function () {
      lastSavedViewState = null;
      return false;
    });
  }
  function scheduleViewStateSave() {
    if (!viewStateCap || viewStateCap.readOnly === true) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      saveViewState();
    }, 180);
  }
  window.__mcpApps = {
    send: send,
    notify: notify,
    callTool: callTool,
    esc: esc,
    fmtUsd: fmtUsd,
    fmtNum: fmtNum,
    fmtPct: fmtPct,
    fmtTime: fmtTime,
    fmtMs: fmtMs,
    extractPayload: extractPayload,
    errorFromResult: errorFromResult,
    sanitizeViewState: sanitizeViewState,
    restoreViewState: restoreViewState,
    saveViewState: saveViewState
  };
  window.addEventListener('message', function (event) {
    if (!acceptsHostMessage(event)) return;
    var msg = event.data;
    if (typeof msg.method === 'string') {
      if (msg.method === 'ui/notifications/tool-result') {
        if (!msg.params || typeof msg.params !== 'object' || Array.isArray(msg.params)) return;
        try {
          window.__mcpAppsRender(extractPayload(msg.params));
          if (pendingScrollY !== null) {
            var restoreY = pendingScrollY;
            pendingScrollY = null;
            applyScroll(restoreY);
          }
        } catch (error) {
          var fallback = document.getElementById('render-error');
          if (fallback) { fallback.hidden = false; fallback.textContent = 'Could not render the result: ' + String(error && error.message ? error.message : error); }
        }
      } else if (msg.method === 'ui/notifications/host-context-changed') {
        applyTheme(msg.params && typeof msg.params === 'object' ? msg.params : {});
      }
      return;
    }
    if (typeof msg.id !== 'number' && typeof msg.id !== 'string') return;
    if (!pending[msg.id]) return;
    var entry = pending[msg.id];
    if (msg.error) entry.reject(new Error(msg.error && typeof msg.error === 'object' && typeof msg.error.message === 'string' ? msg.error.message : 'request failed'));
    else if (Object.prototype.hasOwnProperty.call(msg, 'result')) entry.resolve(msg.result);
  });
  window.addEventListener('scroll', scheduleViewStateSave, { passive: true });
  window.addEventListener('DOMContentLoaded', function () {
    if (window.parent === window) document.documentElement.setAttribute('data-standalone', 'true');
    send('ui/initialize', {
      protocolVersion: '${MCP_APPS_PROTOCOL_VERSION}',
      appInfo: { name: 'mcp-aio-view', version: '${VIEW_VERSION}' },
      appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }
    }, 1500).then(function (result) {
      if (result && result.hostCapabilities) acceptViewStateCapabilities(result.hostCapabilities);
      if (result && result.hostContext) {
        applyTheme({ hostContext: result.hostContext });
        if (Object.prototype.hasOwnProperty.call(result.hostContext, 'viewState')) restoreViewState(result.hostContext.viewState);
      }
      notify('ui/notifications/initialized', {});
    }).catch(function () {
      document.documentElement.setAttribute('data-standalone', 'true');
    });
  });
})();
`

const TOKEN_BUDGET_RENDER_JS = `
function tokenBudgetRows(data) {
  var tb = data && data.tokenBudgets ? data.tokenBudgets : null;
  if (!tb || !Array.isArray(tb.items)) return [];
  return tb.items.filter(function (row) { return row && row.configured && row.snapshot; });
}
function tokenBudgetSummary(data) {
  var tb = data && data.tokenBudgets ? data.tokenBudgets : null;
  if (!tb || tb.restricted) {
    return { restricted: Boolean(tb && tb.restricted), configured: 0, spentUsd: 0, projectedUsd: 0, alerts: 0, tokens: 0 };
  }
  var rows = tokenBudgetRows(data);
  var summary = { restricted: false, configured: rows.length, spentUsd: 0, projectedUsd: 0, alerts: 0, tokens: 0 };
  rows.forEach(function (row) {
    var snap = row.snapshot || {};
    var fc = row.forecast || {};
    summary.spentUsd += typeof snap.usedUsd === 'number' ? snap.usedUsd : 0;
    summary.projectedUsd += typeof fc.projectedUsd === 'number' ? fc.projectedUsd : 0;
    summary.tokens += typeof snap.usedTokens === 'number' ? snap.usedTokens : 0;
    if (fc.willExceed || snap.state === 'stop' || snap.state === 'warning' || fc.state === 'warning' || fc.state === 'stop') summary.alerts += 1;
  });
  return summary;
}
function tokenBudgetSectionHtml(api, data) {
  var tb = data && data.tokenBudgets ? data.tokenBudgets : null;
  if (!tb) return '<span class="empty">Waiting for the tool result…</span>';
  if (tb.restricted) {
    return '<p class="notice" role="status">Admin access is required to view per-token cost and budgets. Use a token with the admin scope.</p>';
  }
  var allItems = Array.isArray(tb.items) ? tb.items : [];
  var rows = tokenBudgetRows(data);
  var unconfigured = Math.max(0, allItems.length - rows.length);
  if (rows.length === 0) {
    return '<p class="empty">No per-token period budgets configured.</p>' +
      (unconfigured > 0 ? '<p class="muted">' + api.esc(unconfigured) + ' token(s) without a budget.</p>' : '');
  }
  var html = '<div class="scroll" tabindex="0" role="region" aria-label="Per-token period budgets"><table><thead><tr><th>Token</th><th>Period</th><th>State</th><th class="num">Used tokens</th><th class="num">Limit tokens</th><th class="num">Spent</th><th class="num">Limit USD</th><th class="num">Warn at</th><th>Forecast</th><th>Resets</th></tr></thead><tbody>';
  rows.forEach(function (row) {
    var snap = row.snapshot || {};
    var fc = row.forecast || null;
    var state = snap.state === 'ok' ? 'ok' : snap.state === 'warning' ? 'warn' : 'stop';
    var name = row.label ? row.label : row.tokenId;
    var tokensPct = snap.usedTokensPct === null || snap.usedTokensPct === undefined ? 'no limit' : api.fmtPct(snap.usedTokensPct);
    var tokenLimit = snap.limitTokens === null || snap.limitTokens === undefined ? '—' : api.fmtNum(snap.limitTokens);
    var tokensLeft = snap.remainingTokens === null || snap.remainingTokens === undefined ? '' : api.fmtNum(snap.remainingTokens) + ' left';
    var usdLimit = snap.limitUsd === null || snap.limitUsd === undefined ? '—' : api.fmtUsd(snap.limitUsd);
    var usdLeft = snap.remainingUsd === null || snap.remainingUsd === undefined ? '' : api.fmtUsd(snap.remainingUsd) + ' left';
    var forecast = fc
      ? '<span class="pill ' + (fc.willExceed ? 'stop' : fc.state === 'warning' ? 'warn' : 'ok') + '">' + (fc.willExceed ? 'over' : api.esc(fc.state || 'ok')) + '</span>' +
        '<div class="muted">' + api.fmtNum(fc.projectedTokens) + ' tok · ' + api.fmtUsd(fc.projectedUsd) + ' · ' + api.fmtPct(fc.projectedPct) + '</div>'
      : '<span class="muted">no forecast</span>';
    html += '<tr>' +
      '<td><b>' + api.esc(name) + '</b><div class="muted">' + api.esc(row.role || '') + (row.active === false ? ' · inactive' : '') + '<br>' + api.esc(row.tokenId) + '</div></td>' +
      '<td>' + api.esc(snap.period || (row.budget && row.budget.period) || '-') + '<div class="muted">' + api.esc(snap.mode || (row.budget && row.budget.mode) || '-') + '</div></td>' +
      '<td><span class="pill ' + state + '">' + api.esc(snap.state || 'ok') + '</span></td>' +
      '<td class="num">' + api.fmtNum(snap.usedTokens) + '<div class="muted">' + api.esc(tokensPct) + '</div></td>' +
      '<td class="num">' + tokenLimit + '<div class="muted">' + api.esc(tokensLeft) + '</div></td>' +
      '<td class="num">' + api.fmtUsd(snap.usedUsd) + '<div class="muted">' + (typeof snap.calls === 'number' ? api.fmtNum(snap.calls) + ' calls' : '') + '</div></td>' +
      '<td class="num">' + usdLimit + '<div class="muted">' + api.esc(usdLeft) + '</div></td>' +
      '<td class="num">' + (typeof snap.warningPct === 'number' ? api.esc(snap.warningPct) + '%' : '-') + '</td>' +
      '<td>' + forecast + '</td>' +
      '<td>' + api.fmtTime(snap.resetsAt || snap.windowEnd) + '</td>' +
      '</tr>';
  });
  html += '</tbody></table></div>';
  if (unconfigured > 0) html += '<p class="muted">' + api.esc(unconfigured) + ' token(s) without a budget are not listed.</p>';
  return html;
}
`

const APPROVALS_RENDER_JS = `
function approvalPendingCount(data) {
  var a = data && data.approvals ? data.approvals : null;
  if (!a) return null;
  if (Array.isArray(a.items)) return a.items.length;
  if (a.statusCounts && typeof a.statusCounts.pending === 'number') return a.statusCounts.pending;
  return 0;
}
function approvalsSummary(data) {
  var a = data && data.approvals ? data.approvals : null;
  if (!a) return null;
  var counts = a.statusCounts || {};
  return {
    enabled: a.enabled !== false,
    restricted: a.restricted === true,
    pending: Array.isArray(a.items) ? a.items.length : (typeof counts.pending === 'number' ? counts.pending : 0),
    approved: typeof counts.approved === 'number' ? counts.approved : 0,
    rejected: typeof counts.rejected === 'number' ? counts.rejected : 0,
    expired: typeof counts.expired === 'number' ? counts.expired : 0,
    consumed: typeof counts.consumed === 'number' ? counts.consumed : 0
  };
}
function setApprovalMessage(text) {
  var el = document.getElementById('approval-message');
  if (!el) return;
  el.hidden = !text;
  el.textContent = text || '';
}
function approvalApprovedLabel(decision) {
  return decision === 'approved' ? 'Approval granted.' : 'Approval rejected.';
}
function approvalsSectionHtml(api, data) {
  var a = data && data.approvals ? data.approvals : null;
  if (!a) return '<span class="empty">Waiting for the tool result…</span>';
  if (a.restricted) {
    return '<p class="notice" role="status">Admin access is required to view and decide out-of-band approvals. Use a token with the admin scope.</p>';
  }
  if (a.enabled === false) {
    return '<p class="notice" role="status">Out-of-band approvals are disabled in the server configuration.</p>';
  }
  var items = Array.isArray(a.items) ? a.items : [];
  if (items.length === 0) return '<p class="empty">No pending out-of-band approvals.</p>';
  var preview = window.__mcpAppsPreview === true || document.documentElement.getAttribute('data-standalone') === 'true';
  var html = '<div class="scroll" tabindex="0" role="region" aria-label="Pending out-of-band approvals"><table><thead><tr><th>Action</th><th>Tool</th><th>Token</th><th>Created</th><th>Expires</th><th>Actions</th></tr></thead><tbody>';
  items.forEach(function (item) {
    var action = item.action || item.tool || '-';
    var buttons = preview
      ? '<span class="muted">Open in an MCP Apps host to decide.</span>'
      : '<div class="actions">' +
        '<button type="button" class="btn approve" data-approval-id="' + api.esc(item.id) + '" data-decision="approved" aria-label="Approve consent for ' + api.esc(action) + '">Approve</button>' +
        '<button type="button" class="btn reject" data-approval-id="' + api.esc(item.id) + '" data-decision="rejected" aria-label="Reject consent for ' + api.esc(action) + '">Reject</button>' +
        '</div>';
    html += '<tr>' +
      '<td>' + api.esc(action) + '<div class="muted">' + api.esc(item.id) + '</div></td>' +
      '<td>' + api.esc(item.tool || '-') + '</td>' +
      '<td>' + api.esc(item.tokenId || '—') + '</td>' +
      '<td>' + api.fmtTime(item.createdAt) + '</td>' +
      '<td>' + api.fmtTime(item.expiresAt) + '</td>' +
      '<td>' + buttons + '</td>' +
      '</tr>';
  });
  html += '</tbody></table></div>';
  return html;
}
function bindApprovalButtons(root) {
  var buttons = root ? root.querySelectorAll('button[data-approval-id]') : [];
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener('click', function (event) {
      event.preventDefault();
      var button = event.currentTarget;
      var id = button.getAttribute('data-approval-id');
      var decision = button.getAttribute('data-decision');
      if (!id || !decision) return;
      var api = window.__mcpApps;
      if (window.__mcpAppsPreview === true || document.documentElement.getAttribute('data-standalone') === 'true') {
        setApprovalMessage('Approval actions run in an MCP Apps host or in the console agent panel.');
        return;
      }
      var all = root.querySelectorAll('button[data-approval-id]');
      for (var j = 0; j < all.length; j++) all[j].disabled = true;
      setApprovalMessage('Saving approval decision…');
      api.callTool('mcp_apps_status', { approvalId: id, decision: decision }).then(function (result) {
        if (result && result.isError) throw new Error(api.errorFromResult(result));
        var payload = api.extractPayload(result || {});
        if (!payload || !payload.approvals) throw new Error('No updated approvals returned.');
        window.__mcpAppsRender(payload);
        setApprovalMessage(decision === 'approved' ? 'Approval granted.' : 'Approval rejected.');
      }).catch(function (error) {
        for (var k = 0; k < all.length; k++) all[k].disabled = false;
        setApprovalMessage('Could not save the approval decision: ' + String(error && error.message ? error.message : error));
      });
    });
  }
}
function renderApprovalsInto(api, data, targetId) {
  var target = document.getElementById(targetId || 'approvals');
  if (!target) return;
  target.className = '';
  target.innerHTML = approvalsSectionHtml(api, data);
  bindApprovalButtons(target);
}
`

function shell(options: { title: string; subtitle: string; body: string; render: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; font-src 'none'; media-src 'none'">
<title>${options.title}</title>
<style>${BASE_CSS}</style>
</head>
<body>
<div class="view">
  <header>
    <div><span class="dot" aria-hidden="true"></span><h1 style="display:inline">${options.title}</h1></div>
    <div class="sub">${options.subtitle}</div>
  </header>
  ${options.body}
  <p class="empty" id="render-error" hidden></p>
  <footer>
    <span>MCP-AIO · MCP Apps (${MCP_APPS_PROTOCOL_VERSION})</span>
    <span id="generated" class="waiting">Waiting for the tool result…</span>
  </footer>
</div>
<script>${COMMON_JS}</script>
<script>${options.render}</script>
</body>
</html>
`
}

export function serverStatusHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Server</div><div class="value" id="version">-</div><div class="hint" id="server-name">-</div></div>
    <div class="card"><div class="label">Tools</div><div class="value" id="tool-total">-</div><div class="hint" id="tool-groups">-</div></div>
    <div class="card"><div class="label">Profiles</div><div class="value" id="profile-count">-</div><div class="hint">client profiles</div></div>
    <div class="card"><div class="label">Last trace</div><div class="value" id="trace-status">-</div><div class="hint" id="trace-tool">-</div></div>
    <div class="card"><div class="label">Pending approvals</div><div class="value" id="oob-pending">-</div><div class="hint" id="oob-state">OOB approvals</div></div>
  </div>
  <section class="panel">
    <h2>Profiles and tool counts</h2>
    <div class="profiles" id="profiles"><span class="empty">Waiting for the tool result…</span></div>
  </section>
  <section class="panel">
    <h2>Last eval</h2>
    <div id="last-eval" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Last trace</h2>
    <div id="last-trace" class="empty">Waiting for the tool result…</div>
    <div id="last-trace-note" class="muted" hidden></div>
  </section>
  <section class="panel">
    <h2>Pending OOB approvals</h2>
    <p id="approval-message" class="notice" role="status" hidden></p>
    <div id="approvals" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
${APPROVALS_RENDER_JS}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  var server = data.server || {};
  var tools = data.tools || {};
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt);
  document.getElementById('version').textContent = server.version || '-';
  document.getElementById('server-name').textContent = server.name || 'mcp-aio';
  document.getElementById('tool-total').textContent = typeof tools.total === 'number' ? String(tools.total) : '-';
  document.getElementById('tool-groups').textContent = typeof tools.groups === 'number' ? tools.groups + ' groups' : '-';
  var profiles = Array.isArray(tools.profiles) ? tools.profiles : [];
  document.getElementById('profile-count').textContent = String(profiles.length);
  document.getElementById('profiles').innerHTML = profiles.length === 0
    ? '<span class="empty">No profiles reported.</span>'
    : profiles.map(function (profile) {
        return '<span class="profile"><b>' + esc(profile.id) + '</b> ' + esc(profile.toolCount) + ' tools · ' + esc(profile.access) + '</span>';
      }).join('');
  var ev = data.lastEval;
  document.getElementById('last-eval').innerHTML = ev
    ? '<div class="row"><span class="k">Suite</span><span class="v">' + esc(ev.suiteName || ev.suiteId) + '</span>' +
      '<span class="pill ' + (ev.passed ? 'ok' : 'fail') + '">' + (ev.passed ? 'passed' : 'failed') + '</span></div>' +
      '<div class="row"><span class="k">Assertions</span><span class="v">' + esc(ev.passedAssertions) + '/' + esc(ev.totalAssertions) + '</span>' +
      '<span class="k">Tokens</span><span class="v">' + esc(ev.tokensUsed) + '</span>' +
      '<span class="k">Duration</span><span class="v">' + api.fmtMs(ev.durationMs) + '</span>' +
      '<span class="k">At</span><span class="v">' + api.fmtTime(ev.createdAt) + '</span></div>'
    : '<span class="empty">No eval has run yet. Call eval_run to record one.</span>';
  var tr = data.lastTrace;
  document.getElementById('trace-status').textContent = tr ? String(tr.status || '-') : '-';
  document.getElementById('trace-tool').textContent = tr ? String(tr.tool || tr.kind || 'trace') : 'no trace yet';
  document.getElementById('last-trace').innerHTML = tr
    ? '<div class="row"><span class="k">Kind</span><span class="v">' + esc(tr.kind) + '</span>' +
      '<span class="k">Tool</span><span class="v">' + esc(tr.tool || '-') + '</span>' +
      '<span class="pill ' + (tr.status === 'error' ? 'fail' : 'ok') + '">' + esc(tr.status) + '</span></div>' +
      '<div class="row"><span class="k">Duration</span><span class="v">' + api.fmtMs(tr.durationMs) + '</span>' +
      '<span class="k">At</span><span class="v">' + api.fmtTime(tr.ts) + '</span>' +
      '<span class="k">Id</span><span class="v">' + esc(tr.id) + '</span></div>'
    : '<span class="empty">No trace event has been recorded yet.</span>';
  var summary = approvalsSummary(data);
  var pendingEl = document.getElementById('oob-pending');
  var stateEl = document.getElementById('oob-state');
  if (!summary) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'OOB approvals';
  } else if (summary.restricted) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'admin required';
  } else if (!summary.enabled) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'disabled';
  } else {
    pendingEl.textContent = String(summary.pending);
    stateEl.textContent = summary.pending === 1 ? 'pending request' : 'pending requests';
  }
  renderApprovalsInto(api, data, 'approvals');
  if (data.decision && data.decision.ok) {
    setApprovalMessage(data.decision.status === 'approved' ? 'Approval granted.' : 'Approval rejected.');
  }
};
`
  return shell({
    title: 'MCP-AIO · Server status',
    subtitle: 'version, profiles, tool count, last eval, last trace and OOB approvals',
    body,
    render,
  })
}

export function diffHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Path</div><div class="value" style="font-size:13px" id="diff-path">-</div><div class="hint" id="diff-mode">working tree</div></div>
    <div class="card"><div class="label">Files</div><div class="value" id="diff-files">-</div></div>
    <div class="card"><div class="label">Additions</div><div class="value" style="color:var(--success)" id="diff-add">-</div></div>
    <div class="card"><div class="label">Deletions</div><div class="value" style="color:var(--error)" id="diff-del">-</div></div>
  </div>
  <section class="panel">
    <h2>Unified diff</h2>
    <div id="diff-body" class="empty">Waiting for the tool result…</div>
    <div id="diff-truncated" class="empty" hidden></div>
  </section>`
  const render = `
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt);
  document.getElementById('diff-path').textContent = data.path || 'workspace';
  document.getElementById('diff-mode').textContent = data.staged ? 'staged index (git diff --cached)' : 'working tree (git diff)';
  var stats = data.stats || {};
  document.getElementById('diff-files').textContent = String(stats.files || 0);
  document.getElementById('diff-add').textContent = '+' + String(stats.additions || 0);
  document.getElementById('diff-del').textContent = '-' + String(stats.deletions || 0);
  var body = document.getElementById('diff-body');
  if (data.isRepo === false) {
    body.className = 'empty';
    body.innerHTML = 'This workspace is not a Git repository, so there is no diff to show.';
    return;
  }
  var hunks = Array.isArray(data.hunks) ? data.hunks : [];
  if (hunks.length === 0) {
    body.className = 'empty';
    body.innerHTML = 'No changes for this path.';
    return;
  }
  body.className = '';
  body.innerHTML = hunks.map(function (hunk) {
    var lines = Array.isArray(hunk.lines) ? hunk.lines : [];
    return '<div class="hunk"><div class="hunk-head">' + esc(hunk.header) + '</div>' +
      lines.map(function (line) {
        var kind = line.kind === 'add' ? 'add' : line.kind === 'del' ? 'del' : 'ctx';
        var sign = kind === 'add' ? '+' : kind === 'del' ? '-' : ' ';
        return '<div class="line ' + kind + '"><span class="sign">' + sign + '</span><span class="text">' + esc(line.text) + '</span></div>';
      }).join('') + '</div>';
  }).join('');
  if (data.truncated) {
    var note = document.getElementById('diff-truncated');
    note.hidden = false;
    note.textContent = 'The diff was truncated: showing ' + String((data.diff || '').length) + ' of ' + String(data.originalChars || 0) + ' characters.';
  }
};
`
  return shell({
    title: 'MCP-AIO · Diff',
    subtitle: 'a read-only unified diff of one workspace path',
    body,
    render,
  })
}

export function budgetHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Envelopes</div><div class="value" id="budget-total">-</div></div>
    <div class="card"><div class="label">Calls</div><div class="value" id="budget-calls">-</div></div>
    <div class="card"><div class="label">Spent</div><div class="value" id="budget-spent">-</div></div>
    <div class="card"><div class="label">Remaining</div><div class="value" id="budget-remaining">-</div></div>
  </div>
  <section class="panel">
    <h2>Budget envelopes</h2>
    <div class="scroll" id="budget-table-wrap" tabindex="0" role="region" aria-label="Budget envelopes"><div id="budget-table" class="empty">Waiting for the tool result…</div></div>
  </section>
  <section class="panel">
    <h2>Token cost and budget</h2>
    <div id="token-budget" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Recent journal</h2>
    <div id="budget-journal" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
${TOKEN_BUDGET_RENDER_JS}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt);
  var envelopes = Array.isArray(data.envelopes) ? data.envelopes : [];
  var totals = data.totals || {};
  document.getElementById('budget-total').textContent = String(typeof data.total === 'number' ? data.total : envelopes.length);
  document.getElementById('budget-calls').textContent = String(totals.calls || 0);
  document.getElementById('budget-spent').textContent = api.fmtUsd(totals.spendUsd || 0);
  document.getElementById('budget-remaining').textContent = api.fmtUsd(totals.remainingUsd || 0);
  var table = document.getElementById('budget-table');
  if (envelopes.length === 0) {
    table.className = 'empty';
    table.innerHTML = 'No budget envelopes yet. Call budget_set to create one.';
  } else {
    table.className = '';
    table.innerHTML = '<table><thead><tr><th>Envelope</th><th>State</th><th class="num">Spent</th><th class="num">Limit</th><th class="num">Used</th><th class="num">Calls</th><th class="num">Remaining</th></tr></thead><tbody>' +
      envelopes.map(function (env) {
        var state = env.state === 'ok' ? 'ok' : env.state === 'degrade' ? 'degrade' : 'stop';
        return '<tr><td><b>' + esc(env.id) + '</b><div class="muted">' + esc(env.note || env.scope || '') + '</div></td>' +
          '<td><span class="pill ' + state + '">' + esc(env.state) + '</span></td>' +
          '<td class="num">' + api.fmtUsd(env.spendUsd) + '<div class="muted">' + esc(env.spendTokens) + ' tok</div></td>' +
          '<td class="num">' + api.fmtUsd(env.limitUsd) + '<div class="muted">' + esc(env.limitTokens) + ' tok</div></td>' +
          '<td class="num">' + api.fmtPct(env.usedPct) + '</td>' +
          '<td class="num">' + esc(env.calls) + '</td>' +
          '<td class="num">' + api.fmtUsd(env.remainingUsd) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  var tokenTarget = document.getElementById('token-budget');
  tokenTarget.className = '';
  tokenTarget.innerHTML = tokenBudgetSectionHtml(api, data);
  var journal = data.journal || {};
  var recent = Array.isArray(journal.recent) ? journal.recent : [];
  document.getElementById('budget-journal').innerHTML = recent.length === 0
    ? '<span class="empty">No budget journal events yet.</span>'
    : '<div class="row"><span class="k">Events</span><span class="v">' + esc(journal.total || 0) + '</span>' +
      (journal.skippedLines ? '<span class="k">Skipped lines</span><span class="v">' + esc(journal.skippedLines) + '</span>' : '') + '</div>' +
      recent.slice().reverse().map(function (event) {
        return '<div class="row"><span class="pill">' + esc(event.type) + '</span><span class="v">' + esc(event.reason || event.envelopeId || 'event') + '</span>' +
          '<span class="k">At</span><span class="v">' + api.fmtTime(event.at) + '</span></div>';
      }).join('');
};
`
  return shell({
    title: 'MCP-AIO · Budget and cost',
    subtitle: 'spend, limits and state per envelope and per token',
    body,
    render,
  })
}

export function tokenBudgetHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Configured budgets</div><div class="value" id="tb-configured">-</div><div class="hint" id="tb-configured-hint">per-token periods</div></div>
    <div class="card"><div class="label">Spent in window</div><div class="value" id="tb-spent">-</div><div class="hint" id="tb-tokens">-</div></div>
    <div class="card"><div class="label">Projected spend</div><div class="value" id="tb-projected">-</div><div class="hint">linear end-of-window forecast</div></div>
    <div class="card"><div class="label">Forecast alerts</div><div class="value" id="tb-alerts">-</div><div class="hint">warning or over limit</div></div>
  </div>
  <section class="panel">
    <h2>Per-token period budgets</h2>
    <p class="muted">Periods use UTC day, ISO week (Monday start) or calendar month. Forecast is a linear projection of current window usage. Admin scope is required for token data.</p>
    <div id="token-budget" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
${TOKEN_BUDGET_RENDER_JS}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt);
  var summary = tokenBudgetSummary(data);
  var configuredEl = document.getElementById('tb-configured');
  if (summary.restricted) {
    configuredEl.textContent = 'admin only';
    document.getElementById('tb-configured-hint').textContent = 'token budget data requires admin scope';
    document.getElementById('tb-spent').textContent = '-';
    document.getElementById('tb-tokens').textContent = '-';
    document.getElementById('tb-projected').textContent = '-';
    document.getElementById('tb-alerts').textContent = '-';
  } else {
    configuredEl.textContent = String(summary.configured);
    document.getElementById('tb-configured-hint').textContent = summary.configured === 1 ? 'per-token period' : 'per-token periods';
    document.getElementById('tb-spent').textContent = api.fmtUsd(summary.spentUsd);
    document.getElementById('tb-tokens').textContent = api.fmtNum(summary.tokens) + ' tokens in window';
    document.getElementById('tb-projected').textContent = api.fmtUsd(summary.projectedUsd);
    document.getElementById('tb-alerts').textContent = String(summary.alerts);
  }
  var target = document.getElementById('token-budget');
  target.className = '';
  target.innerHTML = tokenBudgetSectionHtml(api, data);
};
`
  return shell({
    title: 'MCP-AIO · Token cost and budget',
    subtitle: 'per-token period limits, warning threshold and forecast',
    body,
    render,
  })
}

export function oobApprovalsHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Pending</div><div class="value" id="oob-pending">-</div><div class="hint" id="oob-state">OOB approvals</div></div>
    <div class="card"><div class="label">Approved</div><div class="value" id="oob-approved">-</div></div>
    <div class="card"><div class="label">Rejected</div><div class="value" id="oob-rejected">-</div></div>
    <div class="card"><div class="label">Expired / consumed</div><div class="value" id="oob-other">-</div></div>
  </div>
  <section class="panel">
    <h2>Pending OOB approvals</h2>
    <p class="muted">Safe fields only: id, tool, action, status, token id and timestamps. Request arguments, digests, secrets and raw tokens are never included. Admin scope is required to view and decide approvals.</p>
    <p id="approval-message" class="notice" role="status" hidden></p>
    <div id="approvals" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
${APPROVALS_RENDER_JS}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt);
  var summary = approvalsSummary(data);
  var pendingEl = document.getElementById('oob-pending');
  var stateEl = document.getElementById('oob-state');
  var approvedEl = document.getElementById('oob-approved');
  var rejectedEl = document.getElementById('oob-rejected');
  var otherEl = document.getElementById('oob-other');
  if (!summary) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'OOB approvals';
    approvedEl.textContent = '-';
    rejectedEl.textContent = '-';
    otherEl.textContent = '-';
  } else if (summary.restricted) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'admin required';
    approvedEl.textContent = '-';
    rejectedEl.textContent = '-';
    otherEl.textContent = '-';
  } else if (!summary.enabled) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'disabled';
    approvedEl.textContent = '-';
    rejectedEl.textContent = '-';
    otherEl.textContent = '-';
  } else {
    pendingEl.textContent = String(summary.pending);
    stateEl.textContent = summary.pending === 1 ? 'pending request' : 'pending requests';
    approvedEl.textContent = String(summary.approved);
    rejectedEl.textContent = String(summary.rejected);
    otherEl.textContent = String(summary.expired + summary.consumed);
  }
  renderApprovalsInto(api, data, 'approvals');
  if (data.decision && data.decision.ok) {
    setApprovalMessage(data.decision.status === 'approved' ? 'Approval granted.' : 'Approval rejected.');
  }
};
`
  return shell({
    title: 'MCP-AIO · OOB approvals',
    subtitle: 'pending out-of-band approvals with approve and reject actions',
    body,
    render,
  })
}

export function approvalsTasksHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Tasks</div><div class="value" id="task-total">-</div><div class="hint">shared tasks</div></div>
    <div class="card"><div class="label">Open</div><div class="value" id="task-open">-</div><div class="hint">todo and doing</div></div>
    <div class="card"><div class="label">Doing</div><div class="value" id="task-doing">-</div><div class="hint">in progress</div></div>
    <div class="card"><div class="label">Done</div><div class="value" id="task-done">-</div><div class="hint">completed</div></div>
    <div class="card"><div class="label">Pending approvals</div><div class="value" id="oob-pending">-</div><div class="hint" id="oob-state">OOB approvals</div></div>
  </div>
  <section class="panel">
    <h2>Shared tasks</h2>
    <p class="muted">Safe fields only: id, title and status. Task notes and raw content are never shown.</p>
    <div id="task-list" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Pending OOB approvals</h2>
    <p class="muted">Read-only board. Approve or reject in the OOB approvals view or the console agent panel.</p>
    <div id="approvals" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
function approvalsBoardHtml(api, approvals) {
  if (!approvals) return '<span class="empty">Waiting for the tool result…</span>';
  if (approvals.restricted) {
    return '<p class="notice" role="status">Admin access is required to view out-of-band approvals. Use a token with the admin scope.</p>';
  }
  if (approvals.enabled === false) {
    return '<p class="notice" role="status">Out-of-band approvals are disabled in the server configuration.</p>';
  }
  var items = Array.isArray(approvals.items) ? approvals.items : [];
  if (items.length === 0) return '<p class="empty">No pending out-of-band approvals.</p>';
  var html = '<div class="scroll" tabindex="0" role="region" aria-label="Pending out-of-band approvals"><table><thead><tr><th>Action</th><th>Tool</th><th>Token</th><th>Created</th><th>Expires</th></tr></thead><tbody>';
  items.forEach(function (item) {
    html += '<tr>' +
      '<td>' + api.esc(item.action || item.tool || '-') + '<div class="muted">' + api.esc(item.id || '-') + '</div></td>' +
      '<td>' + api.esc(item.tool || '-') + '</td>' +
      '<td>' + api.esc(item.tokenId || '—') + '</td>' +
      '<td>' + api.fmtTime(item.createdAt) + '</td>' +
      '<td>' + api.fmtTime(item.expiresAt) + '</td>' +
      '</tr>';
  });
  html += '</tbody></table></div>';
  return html;
}
function renderBoardApprovals(api, approvals) {
  var target = document.getElementById('approvals');
  if (target) {
    target.className = '';
    target.innerHTML = approvalsBoardHtml(api, approvals);
  }
}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  var counts = data.counts || {};
  var tasks = Array.isArray(data.tasks) ? data.tasks : (Array.isArray(data.items) ? data.items : []);
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt || new Date().toISOString());
  var total = typeof counts.total === 'number' ? counts.total : tasks.length;
  document.getElementById('task-total').textContent = String(total);
  document.getElementById('task-open').textContent = typeof counts.open === 'number' ? String(counts.open) : String(tasks.filter(function (t) { return t.status === 'todo' || t.status === 'doing'; }).length);
  document.getElementById('task-doing').textContent = typeof counts.doing === 'number' ? String(counts.doing) : String(tasks.filter(function (t) { return t.status === 'doing'; }).length);
  document.getElementById('task-done').textContent = typeof counts.done === 'number' ? String(counts.done) : String(tasks.filter(function (t) { return t.status === 'done'; }).length);
  var taskEl = document.getElementById('task-list');
  if (tasks.length === 0) {
    taskEl.className = 'empty';
    taskEl.textContent = 'No shared tasks.';
  } else {
    var rows = tasks.slice(0, 100).map(function (task) {
      var status = String(task.status || '-' ); 
      var pill = status === 'done' ? 'ok' : (status === 'doing' ? 'warn' : (status === 'dropped' ? 'expired' : 'pending'));
      return '<tr><td>' + esc(task.id || '-') + '</td><td>' + esc(task.title || '-') + '</td><td><span class="pill ' + pill + '">' + esc(status) + '</span></td></tr>';
    }).join('');
    taskEl.className = '';
    taskEl.innerHTML = '<div class="scroll" tabindex="0" role="region" aria-label="Shared tasks"><table><thead><tr><th>Id</th><th>Title</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  var approvals = data.approvals || null;
  var pendingEl = document.getElementById('oob-pending');
  var stateEl = document.getElementById('oob-state');
  if (!approvals) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'loading';
    renderBoardApprovals(api, null);
    if (!window.__boardApprovalsFetch) {
      window.__boardApprovalsFetch = true;
      api.callTool('mcp_apps_status', {}).then(function (result) {
        if (result && result.isError) throw new Error('unavailable');
        var payload = api.extractPayload(result || {});
        window.__mcpAppsRender(Object.assign({}, data, { approvals: payload.approvals || null }));
      }).catch(function () {
        renderBoardApprovals(api, { restricted: true });
        pendingEl.textContent = '-';
        stateEl.textContent = 'unavailable';
      });
    }
  } else if (approvals.restricted) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'admin required';
    renderBoardApprovals(api, approvals);
  } else if (approvals.enabled === false) {
    pendingEl.textContent = '-';
    stateEl.textContent = 'disabled';
    renderBoardApprovals(api, approvals);
  } else {
    var pending = Array.isArray(approvals.items) ? approvals.items.length : 0;
    pendingEl.textContent = String(pending);
    stateEl.textContent = pending === 1 ? 'pending request' : 'pending requests';
    renderBoardApprovals(api, approvals);
  }
};
`
  return shell({
    title: 'MCP-AIO · Approvals and tasks',
    subtitle: 'pending OOB approvals, shared tasks and their state',
    body,
    render,
  })
}

export function memoryExplorerHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Memories</div><div class="value" id="mem-total">-</div><div class="hint">keys and tags</div></div>
    <div class="card"><div class="label">Skills</div><div class="value" id="skill-total">-</div><div class="hint">saved skills</div></div>
    <div class="card"><div class="label">Reflections</div><div class="value" id="reflection-total">-</div><div class="hint">verified notes</div></div>
    <div class="card"><div class="label">Entities</div><div class="value" id="entity-total">-</div><div class="hint">graph edges and entries</div></div>
  </div>
  <section class="panel">
    <h2>Memories</h2>
    <p class="muted">Keys, tags, score and timestamps only. Memory values and excerpts are never shown.</p>
    <div id="memories" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Skills</h2>
    <div id="skills" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Reflections</h2>
    <div id="reflections" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Knowledge vault entries</h2>
    <div id="entries" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>RAG collections</h2>
    <div id="collections" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Graph entities</h2>
    <p class="muted">Edge endpoints and relation only. Edge notes are never shown.</p>
    <div id="edges" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
function tagList(tags) {
  return Array.isArray(tags) && tags.length > 0 ? tags.join(', ') : '-';
}
function emptyOrTable(api, rows, headers, targetId, emptyText, width) {
  var target = document.getElementById(targetId);
  if (!target) return;
  if (!rows || rows.length === 0) {
    target.className = 'empty';
    target.textContent = emptyText;
    return;
  }
  var head = headers.map(function (h) { return '<th>' + api.esc(h) + '</th>'; }).join('');
  target.className = '';
  target.innerHTML = '<div class="scroll" tabindex="0" role="region" aria-label="' + api.esc(emptyText) + '"><table style="min-width:' + (width || 32) + 'rem"><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt || new Date().toISOString());
  var memories = Array.isArray(data.memories) ? data.memories : (Array.isArray(data.items) ? data.items : (Array.isArray(data.hits) ? data.hits : []));
  var skills = Array.isArray(data.skills) ? data.skills : [];
  var reflections = Array.isArray(data.reflections) ? data.reflections : [];
  var entries = Array.isArray(data.entries) ? data.entries : [];
  var collections = Array.isArray(data.collections) ? data.collections : [];
  var edges = Array.isArray(data.graphEdges) ? data.graphEdges : (Array.isArray(data.edges) ? data.edges : []);
  document.getElementById('mem-total').textContent = String(memories.length);
  document.getElementById('skill-total').textContent = String(skills.length);
  document.getElementById('reflection-total').textContent = String(reflections.length);
  document.getElementById('entity-total').textContent = String(edges.length + entries.length);
  var memoryRows = memories.map(function (m) {
    return '<tr><td>' + esc(m.key || m.id || '-') + '</td><td>' + esc(tagList(m.tags)) + '</td>' +
      '<td class="num">' + (typeof m.score === 'number' ? String(m.score) : '-') + '</td>' +
      '<td>' + api.fmtTime(m.updatedAt) + '</td></tr>';
  });
  emptyOrTable(api, memoryRows, ['Key', 'Tags', 'Score', 'Updated'], 'memories', 'No memories found.', 34);
  var skillRows = skills.map(function (s) {
    return '<tr><td>' + esc(s.name || s.slug || '-') + '<div class="muted">' + esc(s.slug || '-') + '</div></td>' +
      '<td>' + esc(s.latestVersion || s.version || '-') + '</td><td>' + esc(s.description || '-') + '</td></tr>';
  });
  emptyOrTable(api, skillRows, ['Skill', 'Version', 'Description'], 'skills', 'No skills matched.', 36);
  var reflectionRows = reflections.map(function (r) {
    return '<tr><td>' + esc(r.title || r.id || '-') + '</td><td>' + esc(r.severity || '-') + '</td>' +
      '<td>' + esc(r.verificationStatus || '-') + '</td>' +
      '<td class="num">' + (typeof r.evidenceCount === 'number' ? String(r.evidenceCount) : '-') + '</td></tr>';
  });
  emptyOrTable(api, reflectionRows, ['Reflection', 'Severity', 'Verification', 'Evidence'], 'reflections', 'No reflections matched.', 38);
  var entryRows = entries.map(function (e) {
    return '<tr><td>' + esc(e.slug || e.id || '-') + '</td><td>' + esc(e.title || '-') + '</td>' +
      '<td>' + esc(e.category || '-') + '</td><td>' + esc(tagList(e.tags)) + '</td>' +
      '<td>' + esc(e.latestVersion || e.version || '-') + '</td><td>' + api.fmtTime(e.updatedAt) + '</td></tr>';
  });
  emptyOrTable(api, entryRows, ['Slug', 'Title', 'Category', 'Tags', 'Version', 'Updated'], 'entries', 'No knowledge vault entries.', 42);
  var collectionRows = collections.map(function (c) {
    var docs = typeof c.documentsCount === 'number' ? c.documentsCount : (typeof c.documentCount === 'number' ? c.documentCount : (typeof c.documents === 'number' ? c.documents : (Array.isArray(c.documents) ? c.documents.length : '-')));
    var chunks = typeof c.chunksCount === 'number' ? c.chunksCount : (typeof c.chunkCount === 'number' ? c.chunkCount : (typeof c.chunks === 'number' ? c.chunks : '-'));
    return '<tr><td>' + esc(c.name || c.id || c.collection || '-') + '</td><td class="num">' + esc(docs) + '</td><td class="num">' + esc(chunks) + '</td></tr>';
  });
  emptyOrTable(api, collectionRows, ['Collection', 'Documents', 'Chunks'], 'collections', 'No RAG collections.', 30);
  var edgeRows = edges.map(function (e) {
    return '<tr><td>' + esc((e.fromKind ? e.fromKind + ':' : '') + (e.fromId || '-')) + '</td>' +
      '<td>' + esc(e.relation || '-') + '</td>' +
      '<td>' + esc((e.toKind ? e.toKind + ':' : '') + (e.toId || '-')) + '</td>' +
      '<td class="num">' + (typeof e.weight === 'number' ? String(e.weight) : '-') + '</td></tr>';
  });
  emptyOrTable(api, edgeRows, ['From', 'Relation', 'To', 'Weight'], 'edges', 'No graph entities matched.', 36);
};
`
  return shell({
    title: 'MCP-AIO · Memory and knowledge explorer',
    subtitle: 'saved memories, skills, reflections, knowledge entries and graph entities',
    body,
    render,
  })
}

export function testInspectorHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Run status</div><div class="value" id="run-status">-</div><div class="hint" id="run-id">no test run yet</div></div>
    <div class="card"><div class="label">Failures</div><div class="value" id="failure-count">-</div><div class="hint" id="failure-hint">last test run</div></div>
    <div class="card"><div class="label">Passed</div><div class="value" id="passed-count">-</div><div class="hint">tests passed</div></div>
    <div class="card"><div class="label">Duration</div><div class="value" id="duration">-</div><div class="hint">runner duration</div></div>
    <div class="card"><div class="label">Executions</div><div class="value" id="exec-count">-</div><div class="hint">sandbox audit records</div></div>
  </div>
  <section class="panel">
    <h2>Last test run</h2>
    <p class="muted">Read-only. Failure names and locations only. Failure messages and output tails are never shown.</p>
    <div id="run-meta" class="empty">Waiting for the tool result…</div>
    <div id="failures" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Sandbox cells</h2>
    <div id="sandboxes" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Sandbox executions</h2>
    <p class="muted">Read-only. Status, exit code and duration only. Arguments, stdout, stderr and return values are never shown.</p>
    <div id="executions" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
function emptyOrInspectorTable(api, rows, headers, targetId, emptyText, width) {
  var target = document.getElementById(targetId);
  if (!target) return;
  if (!rows || rows.length === 0) {
    target.className = 'empty';
    target.textContent = emptyText;
    return;
  }
  var head = headers.map(function (h) { return '<th>' + api.esc(h) + '</th>'; }).join('');
  target.className = '';
  target.innerHTML = '<div class="scroll" tabindex="0" role="region" aria-label="' + api.esc(emptyText) + '"><table style="min-width:' + (width || 32) + 'rem"><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}
function renderInspector(api, state) {
  var esc = api.esc;
  var test = state.test || null;
  var sandbox = state.sandbox || null;
  var failures = test && Array.isArray(test.failures) ? test.failures : (test && Array.isArray(test.items) ? test.items : []);
  var summary = test && test.summary && typeof test.summary === 'object' ? test.summary : {};
  var runOk = test ? (test.ok === true || (test.failureCount === 0 && test.ok !== false)) : false;
  document.getElementById('run-status').textContent = test ? (runOk ? 'passed' : 'failed') : '-';
  document.getElementById('run-id').textContent = test && test.runId ? String(test.runId) : 'no test run yet';
  document.getElementById('failure-count').textContent = test ? String(typeof test.failureCount === 'number' ? test.failureCount : failures.length) : '-';
  document.getElementById('passed-count').textContent = test && typeof summary.passed === 'number' ? String(summary.passed) : '-';
  document.getElementById('duration').textContent = test && typeof test.durationMs === 'number' ? api.fmtMs(test.durationMs) : '-';
  var meta = document.getElementById('run-meta');
  if (!test) {
    meta.className = 'empty';
    meta.textContent = 'No test run has been recorded yet.';
  } else if (test.restricted === true) {
    meta.className = 'empty';
    meta.textContent = 'Test run data is not available for this caller.';
  } else {
    meta.className = '';
    meta.innerHTML = '<div class="row"><span class="k">Run</span><span class="v">' + esc(test.runId || '-') + '</span>' +
      '<span class="k">Runner</span><span class="v">' + esc(test.runner || '-') + '</span>' +
      '<span class="k">Exit code</span><span class="v">' + (typeof test.exitCode === 'number' ? esc(test.exitCode) : '-') + '</span>' +
      '<span class="pill ' + (runOk ? 'ok' : 'fail') + '">' + (runOk ? 'passed' : 'failed') + '</span></div>' +
      '<div class="row"><span class="k">Total</span><span class="v">' + (typeof summary.total === 'number' ? esc(summary.total) : '-') + '</span>' +
      '<span class="k">Passed</span><span class="v">' + (typeof summary.passed === 'number' ? esc(summary.passed) : '-') + '</span>' +
      '<span class="k">Failed</span><span class="v">' + (typeof summary.failed === 'number' ? esc(summary.failed) : esc(failures.length)) + '</span>' +
      '<span class="k">Skipped</span><span class="v">' + (typeof summary.skipped === 'number' ? esc(summary.skipped) : '-') + '</span>' +
      '<span class="k">At</span><span class="v">' + api.fmtTime(test.at || test.createdAt) + '</span></div>';
  }
  var failureRows = failures.map(function (f) {
    var loc = [f.file, typeof f.line === 'number' ? ':' + f.line : ''].filter(Boolean).join('');
    return '<tr><td>' + esc(f.test || f.name || '-') + '</td><td>' + esc(f.suite || '-') + '</td><td>' + esc(loc || '-') + '</td><td><span class="pill fail">' + esc(f.status || 'failed') + '</span></td></tr>';
  });
  emptyOrInspectorTable(api, failureRows, ['Test', 'Suite', 'Location', 'Status'], 'failures', test ? 'No failures recorded in the last run.' : 'No test run has been recorded yet.', 40);
  var sandboxes = sandbox && Array.isArray(sandbox.sandboxes) ? sandbox.sandboxes : [];
  var executions = sandbox && Array.isArray(sandbox.executions) ? sandbox.executions : [];
  document.getElementById('exec-count').textContent = sandbox ? String(executions.length) : '-';
  var sandboxRows = sandboxes.map(function (s) {
    return '<tr><td>' + esc(s.id || s.name || '-') + '</td><td>' + esc(s.name || s.id || '-') + '</td><td>' + esc(s.profile || s.securityProfile || '-') + '</td><td>' + esc(s.mode || '-') + '</td><td>' + api.fmtTime(s.createdAt || s.updatedAt) + '</td></tr>';
  });
  emptyOrInspectorTable(api, sandboxRows, ['Id', 'Name', 'Profile', 'Mode', 'Created'], 'sandboxes', 'No sandbox cells.', 40);
  var executionRows = executions.map(function (e) {
    var status = String(e.status || (e.ok === false ? 'failed' : 'ok'));
    var pill = status === 'failed' || status === 'error' || status === 'blocked' || status === 'timeout' ? 'fail' : 'ok';
    return '<tr><td>' + esc(e.id || '-') + '</td><td>' + esc(e.sandboxId || e.sandbox || '-') + '</td><td><span class="pill ' + pill + '">' + esc(status) + '</span></td>' +
      '<td class="num">' + (typeof e.exitCode === 'number' ? esc(e.exitCode) : '-') + '</td>' +
      '<td class="num">' + (typeof e.durationMs === 'number' ? api.fmtMs(e.durationMs) : '-') + '</td>' +
      '<td>' + api.fmtTime(e.createdAt || e.startedAt || e.at) + '</td></tr>';
  });
  emptyOrInspectorTable(api, executionRows, ['Id', 'Sandbox', 'Status', 'Exit', 'Duration', 'At'], 'executions', 'No sandbox executions recorded.', 42);
}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var state = window.__inspectorState || {};
  var hasTest = typeof data.failureCount === 'number' || Array.isArray(data.failures) || Object.prototype.hasOwnProperty.call(data, 'runId');
  var hasSandbox = Array.isArray(data.sandboxes) || Array.isArray(data.executions);
  if (hasTest) state.test = data;
  if (hasSandbox) state.sandbox = data;
  window.__inspectorState = state;
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt || new Date().toISOString());
  renderInspector(api, state);
  if (!state.test && !window.__inspectorFetchTest) {
    window.__inspectorFetchTest = true;
    api.callTool('test_failures', {}).then(function (result) {
      state.test = result && !result.isError ? api.extractPayload(result) : { restricted: true };
      renderInspector(api, state);
    }).catch(function () {
      state.test = { restricted: true };
      renderInspector(api, state);
    });
  }
  if (!state.sandbox && !window.__inspectorFetchSandbox) {
    window.__inspectorFetchSandbox = true;
    api.callTool('sandbox_list', { limit: 20 }).then(function (result) {
      state.sandbox = result && !result.isError ? api.extractPayload(result) : { sandboxes: [], executions: [] };
      renderInspector(api, state);
    }).catch(function () {
      state.sandbox = { sandboxes: [], executions: [] };
      renderInspector(api, state);
    });
  }
};
`
  return shell({
    title: 'MCP-AIO · Test and sandbox inspector',
    subtitle: 'read-only last test run, sandbox cells and execution report',
    body,
    render,
  })
}

export function codeHealthHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Action</div><div class="value" id="ch-action">-</div><div class="hint" id="ch-changed">all scanned files</div></div>
    <div class="card"><div class="label">Findings</div><div class="value" id="ch-count">-</div><div class="hint" id="ch-truncated">static hints only</div></div>
    <div class="card"><div class="label">Files scanned</div><div class="value" id="ch-files">-</div><div class="hint" id="ch-threshold">source files</div></div>
    <div class="card"><div class="label">Lines scanned</div><div class="value" id="ch-lines">-</div><div class="hint" id="ch-bytes">all source lines</div></div>
  </div>
  <section class="panel">
    <h2>Code health hints</h2>
    <p class="muted">Read-only static hints; not a compiler or runtime proof. File paths, line numbers, symbols, metrics and messages only. Raw source lines are never shown.</p>
    <p id="ch-warnings" class="notice" role="status" hidden></p>
    <div id="ch-list" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
function codeHealthTable(api, rows, headers, targetId, emptyText, width) {
  var target = document.getElementById(targetId);
  if (!target) return;
  if (!rows || rows.length === 0) {
    target.className = 'empty';
    target.textContent = emptyText;
    return;
  }
  var head = headers.map(function (h) { return '<th>' + api.esc(h) + '</th>'; }).join('');
  target.className = '';
  target.innerHTML = '<div class="scroll" tabindex="0" role="region" aria-label="' + api.esc(emptyText) + '"><table style="min-width:' + (width || 48) + 'rem"><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  data = data && typeof data === 'object' ? data : {};
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt || new Date().toISOString());
  var findings = Array.isArray(data.findings) ? data.findings : [];
  var action = data.action ? String(data.action).replace(/_/g, ' ') : '-';
  document.getElementById('ch-action').textContent = action;
  document.getElementById('ch-changed').textContent = data.changedSince ? 'since ' + String(data.changedSince) : 'all scanned files';
  var count = data.counts && typeof data.counts.findings === 'number' ? data.counts.findings : findings.length;
  document.getElementById('ch-count').textContent = api.fmtNum(count);
  document.getElementById('ch-truncated').textContent = data.truncated === true ? 'truncated result' : 'static hints only';
  document.getElementById('ch-files').textContent = typeof data.filesScanned === 'number' ? api.fmtNum(data.filesScanned) : '-';
  document.getElementById('ch-threshold').textContent = typeof data.complexityThreshold === 'number' ? 'complexity threshold ' + data.complexityThreshold : 'source files';
  document.getElementById('ch-lines').textContent = typeof data.linesScanned === 'number' ? api.fmtNum(data.linesScanned) : '-';
  document.getElementById('ch-bytes').textContent = typeof data.bytesScanned === 'number' ? api.fmtNum(data.bytesScanned) + ' bytes' : 'all source lines';
  var warnings = Array.isArray(data.warnings) ? data.warnings : [];
  var warnEl = document.getElementById('ch-warnings');
  if (warnEl) {
    if (warnings.length > 0) {
      warnEl.hidden = false;
      warnEl.textContent = 'Warnings: ' + warnings.map(function (w) { return String(w); }).join('; ');
    } else {
      warnEl.hidden = true;
      warnEl.textContent = '';
    }
  }
  var rows = findings.map(function (f) {
    if (!f || typeof f !== 'object') f = {};
    var severity = String(f.severity || 'low');
    var pill = severity === 'high' ? 'fail' : (severity === 'medium' ? 'warn' : 'ok');
    var line = typeof f.line === 'number' ? String(f.line) : '-';
    var endLine = typeof f.endLine === 'number' && f.endLine !== f.line ? '-' + f.endLine : '';
    var metric = typeof f.metric === 'number' ? String(f.metric) : '-';
    return '<tr><td><span class="pill ' + pill + '">' + esc(severity) + '</span></td>' +
      '<td>' + esc(f.rule || '-') + '</td>' +
      '<td>' + esc(f.kind || '-') + '</td>' +
      '<td>' + esc(f.file || '-') + ':' + esc(line) + esc(endLine) + '</td>' +
      '<td>' + esc(f.symbol || '-') + '</td>' +
      '<td class="num">' + esc(metric) + '</td>' +
      '<td>' + esc(f.message || '-') + '</td></tr>';
  });
  codeHealthTable(api, rows, ['Severity', 'Rule', 'Kind', 'File', 'Line', 'Symbol', 'Metric', 'Hint'], 'ch-list', 'No static code health hints in the scanned files.', 50);
};
`
  return shell({
    title: 'MCP-AIO · Code health hints',
    subtitle: 'read-only static dead code, duplication, cycles and complexity hints',
    body,
    render,
  })
}

export function securityScanHtml(): string {
  const body = `
  <div class="cards">
    <div class="card"><div class="label">Status</div><div class="value" id="ss-status">-</div><div class="hint" id="ss-source">scan source</div></div>
    <div class="card"><div class="label">Findings</div><div class="value" id="ss-count">-</div><div class="hint" id="ss-truncated">redacted matches only</div></div>
    <div class="card"><div class="label">Files scanned</div><div class="value" id="ss-files">-</div><div class="hint" id="ss-lines">scanned files</div></div>
    <div class="card"><div class="label">Bytes scanned</div><div class="value" id="ss-bytes">-</div><div class="hint" id="ss-skipped-count">skipped files</div></div>
  </div>
  <section class="panel">
    <h2>Security scan findings</h2>
    <p class="muted">Read-only local static rules for common credential formats. Findings show rule, severity, location and the server-redacted match only; full secrets, raw text and file contents are never shown.</p>
    <p id="ss-meta" class="muted">Waiting for the tool result…</p>
    <div id="ss-list" class="empty">Waiting for the tool result…</div>
  </section>
  <section class="panel">
    <h2>Skipped files and warnings</h2>
    <p id="ss-warnings" class="notice" role="status" hidden></p>
    <div id="ss-skipped" class="empty">Waiting for the tool result…</div>
  </section>`
  const render = `
function securityScanTable(api, rows, headers, targetId, emptyText, width) {
  var target = document.getElementById(targetId);
  if (!target) return;
  if (!rows || rows.length === 0) {
    target.className = 'empty';
    target.textContent = emptyText;
    return;
  }
  var head = headers.map(function (h) { return '<th>' + api.esc(h) + '</th>'; }).join('');
  target.className = '';
  target.innerHTML = '<div class="scroll" tabindex="0" role="region" aria-label="' + api.esc(emptyText) + '"><table style="min-width:' + (width || 44) + 'rem"><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}
window.__mcpAppsRender = function (data) {
  var api = window.__mcpApps;
  var esc = api.esc;
  data = data && typeof data === 'object' ? data : {};
  document.getElementById('generated').textContent = 'Updated ' + api.fmtTime(data.generatedAt || new Date().toISOString());
  var findings = Array.isArray(data.findings) ? data.findings : [];
  var skipped = Array.isArray(data.skippedFiles) ? data.skippedFiles : [];
  var warnings = Array.isArray(data.warnings) ? data.warnings : [];
  var count = data.counts && typeof data.counts.findings === 'number' ? data.counts.findings : findings.length;
  document.getElementById('ss-status').textContent = typeof data.clean === 'boolean' ? (data.clean ? 'clean' : 'findings') : '-';
  document.getElementById('ss-source').textContent = data.source ? String(data.source) + (data.staged === true ? ' (staged)' : '') : 'scan source';
  document.getElementById('ss-count').textContent = api.fmtNum(count);
  document.getElementById('ss-truncated').textContent = data.truncated === true ? 'truncated result' : 'redacted matches only';
  document.getElementById('ss-files').textContent = typeof data.scannedFiles === 'number' ? api.fmtNum(data.scannedFiles) : '-';
  document.getElementById('ss-lines').textContent = typeof data.scannedLines === 'number' ? api.fmtNum(data.scannedLines) + ' lines' : 'scanned files';
  document.getElementById('ss-bytes').textContent = typeof data.bytesScanned === 'number' ? api.fmtNum(data.bytesScanned) : '-';
  document.getElementById('ss-skipped-count').textContent = api.fmtNum(skipped.length) + (skipped.length === 1 ? ' skipped file' : ' skipped files');
  var meta = document.getElementById('ss-meta');
  if (meta) {
    var parts = [];
    if (data.targetKind) parts.push('target ' + String(data.targetKind));
    if (data.path) parts.push('path ' + String(data.path));
    if (data.scope) parts.push('scope ' + String(data.scope));
    if (typeof data.maxFindings === 'number') parts.push('max findings ' + data.maxFindings);
    meta.textContent = parts.length > 0 ? parts.join(' · ') : 'No target metadata.';
  }
  var warnEl = document.getElementById('ss-warnings');
  if (warnEl) {
    if (warnings.length > 0) {
      warnEl.hidden = false;
      warnEl.textContent = 'Warnings: ' + warnings.map(function (w) { return String(w); }).join('; ');
    } else {
      warnEl.hidden = true;
      warnEl.textContent = '';
    }
  }
  var rows = findings.map(function (f) {
    if (!f || typeof f !== 'object') f = {};
    var severity = String(f.severity || 'medium');
    var pill = severity === 'high' ? 'fail' : 'warn';
    var file = f.file ? String(f.file) : (data.source === 'text' ? 'inline text' : '-');
    var line = typeof f.line === 'number' ? ':' + f.line : '';
    var match = f.redactedMatch ? String(f.redactedMatch) : '-';
    return '<tr><td><span class="pill ' + pill + '">' + esc(severity) + '</span></td>' +
      '<td>' + esc(f.rule || '-') + '</td>' +
      '<td>' + esc(f.kind || '-') + '</td>' +
      '<td>' + esc(file + line) + '</td>' +
      '<td>' + esc(match) + '</td>' +
      '<td>' + (f.likelyTestFixture === true ? 'yes' : 'no') + '</td></tr>';
  });
  securityScanTable(api, rows, ['Severity', 'Rule', 'Kind', 'Location', 'Redacted match', 'Test fixture'], 'ss-list', 'No potential credentials in the scanned input.', 48);
  var skippedRows = skipped.map(function (s) {
    if (!s || typeof s !== 'object') s = {};
    return '<tr><td>' + esc(s.path || '-') + '</td><td>' + esc(s.reason || '-') + '</td></tr>';
  });
  securityScanTable(api, skippedRows, ['Path', 'Reason'], 'ss-skipped', 'No skipped files.', 38);
};
`
  return shell({
    title: 'MCP-AIO · Security scan',
    subtitle: 'read-only secret scan with redacted matches and skipped files',
    body,
    render,
  })
}
