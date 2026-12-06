/**
 * Radia Studio — Background Service Worker (Manifest V3, Chrome 116+)
 *
 * Responsibilities:
 * - Explicit chrome.action.onClicked -> chrome.sidePanel.open() + activeTab DOM color sampling
 * - Serialized single-draft writer backed by chrome.storage.local
 * - Non-destructive resampling (first sample creates composition; subsequent samples recolor)
 * - Active tab change notifications without requiring the `tabs` permission
 */

import { executeCommand } from '../shared/engine/commands.js';
import {
  buildPaletteFromCandidates,
  createFallbackPalette,
} from '../shared/engine/palette-roles.js';
import { createDefaultScene, validateScene } from '../shared/engine/scene-graph.js';
import {
  getLastSampledTabId,
  loadDraft,
  saveDraft,
  setLastSampledTabId,
} from '../shared/storage/draft-store.js';

// In-flight serializer for draft mutations during a service worker wake-up.
// Authoritative state always lives in chrome.storage.local, never in SW globals.
let draftWriteTail = Promise.resolve();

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

async function broadcastMessage(payload) {
  try {
    await chrome.runtime.sendMessage(payload);
  } catch {
    // Expected when no side panel or studio view is currently open.
  }
}

function classifyTabUrl(url) {
  if (!url || typeof url !== 'string') {
    return { scriptable: false, hostname: 'Restricted page' };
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
    return { scriptable: false, hostname: 'Restricted page' };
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

  function parseCssColor(raw) {
    if (!raw || raw === 'transparent' || raw === 'none') return null;
    const str = String(raw).trim();

    // Standard rgb(...) / rgba(...)
    const rgbMatch = str.match(
      /^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:[,/\s]+([\d.]+%?))?\s*\)$/i
    );
    if (rgbMatch) {
      const toByte = (v) =>
        v.endsWith('%') ? Math.round((parseFloat(v) / 100) * 255) : Math.round(parseFloat(v));
      const r = Math.max(0, Math.min(255, toByte(rgbMatch[1])));
      const g = Math.max(0, Math.min(255, toByte(rgbMatch[2])));
      const b = Math.max(0, Math.min(255, toByte(rgbMatch[3])));
      let a = 1;
      if (rgbMatch[4] !== undefined) {
        a = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
      }
      if (!Number.isFinite(a) || a < 0.18) return null;
      const hex =
        '#' +
        [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
      return { hex, a };
    }

    // Modern color(srgb r g b / a)
    const srgbMatch = str.match(
      /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i
    );
    if (srgbMatch) {
      const r = Math.max(0, Math.min(255, Math.round(parseFloat(srgbMatch[1]) * 255)));
      const g = Math.max(0, Math.min(255, Math.round(parseFloat(srgbMatch[2]) * 255)));
      const b = Math.max(0, Math.min(255, Math.round(parseFloat(srgbMatch[3]) * 255)));
      let a = 1;
      if (srgbMatch[4] !== undefined) {
        a = srgbMatch[4].endsWith('%') ? parseFloat(srgbMatch[4]) / 100 : parseFloat(srgbMatch[4]);
      }
      if (!Number.isFinite(a) || a < 0.18) return null;
      const hex =
        '#' +
        [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
      return { hex, a };
    }

    return null;
  }

  function extractGradientColors(bgImage) {
    if (!bgImage || !bgImage.includes('gradient(')) return [];
    const matches = bgImage.match(/rgba?\([^)]+\)|color\(srgb[^)]+\)/gi) || [];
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

  // Always check documentElement and body first for page backdrop
  for (const rootEl of [document.documentElement, document.body]) {
    if (!rootEl) continue;
    const cs = getComputedStyle(rootEl);
    const bg = parseCssColor(cs.backgroundColor);
    if (bg) addCandidate(bg, 120, 0, 0);
    const fg = parseCssColor(cs.color);
    if (fg) addCandidate(fg, 0, 0, 25);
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
    // Focus on viewport and near-above-the-fold region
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

    // Text color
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
    if (!payload || !Array.isArray(payload.candidates) || payload.candidates.length === 0) {
      return createFallbackPalette({
        hostname: payload?.hostname || hostname,
        status: 'limited',
        lowSeparation: true,
        sampledAt: Date.now(),
      });
    }
    return buildPaletteFromCandidates(payload.candidates, {
      hostname: payload.hostname || hostname,
      sampledAt: Date.now(),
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
    const existing = await loadDraft();
    let previousScene = null;
    let nextScene;
    let undoable = false;

    if (!existing) {
      // First sample initializes the default Quiet Left Hero composition
      nextScene = createDefaultScene(palette);
    } else {
      // Subsequent samples recolor existing composition non-destructively (one undoable action)
      previousScene = existing;
      const result = executeCommand(existing, {
        type: 'apply_palette',
        palette,
      });
      nextScene = result.scene;
      undoable = result.changed;
    }

    const saved = await saveDraft(nextScene);
    await setLastSampledTabId(tab?.id ?? null);

    await broadcastMessage({
      type: 'DRAFT_UPDATED',
      scene: saved.scene,
      previousScene,
      commandType: 'apply_palette',
      undoable,
      sampledTabId: tab?.id ?? null,
      saveError: saved.ok ? null : { message: saved.error, isQuotaError: saved.isQuotaError },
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

// Notify open panel on tab switches without needing the `tabs` permission
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await broadcastMessage({
    type: 'ACTIVE_TAB_CHANGED',
    tabId,
  });
});

// Serialized message router for Side Panel (and Milestone 2 Studio)
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    try {
      if (message.type === 'GET_STATE') {
        const result = await enqueueDraftOp(async () => {
          let scene = await loadDraft();
          if (!scene) {
            scene = createDefaultScene(createFallbackPalette({ status: 'starter' }));
            await saveDraft(scene);
          }
          const lastSampledTabId = await getLastSampledTabId();
          return { ok: true, scene, lastSampledTabId };
        });
        sendResponse(result);
        return;
      }

      if (message.type === 'DISPATCH_COMMAND') {
        const result = await enqueueDraftOp(async () => {
          let current = await loadDraft();
          if (!current) {
            current = createDefaultScene(createFallbackPalette({ status: 'starter' }));
          }
          const { scene: nextScene, changed } = executeCommand(current, message.command);
          if (!changed) {
            return { ok: true, scene: current, changed: false };
          }
          const saved = await saveDraft(nextScene);
          const payload = {
            ok: saved.ok,
            scene: saved.scene,
            previousScene: current,
            changed: true,
            error: saved.ok ? null : saved.error,
            isQuotaError: Boolean(saved.isQuotaError),
          };
          await broadcastMessage({
            type: 'DRAFT_UPDATED',
            scene: saved.scene,
            commandType: message.command?.type || 'command',
            undoable: false,
            saveError: saved.ok ? null : { message: saved.error, isQuotaError: saved.isQuotaError },
          });
          return payload;
        });
        sendResponse(result);
        return;
      }

      if (message.type === 'RESTORE_SNAPSHOT') {
        const result = await enqueueDraftOp(async () => {
          const validated = validateScene(message.scene);
          const current = await loadDraft();
          validated.revision = Math.max(
            Number(validated.revision || 1),
            Number(current?.revision || 0) + 1
          );
          const saved = await saveDraft(validated);
          await broadcastMessage({
            type: 'DRAFT_UPDATED',
            scene: saved.scene,
            commandType: 'restore_snapshot',
            undoable: false,
            saveError: saved.ok ? null : { message: saved.error, isQuotaError: saved.isQuotaError },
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

  return true; // keep channel open for async sendResponse
});
