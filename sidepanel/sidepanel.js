/**
 * Radia Studio — Standalone Side Panel Controller (Milestone 1)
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
  lastSampledTabId: null,
  activeTabId: null,
  history: createHistoryManager(50),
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
  presetList: document.getElementById('preset-list'),
  btnSwapBgAccent: document.getElementById('btn-swap-bg-accent'),
  rolesGrid: document.getElementById('roles-grid'),
  swatchesCaption: document.getElementById('swatches-caption'),
  swatchesList: document.getElementById('swatches-list'),
  startersList: document.getElementById('starters-list'),
  liveStatus: document.getElementById('live-status'),
};

function announce(text) {
  els.liveStatus.textContent = '';
  requestAnimationFrame(() => {
    els.liveStatus.textContent = text;
  });
}

function showSaveError(err) {
  if (!err) {
    els.saveErrorBanner.hidden = true;
    els.saveErrorText.textContent = '';
    return;
  }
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
  if (src.status === 'restricted') {
    return host ? `Starter palette · ${host}` : 'Starter palette · restricted page';
  }
  if (src.status === 'limited') {
    return host ? `Page colors · ${host} (limited DOM styles)` : 'Starter palette';
  }
  if (src.status === 'sampled' && host) {
    return `Page colors · ${host}`;
  }
  return host ? `Starter palette · ${host}` : 'Starter palette';
}

function updateTabSwitchBanner() {
  const src = state.scene?.palette?.source;
  const isSampledPage = src?.status === 'sampled' || src?.status === 'limited';
  const switchedAway =
    isSampledPage &&
    state.lastSampledTabId !== null &&
    state.activeTabId !== null &&
    state.activeTabId !== state.lastSampledTabId;

  if (switchedAway && src?.hostname) {
    els.tabSwitchBanner.hidden = false;
    els.tabSwitchText.textContent = `Showing colors from ${src.hostname} — Click the Radia Studio toolbar icon to sample this tab.`;
  } else {
    els.tabSwitchBanner.hidden = true;
    els.tabSwitchText.textContent = '';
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

  // Layout presets
  els.presetList.innerHTML = '';
  for (const preset of LOTUS_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-pill';
    btn.textContent = preset.name;
    btn.setAttribute('aria-pressed', String(scene.presetId === preset.id));
    btn.addEventListener('click', () => {
      dispatchCommand({ type: 'apply_preset', presetId: preset.id }, { animate: true });
    });
    els.presetList.appendChild(btn);
  }

  // Semantic Role Chips
  els.rolesGrid.innerHTML = '';
  for (const { key, label } of ROLE_LABELS) {
    const hex = palette.roles[key];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'role-chip';
    btn.setAttribute('aria-pressed', String(state.activeRole === key));
    btn.innerHTML = `
      <span class="role-dot" style="background-color: ${hex};"></span>
      <span class="role-meta">
        <span class="role-name">${label}</span>
        <span class="role-hex">${hex}</span>
      </span>
    `;
    btn.addEventListener('click', () => {
      state.activeRole = key;
      renderAll();
    });
    els.rolesGrid.appendChild(btn);
  }

  // Sampled Swatches (honest count: 1–6)
  const count = palette.swatches.length;
  els.swatchesCaption.textContent =
    palette.source?.status === 'sampled' || palette.source?.status === 'limited'
      ? `Sampled swatches (${count})`
      : `Palette swatches (${count})`;

  els.swatchesList.innerHTML = '';
  const currentRoleHex = palette.roles[state.activeRole];
  for (const hex of palette.swatches) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn';
    if (hex === currentRoleHex) {
      btn.classList.add('is-active-role-color');
    }
    btn.setAttribute('aria-label', `Assign ${hex} to ${state.activeRole}`);
    btn.innerHTML = `
      <span class="swatch-chip" style="background-color: ${hex};"></span>
      <span class="swatch-hex">${hex}</span>
    `;
    btn.addEventListener('click', () => {
      dispatchCommand({
        type: 'set_palette_role',
        role: state.activeRole,
        color: hex,
      });
    });
    els.swatchesList.appendChild(btn);
  }

  // Curated Starter Palettes
  els.startersList.innerHTML = '';
  for (const starter of STARTER_PALETTES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'starter-btn';
    const dotsHtml = starter.swatches
      .map((c) => `<span class="starter-dot" style="background-color: ${c};"></span>`)
      .join('');
    btn.innerHTML = `
      <span class="starter-name">${starter.name}</span>
      <span class="starter-dots" aria-hidden="true">${dotsHtml}</span>
    `;
    btn.addEventListener('click', () => {
      const nextPalette = createFallbackPalette({
        hostname: starter.name,
        status: 'starter',
        presetId: starter.id,
        lowSeparation: false,
      });
      dispatchCommand(
        { type: 'apply_palette', palette: nextPalette },
        { animate: true }
      );
    });
    els.startersList.appendChild(btn);
  }
}

async function dispatchCommand(command, { animate = false } = {}) {
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'DISPATCH_COMMAND',
      command,
    });
    if (!res) return;
    if (res.changed && res.previousScene) {
      state.history.push(res.previousScene);
    }
    if (res.scene) {
      state.scene = res.scene;
    }
    showSaveError(res.ok ? null : { message: res.error, isQuotaError: res.isQuotaError });
    renderAll({ animate });
  } catch (err) {
    console.error('[Radia] Dispatch command failed:', err);
  }
}

async function handleUndo() {
  const prev = state.history.undo(state.scene);
  if (!prev) return;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'RESTORE_SNAPSHOT',
      scene: prev,
    });
    if (res?.scene) {
      state.scene = res.scene;
      showSaveError(res.ok ? null : { message: res.error, isQuotaError: res.isQuotaError });
      renderAll();
      announce('Undid last change');
    }
  } catch (err) {
    console.error('[Radia] Undo failed:', err);
  }
}

async function handleRedo() {
  const next = state.history.redo(state.scene);
  if (!next) return;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'RESTORE_SNAPSHOT',
      scene: next,
    });
    if (res?.scene) {
      state.scene = res.scene;
      showSaveError(res.ok ? null : { message: res.error, isQuotaError: res.isQuotaError });
      renderAll();
      announce('Redid change');
    }
  } catch (err) {
    console.error('[Radia] Redo failed:', err);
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
    message += '\u00A0'; // ensure repeat announcements in VoiceOver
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

    if (message.type === 'DRAFT_UPDATED' && message.scene) {
      if (message.undoable && message.previousScene) {
        state.history.push(message.previousScene);
      }
      state.scene = message.scene;
      if (message.sampledTabId !== undefined) {
        state.lastSampledTabId = message.sampledTabId;
        state.activeTabId = message.sampledTabId;
      }
      showSaveError(message.saveError || null);
      renderAll({ animate: message.commandType === 'apply_palette' });
    } else if (message.type === 'ACTIVE_TAB_CHANGED') {
      state.activeTabId = message.tabId;
      updateTabSwitchBanner();
    }
  });
}

async function init() {
  bindEvents();
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (res?.scene) {
      state.scene = res.scene;
      state.lastSampledTabId = res.lastSampledTabId ?? null;
      state.activeTabId = state.lastSampledTabId;
      renderAll({ animate: true });
    }
  } catch (err) {
    console.error('[Radia] Initial state load failed:', err);
  }
}

init();
