/**
 * R455 / T180: accessibility snapshot mode for browser_inspect.
 *
 * The page collector walks visible DOM nodes, assigns the existing
 * `data-mcp-ref` attribute to actionable elements and returns a bounded,
 * structured tree with role, name, state, depth and ref. Refs are the same
 * `@eN` refs that browser_click, browser_type and browser_select already
 * resolve through `document.querySelector('[data-mcp-ref="@eN"]')`.
 *
 * The pure finalizer applies the node cap and maxChars limit, and always adds
 * an explicit truncation note when either limit is hit. No silent cuts.
 */
import type { ViewportPreset } from './cdp.js'

export const DEFAULT_ARIA_MAX_NODES = 200
export const MAX_ARIA_MAX_NODES = 400

export type AriaStateValue = string | number | boolean

export interface BrowserAriaNode {
  ref: string | null
  role: string
  name: string
  state: Record<string, AriaStateValue>
  depth: number
}

export interface RawAriaSnapshot {
  url: string
  title: string
  scrollY: number
  scrollHeight: number
  nodes: BrowserAriaNode[]
  totalNodes: number
}

export type AriaTruncationReason = 'node_cap' | 'max_chars' | 'node_cap_and_max_chars'

export interface BrowserAriaTruncation {
  reason: AriaTruncationReason
  omittedNodes: number
  note: string
}

export interface BrowserAriaSnapshot {
  nodeCap: number
  maxChars: number
  totalNodes: number
  returnedNodes: number
  nodes: BrowserAriaNode[]
}

export interface BrowserAriaInspectResult {
  sessionId: string
  url: string
  title: string
  mode: 'aria'
  width: number
  height: number
  preset: ViewportPreset
  scrollY: number
  scrollHeight: number
  canGoBack: boolean
  canGoForward: boolean
  truncated: boolean
  truncation: BrowserAriaTruncation | null
  aria: BrowserAriaSnapshot
}

/**
 * Self-contained page expression. It runs through CDP Runtime.evaluate and can
 * also be evaluated in jsdom for offline tests.
 */
export function ariaSnapshotExpression(options: { selector?: string; maxNodes?: number } = {}): string {
  const selector = JSON.stringify(options.selector ?? null)
  const maxNodes = JSON.stringify(Math.max(1, Math.min(Math.floor(options.maxNodes ?? DEFAULT_ARIA_MAX_NODES), MAX_ARIA_MAX_NODES)))
  return `(() => {
    const selector = ${selector};
    const maxNodes = ${maxNodes};
    const root = (selector ? document.querySelector(selector) : document.body) || document.body || document.documentElement;
    if (!root) return { url: location.href, title: document.title || '', scrollY: 0, scrollHeight: 0, nodes: [], totalNodes: 0 };
    for (const prev of Array.from(document.querySelectorAll('[data-mcp-ref]'))) prev.removeAttribute('data-mcp-ref');

    const ACTIONABLE = new Set(['button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'switch', 'slider', 'spinbutton', 'treeitem']);
    const FIELDS = new Set(['textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox', 'slider', 'spinbutton', 'switch']);
    const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title']);
    const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
    const clip = (value, max) => {
      const text = clean(value);
      return text.length > max ? text.slice(0, max) : text;
    };
    const escapeId = (id) => (window.CSS && typeof window.CSS.escape === 'function' ? window.CSS.escape(id) : String(id).replace(/"/g, '\\\\"'));
    const roleFor = (el) => {
      const tag = el.tagName.toLowerCase();
      const explicit = clean(el.getAttribute('role')).toLowerCase().split(/\\s+/)[0] || '';
      if (explicit === 'none' || explicit === 'presentation') return '';
      if (explicit) return explicit;
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'button') return 'button';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'select') return (el.multiple || Number(el.getAttribute('size') || 0) > 1) ? 'listbox' : 'combobox';
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'hidden') return '';
        if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image') return 'button';
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'range') return 'slider';
        if (type === 'number') return 'spinbutton';
        if (type === 'search') return 'searchbox';
        return 'textbox';
      }
      if (tag === 'summary') return 'button';
      const editable = el.getAttribute('contenteditable');
      if (editable === '' || editable === 'true' || editable === 'plaintext-only') return 'textbox';
      if (/^h[1-6]$/.test(tag)) return 'heading';
      if (tag === 'header') return 'banner';
      if (tag === 'nav') return 'navigation';
      if (tag === 'main') return 'main';
      if (tag === 'aside') return 'complementary';
      if (tag === 'footer') return 'contentinfo';
      if (tag === 'section' && (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))) return 'region';
      if (tag === 'form' && (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))) return 'form';
      if (tag === 'dialog') return 'dialog';
      if (tag === 'img' && el.hasAttribute('alt')) return 'img';
      if (tag === 'ul' || tag === 'ol') return 'list';
      if (tag === 'li') return 'listitem';
      if (tag === 'table') return 'table';
      if (tag === 'progress') return 'progressbar';
      if (tag === 'output') return 'status';
      return '';
    };
    const nameFor = (el, role) => {
      const labelledBy = clean(el.getAttribute('aria-labelledby'));
      if (labelledBy) {
        const text = labelledBy.split(/\\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((node) => clean(node.textContent)).filter(Boolean).join(' ');
        if (text) return clip(text, 160);
      }
      const ariaLabel = clean(el.getAttribute('aria-label'));
      if (ariaLabel) return clip(ariaLabel, 160);
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        const labels = el.labels ? Array.from(el.labels) : [];
        const labelText = labels.map((label) => clean(label.textContent)).filter(Boolean).join(' ');
        if (labelText) return clip(labelText, 160);
        const id = el.getAttribute('id');
        if (id) {
          const label = document.querySelector('label[for="' + escapeId(id) + '"]');
          if (label) {
            const text = clean(label.textContent);
            if (text) return clip(text, 160);
          }
        }
        const wrapping = el.closest ? el.closest('label') : null;
        if (wrapping) {
          const text = clean(wrapping.textContent);
          if (text) return clip(text, 160);
        }
      }
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'button' || type === 'submit' || type === 'reset') {
          const value = clean(el.value);
          if (value) return clip(value, 160);
        }
        if (type === 'image') {
          const alt = clean(el.getAttribute('alt'));
          if (alt) return clip(alt, 160);
        }
      }
      if (tag === 'img') {
        const alt = clean(el.getAttribute('alt'));
        if (alt) return clip(alt, 160);
      }
      if (role === 'heading' || role === 'listitem') {
        const text = clean(el.textContent);
        if (text) return clip(text, 160);
      }
      if (role === 'button' || role === 'link' || role === 'tab' || role === 'menuitem' || role === 'option' || role === 'listbox') {
        const text = clean(el.textContent);
        if (text) return clip(text, 160);
      }
      const title = clean(el.getAttribute('title'));
      if (title) return clip(title, 160);
      const placeholder = clean(el.getAttribute('placeholder'));
      if (placeholder) return clip(placeholder, 160);
      if (FIELDS.has(role)) {
        const name = clean(el.getAttribute('name'));
        if (name) return clip(name, 160);
      }
      return '';
    };
    const stateFor = (el, role) => {
      const state = {};
      if (ACTIONABLE.has(role)) {
        state.disabled = Boolean(el.disabled === true || el.getAttribute('aria-disabled') === 'true');
      } else if (el.getAttribute('aria-disabled') === 'true') {
        state.disabled = true;
      }
      if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'menuitemcheckbox' || role === 'menuitemradio') {
        const ariaChecked = el.getAttribute('aria-checked');
        if (ariaChecked === 'mixed') state.checked = 'mixed';
        else if (ariaChecked === 'true' || ariaChecked === 'false') state.checked = ariaChecked === 'true';
        else if ('checked' in el) state.checked = Boolean(el.checked);
        else state.checked = false;
      }
      for (const key of ['expanded', 'selected', 'pressed']) {
        const raw = el.getAttribute('aria-' + key);
        if (raw === 'mixed') state[key] = 'mixed';
        else if (raw === 'true' || raw === 'false') state[key] = raw === 'true';
      }
      if (FIELDS.has(role)) {
        const ariaRequired = el.getAttribute('aria-required');
        const ariaReadonly = el.getAttribute('aria-readonly');
        if (ariaRequired === 'true' || ariaRequired === 'false' || 'required' in el) {
          state.required = Boolean(el.required === true || ariaRequired === 'true');
        }
        if (ariaReadonly === 'true' || ariaReadonly === 'false' || 'readOnly' in el) {
          state.readonly = Boolean(el.readOnly === true || ariaReadonly === 'true');
        }
      }
      if (document.activeElement === el) state.focused = true;
      if (role === 'heading') {
        const tag = el.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) state.level = Number(tag[1]);
        else {
          const ariaLevel = Number(el.getAttribute('aria-level'));
          if (Number.isFinite(ariaLevel) && ariaLevel > 0) state.level = ariaLevel;
        }
      }
      return state;
    };
    const isHidden = (el) => {
      if (el.hidden || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('inert')) return true;
      try {
        const style = window.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) return true;
      } catch (_) {}
      return false;
    };
    const nodes = [];
    let totalNodes = 0;
    let refCounter = 0;
    const walk = (el, depth, inheritedHidden) => {
      if (!el || el.nodeType !== 1) return;
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (SKIP.has(tag)) return;
      if (inheritedHidden || isHidden(el)) return;
      const role = roleFor(el);
      let childDepth = depth;
      if (role) {
        totalNodes++;
        if (nodes.length < maxNodes) {
          const actionable = ACTIONABLE.has(role);
          let ref = null;
          if (actionable) {
            refCounter++;
            ref = '@e' + refCounter;
            el.setAttribute('data-mcp-ref', ref);
          }
          nodes.push({ ref, role, name: nameFor(el, role), state: stateFor(el, role), depth });
        }
        childDepth = depth + 1;
      }
      const children = el.children ? Array.from(el.children) : [];
      for (const child of children) walk(child, childDepth, false);
    };
    walk(root, 0, false);
    return {
      url: location.href,
      title: document.title || '',
      scrollY: Math.round(window.scrollY || 0),
      scrollHeight: Math.round((document.documentElement && document.documentElement.scrollHeight) || 0),
      nodes,
      totalNodes,
    };
  })()`
}

export function finalizeAriaSnapshot(args: {
  raw: RawAriaSnapshot
  sessionId: string
  width: number
  height: number
  preset: ViewportPreset
  canGoBack: boolean
  canGoForward: boolean
  maxChars: number
  maxNodes: number
}): BrowserAriaInspectResult {
  const { raw } = args
  const maxNodes = Math.max(1, Math.min(Math.floor(args.maxNodes), MAX_ARIA_MAX_NODES))
  const maxChars = Math.max(1, Math.floor(args.maxChars))
  const capped = raw.nodes.slice(0, maxNodes)
  const totalNodes = Math.max(raw.totalNodes ?? raw.nodes.length, capped.length)
  const nodeCapHit = totalNodes > capped.length

  let keep = capped.length
  let charTrimmed = false
  const build = (): BrowserAriaInspectResult => {
    const returned = Math.max(0, keep)
    const omittedNodes = Math.max(0, totalNodes - returned)
    const reasons: string[] = []
    if (nodeCapHit) reasons.push(`node cap of ${maxNodes} reached`)
    if (charTrimmed) reasons.push(`maxChars limit of ${maxChars} reached`)
    let truncation: BrowserAriaTruncation | null = null
    if (reasons.length > 0) {
      const reason: AriaTruncationReason = nodeCapHit && charTrimmed
        ? 'node_cap_and_max_chars'
        : charTrimmed
          ? 'max_chars'
          : 'node_cap'
      truncation = {
        reason,
        omittedNodes,
        note: `Truncated: ${reasons.join(' and ')}; ${omittedNodes} of ${totalNodes} accessibility nodes omitted (${returned} returned).`,
      }
    }
    return {
      sessionId: args.sessionId,
      url: raw.url || '',
      title: raw.title || '',
      mode: 'aria',
      width: args.width,
      height: args.height,
      preset: args.preset,
      scrollY: raw.scrollY ?? 0,
      scrollHeight: raw.scrollHeight ?? args.height,
      canGoBack: args.canGoBack,
      canGoForward: args.canGoForward,
      truncated: truncation !== null,
      truncation,
      aria: {
        nodeCap: maxNodes,
        maxChars,
        totalNodes,
        returnedNodes: returned,
        nodes: capped.slice(0, returned),
      },
    }
  }

  let result = build()
  while (keep > 0 && JSON.stringify(result).length > maxChars) {
    keep--
    charTrimmed = true
    result = build()
  }
  if (keep === 0 && JSON.stringify(result).length > maxChars && !charTrimmed) {
    charTrimmed = true
    result = build()
  }
  return result
}
