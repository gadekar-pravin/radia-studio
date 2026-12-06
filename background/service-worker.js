/**
 * Radia Studio — Background Service Worker (Manifest V3, Chrome 116+)
 *
 * Responsibilities:
 * - Explicit chrome.action.onClicked -> chrome.sidePanel.open() + activeTab DOM color sampling
 * - Self-contained CSS Color 4 DOM sampler (rgb, oklch, lab, lch, display-p3, gradients, default backdrop)
 * - Serialized single-draft writer with read/write failure protection
 * - Non-destructive resampling with session-persisted undo entry (race-safe across panel open)
 * - Window-scoped active tab change notifications without requiring the `tabs` permission
 */

import { executeCommand } from '../shared/engine/commands.js';
import {
  buildPaletteFromCandidates,
  createFallbackPalette,
} from '../shared/engine/palette-roles.js';
import { createDefaultScene, validateScene } from '../shared/engine/scene-graph.js';
import {
  getLastSampledTab,
  getPendingSampleUndo,
  getStudioTabId,
  loadDraft,
  saveDraft,
  setLastSampledTab,
  setPendingSampleUndo,
  setStudioTabId,
} from '../shared/storage/draft-store.js';

// In-flight mutex for serialized draft writes during a service worker wake-up.
let draftWriteTail = Promise.resolve();

// Held ONLY while a chrome.storage.local write is failing so subsequent edits do not
// silently discard unsaved changes by reloading an older stored snapshot.
let unsavedDraft = null;
let lastSaveError = null;

async function enqueueDraftOp(fn) {
  const prev = draftWriteTail;
  let release;
  draftWriteTail = new Promise((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function readAuthoritativeDraft(unsavedFallbackScene = null) {
  if (unsavedDraft) {
    return { ok: true, scene: unsavedDraft };
  }
  const loaded = await loadDraft();
  if (!loaded.ok) {
    return loaded;
  }
  // If the service worker restarted after a failed save, recover the higher-revision
  // unsaved scene held by the still-open UI surface instead of reverting to stale storage.
  if (unsavedFallbackScene && typeof unsavedFallbackScene === 'object') {
    const validatedFallback = validateScene(unsavedFallbackScene);
    const storedRev = Number(loaded.scene?.revision || 0);
    if (!loaded.scene || validatedFallback.revision > storedRev) {
      unsavedDraft = validatedFallback;
      if (!lastSaveError) {
        lastSaveError = {
          message: 'Previous save did not persist to browser storage.',
          isQuotaError: false,
        };
      }
      return { ok: true, scene: validatedFallback };
    }
  }
  return loaded;
}

async function persistDraft(nextScene) {
  const saved = await saveDraft(nextScene);
  if (saved.ok) {
    unsavedDraft = null;
    lastSaveError = null;
  } else {
    unsavedDraft = saved.scene;
    lastSaveError = {
      message: saved.error,
      isQuotaError: Boolean(saved.isQuotaError),
    };
  }
  return saved;
}

async function broadcastMessage(payload) {
  try {
    await chrome.runtime.sendMessage(payload);
  } catch {
    // Expected when no side panel or studio view is currently open.
  }
}

async function resolveLiveStudioTab(excludeTabId = null) {
  const studioUrl = chrome.runtime.getURL('studio/studio.html');
  const storedId = await getStudioTabId();

  // Preferred Chrome 116+ check: verify an actual studio/studio.html TAB context is open
  // (works without `tabs` permission and catches tabs navigated away or duplicated).
  if (typeof chrome.runtime.getContexts === 'function') {
    try {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['TAB'],
        documentUrls: [studioUrl],
      });
      const liveContexts = (contexts || []).filter(
        (c) => typeof c.tabId === 'number' && c.tabId >= 0 && c.tabId !== excludeTabId
      );
      if (liveContexts.length === 0) {
        if (storedId !== null) {
          await setStudioTabId(null);
        }
        return null;
      }
      const preferred =
        liveContexts.find((c) => c.tabId === storedId) || liveContexts[0];
      if (preferred.tabId !== storedId) {
        await setStudioTabId(preferred.tabId);
      }
      return {
        tabId: preferred.tabId,
        windowId: typeof preferred.windowId === 'number' ? preferred.windowId : null,
      };
    } catch (err) {
      console.warn('[Radia] runtime.getContexts failed, falling back to tabs.get:', err);
    }
  }

  // Fallback when getContexts is unavailable
  if (typeof storedId !== 'number' || storedId === excludeTabId) {
    return null;
  }
  try {
    const tab = await chrome.tabs.get(storedId);
    if (tab && typeof tab.id === 'number') {
      return { tabId: tab.id, windowId: tab.windowId ?? null };
    }
  } catch {
    // Tab was closed while worker was inactive or before onRemoved fired.
  }
  await setStudioTabId(null);
  return null;
}

async function openOrFocusStudioTab() {
  const live = await resolveLiveStudioTab();
  if (live) {
    try {
      await chrome.tabs.update(live.tabId, { active: true });
      if (typeof live.windowId === 'number') {
        await chrome.windows.update(live.windowId, { focused: true });
      }
      await broadcastMessage({
        type: 'STUDIO_STATUS_CHANGED',
        studioOpen: true,
        studioTabId: live.tabId,
      });
      return { ok: true, focused: true, studioTabId: live.tabId };
    } catch {
      // Tab disappeared right as we attempted to focus it; fall through to create a new one.
      await setStudioTabId(null);
    }
  }

  const studioUrl = chrome.runtime.getURL('studio/studio.html');
  const created = await chrome.tabs.create({ url: studioUrl, active: true });
  const newTabId = typeof created?.id === 'number' ? created.id : null;
  await setStudioTabId(newTabId);
  await broadcastMessage({
    type: 'STUDIO_STATUS_CHANGED',
    studioOpen: Boolean(newTabId),
    studioTabId: newTabId,
  });
  return { ok: true, focused: false, studioTabId: newTabId };
}

function classifyTabUrl(url) {
  if (!url || typeof url !== 'string') {
    // When tab.url is omitted, let executeScript attempt injection and rely on its catch fallback
    return { scriptable: true, hostname: '' };
  }
  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol;
    const host = parsed.hostname || '';
    if (protocol !== 'http:' && protocol !== 'https:') {
      return {
        scriptable: false,
        hostname: `${protocol.replace(':', '')} page`,
      };
    }
    if (
      host === 'chromewebstore.google.com' ||
      (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore'))
    ) {
      return { scriptable: false, hostname: 'Chrome Web Store' };
    }
    return { scriptable: true, hostname: host.replace(/^www\./, '') };
  } catch {
    return { scriptable: false, hostname: '' };
  }
}

/**
 * Self-contained DOM color sampler injected via chrome.scripting.executeScript.
 * MUST NOT reference any external imports or outer closure variables.
 */
function samplePageColors() {
  const MAX_NODES = 300;
  const vw = Math.max(window.innerWidth || 1280, 320);
  const vh = Math.max(window.innerHeight || 800, 320);

  // Tiny 1x1 canvas fallback resolves ALL browser-supported CSS Color 4 spaces:
  // oklch(), oklab(), lab(), lch(), color(display-p3 ...), color-mix(), hsl(), etc.
  let probeCtx = null;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
  } catch {
    probeCtx = null;
  }

  const colorCache = new Map();

  function toHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  }

  function parseCssColor(raw) {
    if (!raw || raw === 'transparent' || raw === 'none') return null;
    const str = String(raw).trim();
    if (!str || str === 'rgba(0, 0, 0, 0)') return null;
    if (colorCache.has(str)) return colorCache.get(str);

    let parsed = null;

    // Fast path for standard rgb(...) / rgba(...)
    const rgbMatch = str.match(
      /^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:[,/\s]+([\d.]+%?))?\s*\)$/i
    );
    if (rgbMatch) {
      const toByte = (v) =>
        v.endsWith('%') ? Math.round((parseFloat(v) / 100) * 255) : Math.round(parseFloat(v));
      const r = toByte(rgbMatch[1]);
      const g = toByte(rgbMatch[2]);
      const b = toByte(rgbMatch[3]);
      let a = 1;
      if (rgbMatch[4] !== undefined) {
        a = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
      }
      if (Number.isFinite(a) && a >= 0.18) {
        parsed = { hex: toHex(r, g, b), a };
      }
    } else if (probeCtx) {
      // Browser-native CSS Color 4 resolution (oklch, oklab, lab, lch, display-p3, srgb, hsl, etc.)
      try {
        probeCtx.clearRect(0, 0, 1, 1);
        probeCtx.fillStyle = 'rgba(0, 0, 0, 0)';
        probeCtx.fillStyle = str;
        probeCtx.fillRect(0, 0, 1, 1);
        const data = probeCtx.getImageData(0, 0, 1, 1).data;
        const a = data[3] / 255;
        if (a >= 0.18) {
          parsed = { hex: toHex(data[0], data[1], data[2]), a };
        }
      } catch {
        parsed = null;
      }
    }

    colorCache.set(str, parsed);
    return parsed;
  }

  function extractGradientColors(bgImage) {
    if (!bgImage || !bgImage.includes('gradient(')) return [];
    const matches =
      bgImage.match(
        /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]+\)/gi
      ) || [];
    const results = [];
    for (let i = 0; i < Math.min(matches.length, 3); i++) {
      const parsed = parseCssColor(matches[i]);
      if (parsed) results.push(parsed);
    }
    return results;
  }

  const totals = new Map();
  function addCandidate(parsed, surfaceW, accentW, textW) {
    if (!parsed) return;
    const prev = totals.get(parsed.hex) || {
      hex: parsed.hex,
      surfaceWeight: 0,
      accentWeight: 0,
      textWeight: 0,
    };
    prev.surfaceWeight += surfaceW * parsed.a;
    prev.accentWeight += accentW * parsed.a;
    prev.textWeight += textW * parsed.a;
    totals.set(parsed.hex, prev);
  }

  const SKIP_TEXT_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

  function hasDirectVisibleText(el) {
    if (!el) return false;
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  function hasVisibleTextForColor(el, expectedColor) {
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (type === 'submit' || type === 'button' || type === 'reset') {
        return typeof el.value === 'string' && el.value.trim().length > 0;
      }
      return false;
    }
    if (hasDirectVisibleText(el)) return true;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const pTag = parent.tagName ? parent.tagName.toUpperCase() : '';
      if (SKIP_TEXT_PARENTS.has(pTag)) continue;
      if (parent === el) return true;
      const pcs = getComputedStyle(parent);
      if (pcs.display === 'none' || pcs.visibility === 'hidden' || parseFloat(pcs.opacity) < 0.15) {
        continue;
      }
      if (pcs.color === expectedColor) return true;
    }
    return false;
  }

  // Always check documentElement and body first for page backdrop;
  // only sample body text color when body has its own direct non-whitespace text.
  let rootBgFound = false;
  for (const rootEl of [document.documentElement, document.body]) {
    if (!rootEl) continue;
    const cs = getComputedStyle(rootEl);
    const bg = parseCssColor(cs.backgroundColor);
    if (bg) {
      addCandidate(bg, 120, 0, 0);
      rootBgFound = true;
    }
  }
  if (document.body && hasDirectVisibleText(document.body)) {
    const fg = parseCssColor(getComputedStyle(document.body).color);
    if (fg) addCandidate(fg, 0, 0, 12);
  }

  // If neither <html> nor <body> sets an opaque background, sample the browser's actual canvas color
  if (!rootBgFound) {
    const rootScheme = document.documentElement
      ? (getComputedStyle(document.documentElement).colorScheme || '').toLowerCase()
      : '';
    const schemeTokens = rootScheme.split(/\s+/).filter(Boolean);
    const hasDark = schemeTokens.includes('dark');
    const hasLight = schemeTokens.includes('light');
    const prefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDarkCanvas = hasDark && (!hasLight || prefersDark);
    addCandidate({ hex: isDarkCanvas ? '#121212' : '#FFFFFF', a: 1 }, 120, 0, 0);
  }

  // Gather prioritized visible elements bounded to MAX_NODES
  const prioritySelectors = [
    'header, nav, main, [role="banner"], [role="main"]',
    'button, a[href], [role="button"], input[type="submit"], [class*="btn"], [class*="cta"], [class*="badge"], [class*="pill"]',
    'h1, h2, h3, section, article, aside, footer, svg path, svg rect, svg circle',
  ];

  const seen = new Set();
  const nodes = [];

  for (const selector of prioritySelectors) {
    if (nodes.length >= MAX_NODES) break;
    const matched = document.querySelectorAll(selector);
    for (const el of matched) {
      if (nodes.length >= MAX_NODES) break;
      if (seen.has(el)) continue;
      seen.add(el);
      nodes.push(el);
    }
  }

  // Fill remaining budget from general visible elements if page has few semantic tags
  if (nodes.length < 120 && document.body) {
    const all = document.body.querySelectorAll('div, span, p');
    const step = Math.max(1, Math.floor(all.length / 120));
    for (let i = 0; i < all.length && nodes.length < MAX_NODES; i += step) {
      const el = all[i];
      if (!seen.has(el)) {
        seen.add(el);
        nodes.push(el);
      }
    }
  }

  const interactiveTags = new Set(['BUTTON', 'A', 'INPUT']);
  const headingTags = new Set(['H1', 'H2', 'H3']);

  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (rect.bottom < -100 || rect.top > vh * 2.2) continue;

    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.15) {
      continue;
    }

    const visibleW = Math.min(rect.width, vw);
    const visibleH = Math.min(rect.height, vh);
    const areaNorm = Math.min(1, (visibleW * visibleH) / (vw * vh));
    const inFoldBoost = rect.top < vh ? 1.5 : 0.7;

    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    const role = (el.getAttribute && el.getAttribute('role')) || '';
    const className = typeof el.className === 'string' ? el.className.toLowerCase() : '';
    const isInteractive =
      interactiveTags.has(tag) ||
      role === 'button' ||
      /\b(btn|button|cta|primary|accent|badge|pill|tag)\b/.test(className);
    const isHeading = headingTags.has(tag);
    const isSvgShape = tag === 'PATH' || tag === 'RECT' || tag === 'CIRCLE' || tag === 'POLYGON';

    // Background color
    const bg = parseCssColor(cs.backgroundColor);
    if (bg) {
      if (isInteractive) {
        addCandidate(bg, areaNorm * 10, (14 + areaNorm * 40) * inFoldBoost, 0);
      } else {
        addCandidate(bg, (8 + areaNorm * 95) * inFoldBoost, areaNorm * 4, 0);
      }
    }

    // CSS Gradient stops on buttons/headers/heroes
    if (cs.backgroundImage && cs.backgroundImage.includes('gradient(')) {
      const stops = extractGradientColors(cs.backgroundImage);
      for (const stop of stops) {
        if (isInteractive) {
          addCandidate(stop, 4, 16 * inFoldBoost, 0);
        } else {
          addCandidate(stop, 18 * areaNorm * inFoldBoost, 10 * inFoldBoost, 0);
        }
      }
    }

    // Borders on buttons/cards/accents
    const borderW = parseFloat(cs.borderTopWidth) || 0;
    if (borderW >= 1) {
      const borderCol = parseCssColor(cs.borderTopColor);
      if (borderCol) {
        addCandidate(borderCol, 0, (isInteractive ? 8 : 3) * inFoldBoost, 0);
      }
    }

    // Text color (only when this element actually renders visible text in this color)
    if (hasVisibleTextForColor(el, cs.color)) {
      const textCol = parseCssColor(cs.color);
      if (textCol) {
        if (isInteractive) {
          addCandidate(textCol, 0, 5 * inFoldBoost, 6);
        } else if (isHeading) {
          addCandidate(textCol, 0, 6 * inFoldBoost, 14 * inFoldBoost);
        } else {
          addCandidate(textCol, 0, 0, 3 * inFoldBoost);
        }
      }
    }

    // Inline SVG fills / strokes
    if (isSvgShape) {
      const fill = parseCssColor(cs.fill);
      if (fill) addCandidate(fill, 0, 9 * inFoldBoost, 0);
      const stroke = parseCssColor(cs.stroke);
      if (stroke) addCandidate(stroke, 0, 7 * inFoldBoost, 0);
    }
  }

  return {
    hostname: (location.hostname || '').replace(/^www\./, ''),
    candidates: Array.from(totals.values()),
  };
}

async function sampleTabToPalette(tab) {
  const { scriptable, hostname } = classifyTabUrl(tab?.url);

  if (!scriptable || !tab?.id) {
    return createFallbackPalette({
      hostname,
      status: 'restricted',
      sampledAt: Date.now(),
    });
  }

  try {
    const injectionResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: samplePageColors,
    });
    const payload = injectionResults?.[0]?.result;
    const sourceTabId = typeof tab?.id === 'number' ? tab.id : null;
    const sourceWindowId = typeof tab?.windowId === 'number' ? tab.windowId : null;
    if (!payload || !Array.isArray(payload.candidates) || payload.candidates.length === 0) {
      return createFallbackPalette({
        hostname: payload?.hostname || hostname,
        status: 'fallback',
        lowSeparation: false,
        sampledAt: Date.now(),
        tabId: sourceTabId,
        windowId: sourceWindowId,
      });
    }
    return buildPaletteFromCandidates(payload.candidates, {
      hostname: payload.hostname || hostname,
      sampledAt: Date.now(),
      tabId: sourceTabId,
      windowId: sourceWindowId,
    });
  } catch (err) {
    console.warn('[Radia] executeScript unavailable on tab, using fallback:', err?.message || err);
    return createFallbackPalette({
      hostname,
      status: 'restricted',
      sampledAt: Date.now(),
    });
  }
}

async function handleToolbarSample(tab) {
  const palette = await sampleTabToPalette(tab);

  await enqueueDraftOp(async () => {
    const loaded = await readAuthoritativeDraft();
    if (!loaded.ok) {
      await broadcastMessage({
        type: 'DRAFT_UPDATED',
        scene: null,
        saveError: { message: `Storage read failed: ${loaded.error}`, isQuotaError: false },
      });
      return;
    }

    const existing = loaded.scene;
    let nextScene;
    let pendingSampleUndo = null;

    if (!existing) {
      // First real sample creates the initial composition (not undoable to an unchosen starter)
      nextScene = createDefaultScene(palette);
    } else {
      // Subsequent samples recolor existing composition non-destructively (one undoable action)
      const result = executeCommand(existing, {
        type: 'apply_palette',
        palette,
      });
      nextScene = result.scene;
      if (result.changed) {
        pendingSampleUndo = {
          targetRevision: nextScene.revision,
          previousScene: existing,
        };
      }
    }

    const saved = await persistDraft(nextScene);
    const sampledTab = {
      tabId: tab?.id ?? null,
      windowId: tab?.windowId ?? null,
    };
    await setLastSampledTab(sampledTab);
    await setPendingSampleUndo(pendingSampleUndo);

    await broadcastMessage({
      type: 'DRAFT_UPDATED',
      scene: saved.scene,
      commandType: 'apply_palette',
      pendingSampleUndo,
      sampledTab,
      saveError: lastSaveError,
    });
  });
}

// Explicit action click handler (no openPanelOnActionClick: true) so activeTab is granted
// AND chrome.sidePanel.open() executes immediately inside the user gesture.
chrome.action.onClicked.addListener(async (tab) => {
  const openPromise = chrome.sidePanel.open({ windowId: tab.windowId });
  try {
    await openPromise;
  } catch (err) {
    console.error('[Radia] Failed to open side panel:', err);
  }
  await handleToolbarSample(tab);
});

// Notify open panel on tab switches scoped by windowId (no `tabs` permission required)
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await broadcastMessage({
    type: 'ACTIVE_TAB_CHANGED',
    tabId,
    windowId,
  });
});

// Clear or reassign tracked Studio tab ownership whenever a tab closes
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const studioTabId = await getStudioTabId();
  if (studioTabId !== null && studioTabId === tabId) {
    await setStudioTabId(null);
    const remaining = await resolveLiveStudioTab(tabId);
    await broadcastMessage({
      type: 'STUDIO_STATUS_CHANGED',
      studioOpen: Boolean(remaining),
      studioTabId: remaining?.tabId ?? null,
    });
  }
});

// Serialized message router for Side Panel and Full-Page Studio
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    try {
      if (message.type === 'STUDIO_UNLOADING') {
        const closingTabId = typeof sender?.tab?.id === 'number' ? sender.tab.id : null;
        const remaining = await resolveLiveStudioTab(closingTabId);
        if (!remaining) {
          await setStudioTabId(null);
        }
        await broadcastMessage({
          type: 'STUDIO_STATUS_CHANGED',
          studioOpen: Boolean(remaining),
          studioTabId: remaining?.tabId ?? null,
        });
        sendResponse({ ok: true, studioOpen: Boolean(remaining) });
        return;
      }

      if (message.type === 'OPEN_OR_FOCUS_STUDIO') {
        const result = await enqueueDraftOp(async () => openOrFocusStudioTab());
        sendResponse(result);
        return;
      }

      if (message.type === 'GET_STATE') {
        const result = await enqueueDraftOp(async () => {
          const loaded = await readAuthoritativeDraft(message.unsavedFallbackScene || null);
          const lastSampledTab = await getLastSampledTab();
          const pendingSampleUndo = await getPendingSampleUndo();

          // If Studio itself is requesting state (e.g. after reload or direct open),
          // register its tab ID as the tracked Studio tab.
          if (message.surface === 'studio' && typeof sender?.tab?.id === 'number') {
            const prevStudioId = await getStudioTabId();
            if (prevStudioId !== sender.tab.id) {
              await setStudioTabId(sender.tab.id);
              await broadcastMessage({
                type: 'STUDIO_STATUS_CHANGED',
                studioOpen: true,
                studioTabId: sender.tab.id,
              });
            }
          }

          const liveStudio = await resolveLiveStudioTab();

          if (!loaded.ok) {
            return {
              ok: false,
              scene: createDefaultScene(createFallbackPalette({ status: 'starter' })),
              lastSampledTab,
              pendingSampleUndo: null,
              studioOpen: Boolean(liveStudio),
              studioTabId: liveStudio?.tabId ?? null,
              saveError: { message: `Storage read failed: ${loaded.error}`, isQuotaError: false },
            };
          }

          // Do NOT persist an unchosen bootstrap starter to chrome.storage.local so the
          // user's first toolbar sample is never mistaken for a subsequent recolor.
          const scene =
            loaded.scene || createDefaultScene(createFallbackPalette({ status: 'starter' }));

          return {
            ok: true,
            scene,
            lastSampledTab,
            pendingSampleUndo,
            studioOpen: Boolean(liveStudio),
            studioTabId: liveStudio?.tabId ?? null,
            saveError: lastSaveError,
          };
        });
        sendResponse(result);
        return;
      }

      if (message.type === 'DISPATCH_COMMAND') {
        const result = await enqueueDraftOp(async () => {
          const loaded = await readAuthoritativeDraft(message.unsavedFallbackScene || null);
          if (!loaded.ok) {
            return {
              ok: false,
              scene: null,
              changed: false,
              error: `Storage read failed: ${loaded.error}`,
              isQuotaError: false,
            };
          }

          const current =
            loaded.scene || createDefaultScene(createFallbackPalette({ status: 'starter' }));
          const { scene: nextScene, changed } = executeCommand(current, message.command);
          if (!changed) {
            return { ok: true, scene: current, changed: false, saveError: lastSaveError };
          }

          const saved = await persistDraft(nextScene);
          await setPendingSampleUndo(null);

          await broadcastMessage({
            type: 'DRAFT_UPDATED',
            scene: saved.scene,
            commandType: message.command?.type || 'command',
            originClientId: message.clientId || null,
            pendingSampleUndo: null,
            saveError: lastSaveError,
          });

          return {
            ok: saved.ok,
            scene: saved.scene,
            previousScene: current,
            changed: true,
            error: saved.ok ? null : saved.error,
            isQuotaError: Boolean(saved.isQuotaError),
          };
        });
        sendResponse(result);
        return;
      }

      if (message.type === 'RESTORE_SNAPSHOT') {
        const result = await enqueueDraftOp(async () => {
          const loaded = await readAuthoritativeDraft(message.unsavedFallbackScene || null);
          if (!loaded.ok) {
            return {
              ok: false,
              scene: null,
              error: `Storage read failed: ${loaded.error}`,
              isQuotaError: false,
            };
          }

          // Reject stale cross-surface Undo/Redo so one surface can never overwrite newer edits from another surface
          if (
            typeof message.baseRevision === 'number' &&
            loaded.scene &&
            loaded.scene.revision !== message.baseRevision
          ) {
            return {
              ok: false,
              stale: true,
              scene: loaded.scene,
              saveError: lastSaveError,
              error: 'Draft was updated on another surface',
            };
          }

          const validated = validateScene(message.scene);
          validated.revision = Math.max(
            Number(validated.revision || 1),
            Number(loaded.scene?.revision || 0) + 1
          );
          const saved = await persistDraft(validated);
          await setPendingSampleUndo(null);
          const restoredSrc = saved.scene.palette?.source;
          const restoredTab =
            typeof restoredSrc?.tabId === 'number'
              ? { tabId: restoredSrc.tabId, windowId: restoredSrc.windowId ?? null }
              : null;
          await setLastSampledTab(restoredTab);

          await broadcastMessage({
            type: 'DRAFT_UPDATED',
            scene: saved.scene,
            commandType: 'restore_snapshot',
            originClientId: message.clientId || null,
            pendingSampleUndo: null,
            sampledTab: restoredTab,
            saveError: lastSaveError,
          });

          return {
            ok: saved.ok,
            scene: saved.scene,
            error: saved.ok ? null : saved.error,
            isQuotaError: Boolean(saved.isQuotaError),
          };
        });
        sendResponse(result);
        return;
      }

      sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
    } catch (err) {
      console.error('[Radia] Message handler error:', err);
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();

  return true;
});
