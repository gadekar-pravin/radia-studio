/**
 * Radia Studio — Side Panel Controller (Instant Header Producer + Studio Handoff)
 */

import { LOTUS_PRESETS } from '../shared/engine/lotus.js';
import {
  STARTER_PALETTES,
  createFallbackPalette,
  pickReadableTextColor,
} from '../shared/engine/palette-roles.js';
import { renderSceneToCanvas } from '../shared/engine/renderer.js';
import { createHistoryManager } from '../shared/engine/scene-graph.js';
import { serializeSceneToCss, serializeSceneToSvg } from '../shared/engine/svg-exporter.js';

const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `sidepanel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const ROLE_LABELS = [
  { key: 'bg', label: 'Background' },
  { key: 'accent', label: 'Accent' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'ink', label: 'Ink' },
];

const state = {
  scene: null,
  activeRole: 'accent',
  showHeadline: true,
  studioOpen: false,
  currentWindowId: null,
  lastSampledTab: null,
  activeTabId: null,
  consumedUndoRevision: null,
  renderedSwatchesKey: '',
  history: createHistoryManager(50),
  historyInFlight: false,
  hasUnsavedError: false,
  copyTimer: null,
  lastCopyAnnouncement: '',
};

const els = {
  sourceBadge: document.getElementById('source-badge'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  saveErrorBanner: document.getElementById('save-error-banner'),
  saveErrorText: document.getElementById('save-error-text'),
  tabSwitchBanner: document.getElementById('tab-switch-banner'),
  tabSwitchText: document.getElementById('tab-switch-text'),
  lowSepBanner: document.getElementById('low-sep-banner'),
  btnUseStarter: document.getElementById('btn-use-starter'),
  previewStage: document.getElementById('preview-stage'),
  previewCanvas: document.getElementById('preview-canvas'),
  headlineOverlay: document.getElementById('headline-overlay'),
  btnToggleHeadline: document.getElementById('btn-toggle-headline'),
  btnCopyCss: document.getElementById('btn-copy-css'),
  copyStatus: document.getElementById('copy-status'),
  btnDownloadSvg: document.getElementById('btn-download-svg'),
  btnOpenStudio: document.getElementById('btn-open-studio'),
  studioBtnLabel: document.getElementById('studio-btn-label'),
  studioOpenDot: document.getElementById('studio-open-dot'),
  presetList: document.getElementById('preset-list'),
  btnSwapBgAccent: document.getElementById('btn-swap-bg-accent'),
  rolesGrid: document.getElementById('roles-grid'),
  swatchesCaption: document.getElementById('swatches-caption'),
  swatchesList: document.getElementById('swatches-list'),
  startersList: document.getElementById('starters-list'),
  liveStatus: document.getElementById('live-status'),
};

// Persistent DOM references for static control groups so keyboard focus is never dropped on render
const presetButtons = new Map();
const roleControls = new Map();
const swatchButtons = new Map();

function announce(text) {
  els.liveStatus.textContent = '';
  requestAnimationFrame(() => {
    els.liveStatus.textContent = text;
  });
}

function showSaveError(err) {
  if (!err) {
    state.hasUnsavedError = false;
    els.saveErrorBanner.hidden = true;
    els.saveErrorText.textContent = '';
    return;
  }
  state.hasUnsavedError = true;
  els.saveErrorBanner.hidden = false;
  els.saveErrorText.textContent = err.isQuotaError
    ? 'Save failed — browser storage quota reached. Export your SVG/CSS now.'
    : `Save failed: ${err.message || 'Could not persist draft.'}`;
}

function triggerRevealAnimation() {
  els.previewStage.classList.remove('is-revealing');
  void els.previewStage.offsetWidth;
  els.previewStage.classList.add('is-revealing');
}

function formatSourceBadge(palette) {
  const src = palette?.source || {};
  const host = src.hostname;
  switch (src.status) {
    case 'restricted':
      return host
        ? `Starter palette · ${host} (restricted)`
        : 'Starter palette · restricted page';
    case 'fallback':
      return host
        ? `Starter palette · ${host} (no DOM colors found)`
        : 'Starter palette · no DOM colors found';
    case 'limited':
      return host ? `Page colors · ${host} (limited)` : 'Page colors (limited)';
    case 'sampled':
      return host ? `Page colors · ${host}` : 'Page colors';
    default:
      return host ? `Starter palette · ${host}` : 'Starter palette';
  }
}

function maybeConsumePendingUndo(pending, currentScene) {
  if (
    !pending ||
    !pending.previousScene ||
    !currentScene ||
    pending.targetRevision !== currentScene.revision
  ) {
    return;
  }
  if (state.consumedUndoRevision === pending.targetRevision) return;
  state.history.push(pending.previousScene);
  state.consumedUndoRevision = pending.targetRevision;
}

function updateTabSwitchBanner() {
  const src = state.scene?.palette?.source;
  const isTabDerived =
    src?.status === 'sampled' || src?.status === 'limited' || src?.status === 'fallback';
  const sampledTabId =
    typeof src?.tabId === 'number' ? src.tabId : (state.lastSampledTab?.tabId ?? null);
  const switchedAway =
    isTabDerived &&
    sampledTabId !== null &&
    state.activeTabId !== null &&
    state.activeTabId !== sampledTabId;

  if (switchedAway && src?.hostname) {
    els.tabSwitchBanner.hidden = false;
    els.tabSwitchText.textContent = `Showing colors from ${src.hostname} — Click the Radia Studio toolbar icon to sample this tab.`;
  } else {
    els.tabSwitchBanner.hidden = true;
    els.tabSwitchText.textContent = '';
  }
}

/**
 * Builds static preset, role, and starter-palette buttons once so re-renders mutate
 * attributes in place without destroying focused DOM elements.
 */
function buildStaticControls() {
  // Layout Presets
  els.presetList.innerHTML = '';
  for (const preset of LOTUS_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-pill';
    btn.textContent = preset.name;
    btn.dataset.presetId = preset.id;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      dispatchCommand({ type: 'apply_preset', presetId: preset.id }, { animate: true });
    });
    els.presetList.appendChild(btn);
    presetButtons.set(preset.id, btn);
  }

  // Semantic Roles
  els.rolesGrid.innerHTML = '';
  for (const { key, label } of ROLE_LABELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'role-chip';
    btn.dataset.role = key;
    btn.setAttribute('aria-pressed', 'false');

    const dot = document.createElement('span');
    dot.className = 'role-dot';
    const meta = document.createElement('span');
    meta.className = 'role-meta';
    const nameEl = document.createElement('span');
    nameEl.className = 'role-name';
    nameEl.textContent = label;
    const hexEl = document.createElement('span');
    hexEl.className = 'role-hex';

    meta.append(nameEl, hexEl);
    btn.append(dot, meta);
    btn.addEventListener('click', () => {
      state.activeRole = key;
      renderAll();
    });
    els.rolesGrid.appendChild(btn);
    roleControls.set(key, { btn, dot, hexEl });
  }

  // Curated Starter Palettes
  els.startersList.innerHTML = '';
  for (const starter of STARTER_PALETTES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'starter-btn';
    const nameEl = document.createElement('span');
    nameEl.className = 'starter-name';
    nameEl.textContent = starter.name;
    const dotsWrap = document.createElement('span');
    dotsWrap.className = 'starter-dots';
    dotsWrap.setAttribute('aria-hidden', 'true');
    for (const c of starter.swatches) {
      const dot = document.createElement('span');
      dot.className = 'starter-dot';
      dot.style.backgroundColor = c;
      dotsWrap.appendChild(dot);
    }
    btn.append(nameEl, dotsWrap);
    btn.addEventListener('click', () => {
      const nextPalette = createFallbackPalette({
        hostname: starter.name,
        status: 'starter',
        presetId: starter.id,
        lowSeparation: false,
      });
      dispatchCommand({ type: 'apply_palette', palette: nextPalette }, { animate: true });
    });
    els.startersList.appendChild(btn);
  }
}

function renderSwatches(palette) {
  const count = palette.swatches.length;
  const isRealSample =
    palette.source?.status === 'sampled' || palette.source?.status === 'limited';
  els.swatchesCaption.textContent = isRealSample
    ? `Sampled swatches (${count})`
    : `Starter swatches (${count})`;

  const swatchesKey = palette.swatches.join(',');
  const currentRoleHex = palette.roles[state.activeRole];

  if (swatchesKey !== state.renderedSwatchesKey) {
    const focusedSwatch =
      document.activeElement instanceof HTMLElement &&
      els.swatchesList.contains(document.activeElement)
        ? document.activeElement.dataset.swatch || null
        : null;

    els.swatchesList.innerHTML = '';
    swatchButtons.clear();

    for (const hex of palette.swatches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.dataset.swatch = hex;

      const chip = document.createElement('span');
      chip.className = 'swatch-chip';
      chip.style.backgroundColor = hex;
      const hexSpan = document.createElement('span');
      hexSpan.className = 'swatch-hex';
      hexSpan.textContent = hex;

      btn.append(chip, hexSpan);
      btn.addEventListener('click', () => {
        dispatchCommand({
          type: 'set_palette_role',
          role: state.activeRole,
          color: hex,
        });
      });

      els.swatchesList.appendChild(btn);
      swatchButtons.set(hex, btn);
    }

    state.renderedSwatchesKey = swatchesKey;
    if (focusedSwatch && swatchButtons.has(focusedSwatch)) {
      swatchButtons.get(focusedSwatch).focus({ preventScroll: true });
    }
  }

  // Update active highlight & accessible label in place without replacing nodes
  for (const [hex, btn] of swatchButtons.entries()) {
    btn.classList.toggle('is-active-role-color', hex === currentRoleHex);
    btn.setAttribute('aria-label', `Assign ${hex} to ${state.activeRole}`);
  }
}

function updateStudioButton() {
  if (state.studioOpen) {
    els.btnOpenStudio.setAttribute('data-studio-open', '');
    els.studioBtnLabel.textContent = 'Focus Studio';
    els.studioOpenDot.hidden = false;
  } else {
    els.btnOpenStudio.removeAttribute('data-studio-open');
    els.studioBtnLabel.textContent = 'Edit in Studio';
    els.studioOpenDot.hidden = true;
  }
}

function renderAll({ animate = false } = {}) {
  if (!state.scene) return;
  const scene = state.scene;
  const palette = scene.palette;

  // Source badge & banners
  els.sourceBadge.textContent = formatSourceBadge(palette);
  els.lowSepBanner.hidden = !palette.source?.lowSeparation;
  updateTabSwitchBanner();
  updateStudioButton();

  // Undo / Redo buttons
  els.btnUndo.disabled = !state.history.canUndo();
  els.btnRedo.disabled = !state.history.canRedo();

  // Canvas preview
  renderSceneToCanvas(els.previewCanvas, scene);
  if (animate) triggerRevealAnimation();

  // Headline overlay colors (contrast-checked against scene bg/accent)
  const bg = palette.roles.bg;
  const accent = palette.roles.accent;
  els.headlineOverlay.style.setProperty('--preview-fg', pickReadableTextColor(bg));
  els.headlineOverlay.style.setProperty('--preview-cta-bg', accent);
  els.headlineOverlay.style.setProperty('--preview-cta-fg', pickReadableTextColor(accent));
  els.headlineOverlay.classList.toggle('is-hidden', !state.showHeadline);
  els.btnToggleHeadline.setAttribute('aria-pressed', String(state.showHeadline));

  // Update layout preset buttons in place
  for (const [presetId, btn] of presetButtons.entries()) {
    btn.setAttribute('aria-pressed', String(scene.presetId === presetId));
  }

  // Update semantic role chips in place
  for (const [key, { btn, dot, hexEl }] of roleControls.entries()) {
    const hex = palette.roles[key];
    btn.setAttribute('aria-pressed', String(state.activeRole === key));
    dot.style.backgroundColor = hex;
    hexEl.textContent = hex;
  }

  // Update swatches (in-place when unchanged)
  renderSwatches(palette);
}

async function dispatchCommand(command, { animate = false } = {}) {
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'DISPATCH_COMMAND',
      command,
      clientId: CLIENT_ID,
      unsavedFallbackScene: state.hasUnsavedError ? state.scene : null,
    });
    if (!res) return;
    if (res.changed && res.previousScene) {
      state.history.push(res.previousScene);
    }
    if (res.scene) {
      state.scene = res.scene;
    }
    showSaveError(
      res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
    );
    renderAll({ animate });
  } catch (err) {
    console.error('[Radia] Dispatch command failed:', err);
  }
}

async function handleUndo() {
  if (state.historyInFlight) return;
  const candidate = state.history.peekUndo();
  if (!candidate) return;
  const outgoing = state.scene;
  state.historyInFlight = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'RESTORE_SNAPSHOT',
      scene: candidate,
      baseRevision: outgoing?.revision,
      clientId: CLIENT_ID,
      unsavedFallbackScene: state.hasUnsavedError ? outgoing : null,
    });
    if (res?.stale) {
      state.history.clear();
      if (res.scene) state.scene = res.scene;
      showSaveError(res.saveError || null);
      renderAll();
      return;
    }
    if (res?.scene) {
      state.history.undo(outgoing);
      state.scene = res.scene;
      showSaveError(
        res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
      );
      renderAll();
      announce('Undid last change');
    } else if (res && !res.ok) {
      showSaveError({ message: res.error, isQuotaError: res.isQuotaError });
    }
  } catch (err) {
    console.error('[Radia] Undo failed:', err);
  } finally {
    state.historyInFlight = false;
  }
}

async function handleRedo() {
  if (state.historyInFlight) return;
  const candidate = state.history.peekRedo();
  if (!candidate) return;
  const outgoing = state.scene;
  state.historyInFlight = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'RESTORE_SNAPSHOT',
      scene: candidate,
      baseRevision: outgoing?.revision,
      clientId: CLIENT_ID,
      unsavedFallbackScene: state.hasUnsavedError ? outgoing : null,
    });
    if (res?.stale) {
      state.history.clear();
      if (res.scene) state.scene = res.scene;
      showSaveError(res.saveError || null);
      renderAll();
      return;
    }
    if (res?.scene) {
      state.history.redo(outgoing);
      state.scene = res.scene;
      showSaveError(
        res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
      );
      renderAll();
      announce('Redid change');
    } else if (res && !res.ok) {
      showSaveError({ message: res.error, isQuotaError: res.isQuotaError });
    }
  } catch (err) {
    console.error('[Radia] Redo failed:', err);
  } finally {
    state.historyInFlight = false;
  }
}

async function handleOpenOrFocusStudio() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'OPEN_OR_FOCUS_STUDIO' });
    if (res?.ok) {
      state.studioOpen = Boolean(res.studioTabId);
      updateStudioButton();
      announce(res.focused ? 'Focused open Studio tab' : 'Opened Radia Studio');
    }
  } catch (err) {
    console.error('[Radia] Open Studio failed:', err);
  }
}

function legacyCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function reportCopyResult(ok) {
  const btn = els.btnCopyCss;
  const tip = els.copyStatus;
  const labelEl = btn.querySelector('.btn-label');

  clearTimeout(state.copyTimer);
  btn.removeAttribute('data-copied');
  btn.removeAttribute('data-failed');

  let message = ok ? 'Copied CSS' : 'Copy failed';
  if (message === state.lastCopyAnnouncement) {
    message += '\u00A0';
  }
  state.lastCopyAnnouncement = message;

  tip.textContent = '';
  void btn.offsetWidth;
  btn.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  if (labelEl) {
    labelEl.textContent = ok ? 'Copied CSS' : 'Copy failed';
  }
  requestAnimationFrame(() => {
    tip.textContent = message;
  });

  state.copyTimer = setTimeout(() => {
    btn.removeAttribute('data-copied');
    btn.removeAttribute('data-failed');
    if (labelEl) labelEl.textContent = 'Copy CSS';
    tip.textContent = '';
  }, 2000);
}

async function handleCopyCss() {
  if (!state.scene) return;
  const css = serializeSceneToCss(state.scene, '.hero-banner');
  try {
    await navigator.clipboard.writeText(css);
    reportCopyResult(true);
  } catch {
    if (legacyCopy(css)) {
      reportCopyResult(true);
    } else {
      reportCopyResult(false);
    }
  }
}

function handleDownloadSvg() {
  if (!state.scene) return;
  const svg = serializeSceneToSvg(state.scene);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const rawName = (state.scene.palette?.source?.hostname || state.scene.title || 'radia-header')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `${rawName || 'radia'}-header.svg`;

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce(`Downloaded ${filename}`);
}

function bindEvents() {
  els.btnUndo.addEventListener('click', handleUndo);
  els.btnRedo.addEventListener('click', handleRedo);

  els.btnToggleHeadline.addEventListener('click', () => {
    state.showHeadline = !state.showHeadline;
    renderAll();
  });

  els.btnCopyCss.addEventListener('click', handleCopyCss);
  els.btnDownloadSvg.addEventListener('click', handleDownloadSvg);
  els.btnOpenStudio.addEventListener('click', handleOpenOrFocusStudio);

  els.btnSwapBgAccent.addEventListener('click', () => {
    dispatchCommand({
      type: 'swap_palette_roles',
      roleA: 'bg',
      roleB: 'accent',
    });
  });

  els.btnUseStarter.addEventListener('click', () => {
    const fallback = createFallbackPalette({
      hostname: STARTER_PALETTES[0].name,
      status: 'starter',
      presetId: STARTER_PALETTES[0].id,
      lowSeparation: false,
    });
    dispatchCommand({ type: 'apply_palette', palette: fallback }, { animate: true });
  });

  // Keyboard Undo / Redo (native Cmd/Ctrl+C intentionally preserved)
  document.addEventListener('keydown', (event) => {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    if (event.key.toLowerCase() === 'z' && !event.altKey) {
      const target = event.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      event.preventDefault();
      if (event.shiftKey) {
        handleRedo();
      } else {
        handleUndo();
      }
    }
  });

  // Re-render crisp High-DPI canvas on side panel resize
  const ro = new ResizeObserver(() => {
    if (state.scene) {
      renderSceneToCanvas(els.previewCanvas, state.scene);
    }
  });
  ro.observe(els.previewStage);

  // Listen for live updates from the background service worker
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'DRAFT_UPDATED') {
      const isSelfOrigin = message.originClientId && message.originClientId === CLIENT_ID;
      if (message.scene) {
        const isNewerExternal =
          !isSelfOrigin &&
          (!state.scene || message.scene.revision > state.scene.revision);
        if (isNewerExternal) {
          // Invalidate local undo/redo so cross-surface Undo never erases the other surface's edits;
          // toolbar recolor pendingSampleUndo is pushed fresh immediately afterward.
          state.history.clear();
        }
        maybeConsumePendingUndo(message.pendingSampleUndo, message.scene);
        if (!state.scene || message.scene.revision >= state.scene.revision) {
          state.scene = message.scene;
        }
      }
      if (message.sampledTab !== undefined) {
        state.lastSampledTab = message.sampledTab;
      }
      showSaveError(message.saveError || null);
      if (!isSelfOrigin) {
        renderAll({ animate: message.commandType === 'apply_palette' });
      }
    } else if (message.type === 'ACTIVE_TAB_CHANGED') {
      if (state.currentWindowId === null || message.windowId === state.currentWindowId) {
        state.activeTabId = message.tabId;
        updateTabSwitchBanner();
      }
    } else if (message.type === 'STUDIO_STATUS_CHANGED') {
      state.studioOpen = Boolean(message.studioOpen);
      updateStudioButton();
    }
  });
}

async function resolveCurrentTabContext() {
  try {
    const currentWin = await chrome.windows.getCurrent();
    state.currentWindowId = currentWin?.id ?? null;
  } catch {
    state.currentWindowId = null;
  }
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.activeTabId = activeTab?.id ?? null;
  } catch {
    state.activeTabId = null;
  }
}

async function init() {
  buildStaticControls();
  bindEvents();
  await resolveCurrentTabContext();

  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATE', surface: 'sidepanel' });
    if (res?.scene) {
      state.scene = res.scene;
      state.lastSampledTab = res.lastSampledTab ?? null;
      state.studioOpen = Boolean(res.studioOpen);
      maybeConsumePendingUndo(res.pendingSampleUndo, res.scene);
      showSaveError(res.saveError || null);
      renderAll({ animate: true });
    }
  } catch (err) {
    console.error('[Radia] Initial state load failed:', err);
  }
}

init();
