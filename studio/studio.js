/**
 * Radia Studio — Full-Page Geometry & Mirrored Ink Editor (Milestone 2)
 *
 * - Strictly two control surfaces: translucent top toolbar + solid right inspector
 * - Constant-width mirrored ink brush storing pivot-relative { dx, dy } points
 * - Draggable shared composition pivot (moves Lotus Ring + ink together)
 * - Live 60fps local preview while dragging sliders/pivot; single undoable command on commit
 * - Synchronized with Side Panel & Service Worker serialized draft writer
 */

import { LOTUS_PRESETS } from '../shared/engine/lotus.js';
import {
  STARTER_PALETTES,
  createFallbackPalette,
} from '../shared/engine/palette-roles.js';
import { renderSceneToCanvas } from '../shared/engine/renderer.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  cloneScene,
  createHistoryManager,
  getGroup,
} from '../shared/engine/scene-graph.js';
import { serializeSceneToCss, serializeSceneToSvg } from '../shared/engine/svg-exporter.js';

const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `studio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const ROLE_LABELS = [
  { key: 'bg', label: 'Background', short: 'BG' },
  { key: 'accent', label: 'Accent', short: 'Accent' },
  { key: 'secondary', label: 'Secondary', short: '2nd' },
  { key: 'ink', label: 'Ink', short: 'Ink' },
];

const MOTIF_STROKE_ROLES = ['accent', 'secondary', 'ink', 'bg'];
const MOTIF_FILL_ROLES = ['secondary', 'accent', 'ink', 'bg'];
const BRUSH_ROLES = ['ink', 'accent', 'secondary'];

const state = {
  scene: null,
  previewScene: null, // Temporary local preview while dragging a slider
  pendingPivot: null, // Kept independently from previewScene so incoming updates never cancel a pivot drag
  activeRole: 'accent',
  showGuides: true,
  brush: {
    width: 3,
    opacity: 0.9,
    strokeRole: 'ink',
    mirror: true,
    folds: 12,
  },
  // Pointer interaction state
  interactionMode: null, // 'draw' | 'pivot' | null
  activePointerId: null,
  activeStroke: null,
  committingStroke: null,
  strokeCommitInFlight: false,
  pivotHovered: false,
  rafPending: false,
  // Sync & history
  history: createHistoryManager(50),
  historyInFlight: false,
  hasUnsavedError: false,
  consumedUndoRevision: null,
  renderedSwatchesKey: '',
  copyTimer: null,
  lastCopyAnnouncement: '',
};

const els = {
  titleInput: document.getElementById('title-input'),
  sourceBadge: document.getElementById('source-badge'),
  toolbar: document.getElementById('studio-toolbar'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  foldPills: Array.from(document.querySelectorAll('.tb-fold-pill')),
  btnFoldsDec: document.getElementById('btn-folds-dec'),
  btnFoldsInc: document.getElementById('btn-folds-inc'),
  foldsReadout: document.getElementById('folds-readout'),
  btnMirror: document.getElementById('btn-mirror'),
  btnGuides: document.getElementById('btn-guides'),
  btnSnapPivot: document.getElementById('btn-snap-pivot'),
  btnCopyCss: document.getElementById('btn-copy-css'),
  btnExportSvg: document.getElementById('btn-export-svg'),
  saveErrorBanner: document.getElementById('save-error-banner'),
  saveErrorText: document.getElementById('save-error-text'),
  canvasFrame: document.getElementById('canvas-frame'),
  studioCanvas: document.getElementById('studio-canvas'),
  canvasMeta: document.getElementById('canvas-meta'),
  btnSwapBgAccent: document.getElementById('btn-swap-bg-accent'),
  lowSepBanner: document.getElementById('low-sep-banner'),
  btnUseStarter: document.getElementById('btn-use-starter'),
  rolesGrid: document.getElementById('roles-grid'),
  swatchesCaption: document.getElementById('swatches-caption'),
  swatchesList: document.getElementById('swatches-list'),
  startersList: document.getElementById('starters-list'),
  presetList: document.getElementById('preset-list'),
  sliderRadius: document.getElementById('slider-radius'),
  valRadius: document.getElementById('val-radius'),
  sliderHeight: document.getElementById('slider-height'),
  valHeight: document.getElementById('val-height'),
  sliderSharpness: document.getElementById('slider-sharpness'),
  valSharpness: document.getElementById('val-sharpness'),
  sliderFillOpacity: document.getElementById('slider-fill-opacity'),
  valFillOpacity: document.getElementById('val-fill-opacity'),
  sliderStrokeWidth: document.getElementById('slider-stroke-width'),
  valStrokeWidth: document.getElementById('val-stroke-width'),
  motifStrokeRoles: document.getElementById('motif-stroke-roles'),
  motifFillRoles: document.getElementById('motif-fill-roles'),
  inkCountBadge: document.getElementById('ink-count-badge'),
  btnClearInk: document.getElementById('btn-clear-ink'),
  sliderBrushSize: document.getElementById('slider-brush-size'),
  valBrushSize: document.getElementById('val-brush-size'),
  sliderBrushOpacity: document.getElementById('slider-brush-opacity'),
  valBrushOpacity: document.getElementById('val-brush-opacity'),
  brushStrokeRoles: document.getElementById('brush-stroke-roles'),
  btnVisMotif: document.getElementById('btn-vis-motif'),
  btnClearMotif: document.getElementById('btn-clear-motif'),
  sliderOpacityMotif: document.getElementById('slider-opacity-motif'),
  valOpacityMotif: document.getElementById('val-opacity-motif'),
  btnVisInk: document.getElementById('btn-vis-ink'),
  sliderOpacityInk: document.getElementById('slider-opacity-ink'),
  valOpacityInk: document.getElementById('val-opacity-ink'),
  copyStatus: document.getElementById('copy-status'),
  liveStatus: document.getElementById('live-status'),
};

// Persistent DOM references for static buttons so keyboard focus is never lost on re-render
const presetButtons = new Map();
const roleControls = new Map();
const swatchButtons = new Map();
const motifStrokeRoleButtons = new Map();
const motifFillRoleButtons = new Map();
const brushRoleButtons = new Map();

function activeScene() {
  const base = state.previewScene || state.scene;
  if (!base) return null;
  if (!state.pendingPivot) return base;
  return {
    ...base,
    canvas: {
      ...base.canvas,
      pivot: { ...state.pendingPivot },
    },
  };
}

function getMotifItem(scene) {
  return getGroup(scene, 'motif')?.items?.[0] || null;
}

function announce(text) {
  els.liveStatus.textContent = '';
  requestAnimationFrame(() => {
    els.liveStatus.textContent = text;
  });
}

function syncSliderVisual(slider, valueText) {
  slider.style.setProperty('--attr-min', slider.min || '0');
  slider.style.setProperty('--attr-max', slider.max || '100');
  slider.style.setProperty('--control-value', slider.value);
  if (valueText !== undefined) {
    slider.setAttribute('aria-valuetext', valueText);
  }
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
    ? 'Save failed — browser storage quota reached. Export your SVG/CSS before closing Studio.'
    : `Save failed: ${err.message || 'Could not persist draft.'}`;
}

function formatSourceBadge(palette) {
  const src = palette?.source || {};
  const host = src.hostname;
  switch (src.status) {
    case 'restricted':
      return host
        ? `Starter · ${host} (restricted)`
        : 'Starter · restricted page';
    case 'fallback':
      return host
        ? `Starter · ${host} (no DOM colors found)`
        : 'Starter · no DOM colors found';
    case 'limited':
      return host ? `Page colors · ${host} (limited)` : 'Page colors (limited)';
    case 'sampled':
      return host ? `Page colors · ${host}` : 'Page colors';
    default:
      return host ? `Starter · ${host}` : 'Starter palette';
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

function scheduleCanvasRender() {
  if (state.rafPending) return;
  state.rafPending = true;
  requestAnimationFrame(() => {
    state.rafPending = false;
    renderCanvasOnly();
  });
}

function renderCanvasOnly() {
  const scene = activeScene();
  if (!scene) return;
  const motif = getMotifItem(scene);
  const folds = motif?.symmetry ?? state.brush.folds;

  renderSceneToCanvas(els.studioCanvas, scene, {
    showGuides: state.showGuides,
    guideFolds: folds,
    guideMirror: state.brush.mirror,
    pivotActive: state.pivotHovered || state.interactionMode === 'pivot',
    activeStroke: state.activeStroke || state.committingStroke,
  });

  const pivot = scene.canvas?.pivot || { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
  els.canvasMeta.textContent = `${CANVAS_WIDTH}×${CANVAS_HEIGHT} · Pivot (${Math.round(pivot.x)}, ${Math.round(pivot.y)}) · Draw for mirrored ink or drag pivot handle`;
}

function syncExportLock() {
  const locked = Boolean(state.strokeCommitInFlight);
  els.btnCopyCss.setAttribute('aria-disabled', String(locked));
  els.btnExportSvg.setAttribute('aria-disabled', String(locked));
}

function createRolePills(container, roleKeys, map, onSelect) {
  container.innerHTML = '';
  for (const key of roleKeys) {
    const info = ROLE_LABELS.find((r) => r.key === key) || { key, short: key };
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'role-pill-btn';
    btn.dataset.role = key;
    btn.setAttribute('aria-pressed', 'false');

    const dot = document.createElement('span');
    dot.className = 'role-pill-dot';
    dot.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.textContent = info.short;

    btn.append(dot, txt);
    btn.addEventListener('click', () => onSelect(key));
    container.appendChild(btn);
    map.set(key, { btn, dot });
  }
}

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
      dispatchCommand({ type: 'apply_preset', presetId: preset.id });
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
      dispatchCommand({ type: 'apply_palette', palette: nextPalette });
    });
    els.startersList.appendChild(btn);
  }

  // Motif & Brush Role Binding Pills
  createRolePills(els.motifStrokeRoles, MOTIF_STROKE_ROLES, motifStrokeRoleButtons, (role) => {
    const motif = getMotifItem(state.scene);
    if (!motif) return;
    dispatchCommand({
      type: 'set_motif_params',
      itemId: motif.id,
      patch: { style: { strokeRole: role } },
    });
  });

  createRolePills(els.motifFillRoles, MOTIF_FILL_ROLES, motifFillRoleButtons, (role) => {
    const motif = getMotifItem(state.scene);
    if (!motif) return;
    dispatchCommand({
      type: 'set_motif_params',
      itemId: motif.id,
      patch: { style: { fillRole: role } },
    });
  });

  createRolePills(els.brushStrokeRoles, BRUSH_ROLES, brushRoleButtons, (role) => {
    state.brush.strokeRole = role;
    renderBrushControls();
  });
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

  for (const [hex, btn] of swatchButtons.entries()) {
    btn.classList.toggle('is-active-role-color', hex === currentRoleHex);
    btn.setAttribute('aria-label', `Assign ${hex} to ${state.activeRole}`);
  }
}

function renderBrushControls() {
  const scene = activeScene();
  const roles = scene?.palette?.roles || {};
  const sizeStr = `${Number(state.brush.width).toFixed(1)} px`;
  const opStr = `${Math.round(state.brush.opacity * 100)}%`;

  els.sliderBrushSize.value = String(state.brush.width);
  els.valBrushSize.textContent = sizeStr;
  syncSliderVisual(els.sliderBrushSize, sizeStr);

  els.sliderBrushOpacity.value = String(state.brush.opacity);
  els.valBrushOpacity.textContent = opStr;
  syncSliderVisual(els.sliderBrushOpacity, opStr);

  for (const [role, { btn, dot }] of brushRoleButtons.entries()) {
    btn.setAttribute('aria-pressed', String(state.brush.strokeRole === role));
    if (roles[role]) dot.style.backgroundColor = roles[role];
  }
}

function renderAll() {
  const scene = activeScene();
  if (!scene) return;

  const palette = scene.palette;
  const motif = getMotifItem(scene);
  const motifGroup = getGroup(scene, 'motif');
  const inkGroup = getGroup(scene, 'ink');

  // Topbar brand & title (preserve active text input while editing)
  if (document.activeElement !== els.titleInput) {
    els.titleInput.value = scene.title || 'Radia Header';
  }
  els.sourceBadge.textContent = formatSourceBadge(palette);
  els.lowSepBanner.hidden = !palette.source?.lowSeparation;

  // Undo / Redo (aria-disabled keeps buttons reachable in roving toolbar)
  els.btnUndo.setAttribute('aria-disabled', String(!state.history.canUndo()));
  els.btnRedo.setAttribute('aria-disabled', String(!state.history.canRedo()));
  syncExportLock();

  // Symmetry folds toolbar
  if (motif) {
    state.brush.folds = motif.symmetry;
  }
  const folds = motif?.symmetry ?? state.brush.folds;
  els.foldsReadout.textContent = `${folds}×`;
  els.btnFoldsDec.setAttribute('aria-disabled', String(folds <= 2));
  els.btnFoldsInc.setAttribute('aria-disabled', String(folds >= 24));
  for (const pill of els.foldPills) {
    pill.setAttribute('aria-pressed', String(Number(pill.dataset.folds) === folds));
  }

  // Mirror & Guides toggles
  els.btnMirror.setAttribute('aria-pressed', String(state.brush.mirror));
  els.btnGuides.setAttribute('aria-pressed', String(state.showGuides));

  // Presets
  for (const [presetId, btn] of presetButtons.entries()) {
    btn.setAttribute('aria-pressed', String(Boolean(motif) && scene.presetId === presetId));
  }

  // Semantic Roles & Swatches
  for (const [key, { btn, dot, hexEl }] of roleControls.entries()) {
    const hex = palette.roles[key];
    btn.setAttribute('aria-pressed', String(state.activeRole === key));
    dot.style.backgroundColor = hex;
    hexEl.textContent = hex;
  }
  renderSwatches(palette);

  // Lotus Ring Motif Sliders & Role Bindings (disable cleanly if Motif group was cleared)
  const hasMotif = Boolean(motif);
  for (const slider of [
    els.sliderRadius,
    els.sliderHeight,
    els.sliderSharpness,
    els.sliderFillOpacity,
    els.sliderStrokeWidth,
  ]) {
    slider.disabled = !hasMotif;
  }
  for (const { btn } of motifStrokeRoleButtons.values()) {
    btn.disabled = !hasMotif;
  }
  for (const { btn } of motifFillRoleButtons.values()) {
    btn.disabled = !hasMotif;
  }

  if (motif) {
    const radius = Math.round(motif.params.radius);
    const height = Math.round(motif.params.height);
    const sharpness = Number(motif.params.sharpness);
    const fillOpacity = Number(motif.params.fillOpacity);
    const strokeWidth = Number(motif.style.width);

    els.sliderRadius.value = String(radius);
    els.valRadius.textContent = `${radius} px`;
    syncSliderVisual(els.sliderRadius, `${radius} pixels`);

    els.sliderHeight.value = String(height);
    els.valHeight.textContent = `${height} px`;
    syncSliderVisual(els.sliderHeight, `${height} pixels`);

    els.sliderSharpness.value = String(sharpness);
    const sharpPct = `${Math.round(sharpness * 100)}%`;
    els.valSharpness.textContent = sharpPct;
    syncSliderVisual(els.sliderSharpness, sharpPct);

    els.sliderFillOpacity.value = String(fillOpacity);
    const fillPct = `${Math.round(fillOpacity * 100)}%`;
    els.valFillOpacity.textContent = fillPct;
    syncSliderVisual(els.sliderFillOpacity, fillPct);

    els.sliderStrokeWidth.value = String(strokeWidth);
    const widthTxt = `${strokeWidth.toFixed(1)} px`;
    els.valStrokeWidth.textContent = widthTxt;
    syncSliderVisual(els.sliderStrokeWidth, `${strokeWidth.toFixed(1)} pixels`);

    for (const [role, { btn, dot }] of motifStrokeRoleButtons.entries()) {
      btn.setAttribute('aria-pressed', String(motif.style.strokeRole === role));
      dot.style.backgroundColor = palette.roles[role];
    }
    for (const [role, { btn, dot }] of motifFillRoleButtons.entries()) {
      btn.setAttribute('aria-pressed', String(motif.style.fillRole === role));
      dot.style.backgroundColor = palette.roles[role];
    }
  }

  // Ink Brush & Stroke Count
  const inkCount = inkGroup?.items?.length || 0;
  els.inkCountBadge.textContent = String(inkCount);
  els.btnClearInk.disabled = inkCount === 0;
  renderBrushControls();

  // Ordered Groups
  if (motifGroup) {
    els.btnVisMotif.setAttribute('aria-pressed', String(Boolean(motifGroup.visible)));
    els.btnClearMotif.disabled = (motifGroup.items?.length || 0) === 0;
    const pct = `${Math.round((motifGroup.opacity ?? 1) * 100)}%`;
    els.sliderOpacityMotif.value = String(motifGroup.opacity ?? 1);
    els.valOpacityMotif.textContent = pct;
    syncSliderVisual(els.sliderOpacityMotif, pct);
  }
  if (inkGroup) {
    els.btnVisInk.setAttribute('aria-pressed', String(Boolean(inkGroup.visible)));
    const pct = `${Math.round((inkGroup.opacity ?? 1) * 100)}%`;
    els.sliderOpacityInk.value = String(inkGroup.opacity ?? 1);
    els.valOpacityInk.textContent = pct;
    syncSliderVisual(els.sliderOpacityInk, pct);
  }

  // Canvas
  renderCanvasOnly();
}

async function dispatchCommand(command) {
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'DISPATCH_COMMAND',
      command,
      clientId: CLIENT_ID,
      unsavedFallbackScene: state.hasUnsavedError ? state.scene : null,
    });
    if (!res) return null;
    if (res.changed && res.previousScene) {
      state.history.push(res.previousScene);
    }
    if (res.scene) {
      state.scene = res.scene;
    }
    state.previewScene = null;
    showSaveError(
      res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
    );
    renderAll();
    return res;
  } catch (err) {
    console.error('[Radia Studio] Dispatch command failed:', err);
    return null;
  }
}

async function handleUndo() {
  if (state.historyInFlight) return;
  if (els.btnUndo.getAttribute('aria-disabled') === 'true') return;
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
      state.previewScene = null;
      showSaveError(res.saveError || null);
      renderAll();
      return;
    }
    if (res?.scene) {
      state.history.undo(outgoing);
      state.scene = res.scene;
      state.previewScene = null;
      showSaveError(
        res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
      );
      renderAll();
      announce('Undid last change');
    } else if (res && !res.ok) {
      showSaveError({ message: res.error, isQuotaError: res.isQuotaError });
    }
  } catch (err) {
    console.error('[Radia Studio] Undo failed:', err);
  } finally {
    state.historyInFlight = false;
  }
}

async function handleRedo() {
  if (state.historyInFlight) return;
  if (els.btnRedo.getAttribute('aria-disabled') === 'true') return;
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
      state.previewScene = null;
      showSaveError(res.saveError || null);
      renderAll();
      return;
    }
    if (res?.scene) {
      state.history.redo(outgoing);
      state.scene = res.scene;
      state.previewScene = null;
      showSaveError(
        res.ok ? res.saveError || null : { message: res.error, isQuotaError: res.isQuotaError }
      );
      renderAll();
      announce('Redid change');
    } else if (res && !res.ok) {
      showSaveError({ message: res.error, isQuotaError: res.isQuotaError });
    }
  } catch (err) {
    console.error('[Radia Studio] Redo failed:', err);
  } finally {
    state.historyInFlight = false;
  }
}

function setFolds(nextFolds) {
  const clamped = Math.max(2, Math.min(24, Math.round(nextFolds)));
  state.brush.folds = clamped;
  const motif = getMotifItem(state.scene);
  if (!motif) {
    renderAll();
    return;
  }
  if (clamped === motif.symmetry) return;
  dispatchCommand({
    type: 'set_motif_params',
    itemId: motif.id,
    patch: { symmetry: clamped },
  });
}

function toggleMirror() {
  state.brush.mirror = !state.brush.mirror;
  renderAll();
  announce(state.brush.mirror ? 'Kaleidoscope mirror on' : 'Kaleidoscope mirror off');
}

function toggleGuides() {
  state.showGuides = !state.showGuides;
  if (!state.showGuides && state.pivotHovered) {
    state.pivotHovered = false;
    updateCanvasCursor();
  }
  renderAll();
  announce(state.showGuides ? 'Guides visible' : 'Guides hidden');
}

function snapPivotToCenter() {
  dispatchCommand({ type: 'reset_pivot' });
  announce('Pivot snapped to center');
}

function adjustBrushSize(delta) {
  const next = Math.max(1, Math.min(20, Math.round((state.brush.width + delta) * 2) / 2));
  if (next === state.brush.width) return;
  state.brush.width = next;
  renderBrushControls();
  announce(`Brush size ${next.toFixed(1)} pixels`);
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

  let message = ok ? 'Copied responsive CSS' : 'Copy failed';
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
  if (state.strokeCommitInFlight) return;
  const scene = activeScene();
  if (!scene) return;
  const css = serializeSceneToCss(scene, '.hero-banner');
  try {
    await navigator.clipboard.writeText(css);
    reportCopyResult(true);
  } catch {
    reportCopyResult(legacyCopy(css));
  }
}

function handleExportSvg() {
  if (state.strokeCommitInFlight) return;
  const scene = activeScene();
  if (!scene) return;
  const svg = serializeSceneToSvg(scene);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const rawName = (scene.title || scene.palette?.source?.hostname || 'radia-header')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `${rawName || 'radia'}.svg`;

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce(`Exported ${filename}`);
}

/* =========================================================
   Interactive Canvas: Pivot Dragging + Mirrored Ink Drawing
   ========================================================= */
function clientToSceneCoords(event) {
  const rect = els.studioCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
  const x = ((event.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
  const y = ((event.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
  return {
    x: Math.max(0, Math.min(CANVAS_WIDTH, x)),
    y: Math.max(0, Math.min(CANVAS_HEIGHT, y)),
  };
}

function isNearPivot(event) {
  if (!state.showGuides) return false;
  const scene = activeScene();
  if (!scene) return false;
  const rect = els.studioCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return false;
  const pivot = scene.canvas.pivot;
  const pivotClientX = rect.left + (pivot.x / CANVAS_WIDTH) * rect.width;
  const pivotClientY = rect.top + (pivot.y / CANVAS_HEIGHT) * rect.height;
  const dist = Math.hypot(event.clientX - pivotClientX, event.clientY - pivotClientY);
  return dist <= 18;
}

function updateCanvasCursor() {
  els.studioCanvas.classList.toggle('is-pivot-dragging', state.interactionMode === 'pivot');
  els.studioCanvas.classList.toggle(
    'is-pivot-hover',
    state.interactionMode !== 'pivot' && state.pivotHovered
  );
}

function bindCanvasEvents() {
  const canvas = els.studioCanvas;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !state.scene) return;
    if (state.interactionMode !== null) return;

    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    state.activePointerId = event.pointerId;

    if (isNearPivot(event)) {
      state.interactionMode = 'pivot';
      state.pendingPivot = { ...state.scene.canvas.pivot };
      updateCanvasCursor();
      scheduleCanvasRender();
      return;
    }

    // Begin constant-width mirrored ink stroke with pivot-relative coordinates
    const inkGroup = getGroup(state.scene, 'ink');
    if (inkGroup && !inkGroup.visible) {
      announce('Ink group is hidden — enable Ink visibility in Groups to see strokes');
    }

    const pt = clientToSceneCoords(event);
    const pivot = state.scene.canvas.pivot;
    const motif = getMotifItem(state.scene);
    state.interactionMode = 'draw';
    state.activeStroke = {
      type: 'stroke',
      brush: 'constant_ink',
      symmetry: motif?.symmetry ?? state.brush.folds,
      mirror: state.brush.mirror,
      style: {
        strokeRole: state.brush.strokeRole,
        width: state.brush.width,
        opacity: state.brush.opacity,
      },
      points: [
        {
          dx: Number((pt.x - pivot.x).toFixed(2)),
          dy: Number((pt.y - pivot.y).toFixed(2)),
        },
      ],
    };
    scheduleCanvasRender();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!state.scene) return;

    if (state.interactionMode === null) {
      const hovered = isNearPivot(event);
      if (hovered !== state.pivotHovered) {
        state.pivotHovered = hovered;
        updateCanvasCursor();
        scheduleCanvasRender();
      }
      return;
    }

    if (event.pointerId !== state.activePointerId) return;

    const pt = clientToSceneCoords(event);

    if (state.interactionMode === 'pivot' && state.pendingPivot) {
      state.pendingPivot = {
        x: Math.round(pt.x),
        y: Math.round(pt.y),
      };
      scheduleCanvasRender();
      return;
    }

    if (state.interactionMode === 'draw' && state.activeStroke) {
      const pivot = state.scene.canvas.pivot;
      const dx = pt.x - pivot.x;
      const dy = pt.y - pivot.y;
      const pts = state.activeStroke.points;
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(dx - prev.dx, dy - prev.dy) >= 2.2) {
        pts.push({
          dx: Number(dx.toFixed(2)),
          dy: Number(dy.toFixed(2)),
        });
        scheduleCanvasRender();
      }
    }
  });

  async function finishPointerInteraction(event) {
    if (event.pointerId !== state.activePointerId) return;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }

    const mode = state.interactionMode;
    state.interactionMode = null;
    state.activePointerId = null;
    updateCanvasCursor();

    if (mode === 'pivot' && state.pendingPivot) {
      const targetPivot = { ...state.pendingPivot };
      const orig = state.scene.canvas.pivot;
      if (targetPivot.x !== orig.x || targetPivot.y !== orig.y) {
        try {
          await dispatchCommand({ type: 'set_pivot', x: targetPivot.x, y: targetPivot.y });
        } finally {
          state.pendingPivot = null;
          renderCanvasOnly();
        }
      } else {
        state.pendingPivot = null;
        scheduleCanvasRender();
      }
      return;
    }

    if (mode === 'draw' && state.activeStroke) {
      const stroke = state.activeStroke;
      state.activeStroke = null;
      // Ignore accidental 1-point clicks (< 2 points or < 3px total travel)
      let totalTravel = 0;
      for (let i = 1; i < stroke.points.length; i++) {
        totalTravel += Math.hypot(
          stroke.points[i].dx - stroke.points[i - 1].dx,
          stroke.points[i].dy - stroke.points[i - 1].dy
        );
      }
      if (stroke.points.length >= 2 && totalTravel >= 3) {
        state.committingStroke = stroke;
        state.strokeCommitInFlight = true;
        syncExportLock();
        scheduleCanvasRender();
        try {
          await dispatchCommand({ type: 'add_stroke', stroke });
        } finally {
          state.committingStroke = null;
          state.strokeCommitInFlight = false;
          syncExportLock();
          renderCanvasOnly();
        }
      } else {
        scheduleCanvasRender();
      }
    }
  }

  canvas.addEventListener('pointerup', finishPointerInteraction);
  canvas.addEventListener('pointercancel', finishPointerInteraction);
  canvas.addEventListener('pointerleave', () => {
    if (state.interactionMode === null && state.pivotHovered) {
      state.pivotHovered = false;
      updateCanvasCursor();
      scheduleCanvasRender();
    }
  });
}

/* =========================================================
   Roving Tabindex Fallback for role="toolbar" (only when focusgroup unsupported)
   ========================================================= */
function installToolbarFocusFallback() {
  if ('focusGroup' in HTMLElement.prototype) return;
  const bar = els.toolbar;
  const items = Array.from(bar.querySelectorAll('button'));
  if (items.length === 0) return;

  items.forEach((btn, idx) => {
    btn.tabIndex = idx === 0 ? 0 : -1;
  });

  bar.addEventListener('focusin', ({ target }) => {
    if (items.includes(target)) {
      items.forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    }
  });

  bar.addEventListener('keydown', (event) => {
    const currentIdx = items.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    const rtl = getComputedStyle(bar).direction === 'rtl';
    let nextIdx = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = items.length - 1;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      items[nextIdx].focus();
    }
  });
}

/* =========================================================
   Sliders (Live Preview on `input`, Single Command on `change`)
   ========================================================= */
function bindMotifSlider(slider, outputEl, formatDisplay, formatA11y, applyPreview, buildPatch) {
  slider.addEventListener('input', () => {
    if (!state.scene) return;
    const val = Number(slider.value);
    outputEl.textContent = formatDisplay(val);
    syncSliderVisual(slider, formatA11y(val));

    if (!state.previewScene) {
      state.previewScene = cloneScene(state.scene);
    }
    const motif = getMotifItem(state.previewScene);
    if (motif) {
      applyPreview(motif, val);
      scheduleCanvasRender();
    }
  });

  slider.addEventListener('change', () => {
    const motif = getMotifItem(state.scene);
    if (!motif) return;
    const val = Number(slider.value);
    dispatchCommand({
      type: 'set_motif_params',
      itemId: motif.id,
      patch: buildPatch(val),
    });
  });
}

function bindGroupOpacitySlider(slider, outputEl, groupId) {
  slider.addEventListener('input', () => {
    if (!state.scene) return;
    const val = Number(slider.value);
    const pct = `${Math.round(val * 100)}%`;
    outputEl.textContent = pct;
    syncSliderVisual(slider, pct);

    if (!state.previewScene) {
      state.previewScene = cloneScene(state.scene);
    }
    const grp = getGroup(state.previewScene, groupId);
    if (grp) {
      grp.opacity = val;
      scheduleCanvasRender();
    }
  });

  slider.addEventListener('change', () => {
    dispatchCommand({
      type: 'set_group_props',
      groupId,
      opacity: Number(slider.value),
    });
  });
}

function bindEvents() {
  installToolbarFocusFallback();
  bindCanvasEvents();

  // Editable Title
  function commitTitle() {
    if (!state.scene) return;
    const nextTitle = els.titleInput.value.trim();
    if (!nextTitle) {
      els.titleInput.value = state.scene.title || 'Radia Header';
      return;
    }
    if (nextTitle !== state.scene.title) {
      dispatchCommand({ type: 'set_title', title: nextTitle });
    }
  }
  els.titleInput.addEventListener('blur', commitTitle);
  els.titleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.titleInput.blur();
    } else if (event.key === 'Escape') {
      els.titleInput.value = state.scene?.title || 'Radia Header';
      els.titleInput.blur();
    }
  });

  // Top Toolbar Actions
  els.btnUndo.addEventListener('click', handleUndo);
  els.btnRedo.addEventListener('click', handleRedo);

  for (const pill of els.foldPills) {
    pill.addEventListener('click', () => setFolds(Number(pill.dataset.folds)));
  }
  els.btnFoldsDec.addEventListener('click', () => {
    if (els.btnFoldsDec.getAttribute('aria-disabled') === 'true') return;
    const folds = getMotifItem(state.scene)?.symmetry ?? state.brush.folds;
    setFolds(folds - 1);
  });
  els.btnFoldsInc.addEventListener('click', () => {
    if (els.btnFoldsInc.getAttribute('aria-disabled') === 'true') return;
    const folds = getMotifItem(state.scene)?.symmetry ?? state.brush.folds;
    setFolds(folds + 1);
  });

  els.btnMirror.addEventListener('click', toggleMirror);
  els.btnGuides.addEventListener('click', toggleGuides);
  els.btnSnapPivot.addEventListener('click', snapPivotToCenter);
  els.btnCopyCss.addEventListener('click', handleCopyCss);
  els.btnExportSvg.addEventListener('click', handleExportSvg);

  // Palette Actions
  els.btnSwapBgAccent.addEventListener('click', () => {
    dispatchCommand({ type: 'swap_palette_roles', roleA: 'bg', roleB: 'accent' });
  });
  els.btnUseStarter.addEventListener('click', () => {
    const fallback = createFallbackPalette({
      hostname: STARTER_PALETTES[0].name,
      status: 'starter',
      presetId: STARTER_PALETTES[0].id,
      lowSeparation: false,
    });
    dispatchCommand({ type: 'apply_palette', palette: fallback });
  });

  // Lotus Ring Motif Sliders
  bindMotifSlider(
    els.sliderRadius,
    els.valRadius,
    (v) => `${Math.round(v)} px`,
    (v) => `${Math.round(v)} pixels`,
    (m, v) => {
      m.params.radius = v;
    },
    (v) => ({ params: { radius: v } })
  );

  bindMotifSlider(
    els.sliderHeight,
    els.valHeight,
    (v) => `${Math.round(v)} px`,
    (v) => `${Math.round(v)} pixels`,
    (m, v) => {
      m.params.height = v;
    },
    (v) => ({ params: { height: v } })
  );

  bindMotifSlider(
    els.sliderSharpness,
    els.valSharpness,
    (v) => `${Math.round(v * 100)}%`,
    (v) => `${Math.round(v * 100)}%`,
    (m, v) => {
      m.params.sharpness = v;
    },
    (v) => ({ params: { sharpness: v } })
  );

  bindMotifSlider(
    els.sliderFillOpacity,
    els.valFillOpacity,
    (v) => `${Math.round(v * 100)}%`,
    (v) => `${Math.round(v * 100)}%`,
    (m, v) => {
      m.params.fillOpacity = v;
    },
    (v) => ({ params: { fillOpacity: v } })
  );

  bindMotifSlider(
    els.sliderStrokeWidth,
    els.valStrokeWidth,
    (v) => `${v.toFixed(1)} px`,
    (v) => `${v.toFixed(1)} pixels`,
    (m, v) => {
      m.style.width = v;
    },
    (v) => ({ style: { width: v } })
  );

  // Ink Brush Controls
  els.sliderBrushSize.addEventListener('input', () => {
    state.brush.width = Number(els.sliderBrushSize.value);
    renderBrushControls();
  });
  els.sliderBrushOpacity.addEventListener('input', () => {
    state.brush.opacity = Number(els.sliderBrushOpacity.value);
    renderBrushControls();
  });
  els.btnClearInk.addEventListener('click', () => {
    dispatchCommand({ type: 'clear_group', groupId: 'ink' });
    announce('Cleared ink strokes');
  });

  // Group Visibility, Clear Motif & Opacity
  els.btnVisMotif.addEventListener('click', () => {
    const grp = getGroup(state.scene, 'motif');
    if (!grp) return;
    dispatchCommand({ type: 'set_group_props', groupId: 'motif', visible: !grp.visible });
  });
  els.btnClearMotif.addEventListener('click', () => {
    dispatchCommand({ type: 'clear_group', groupId: 'motif' });
    announce('Cleared motif group');
  });
  els.btnVisInk.addEventListener('click', () => {
    const grp = getGroup(state.scene, 'ink');
    if (!grp) return;
    dispatchCommand({ type: 'set_group_props', groupId: 'ink', visible: !grp.visible });
  });
  bindGroupOpacitySlider(els.sliderOpacityMotif, els.valOpacityMotif, 'motif');
  bindGroupOpacitySlider(els.sliderOpacityInk, els.valOpacityInk, 'ink');

  // Notify worker if this Studio tab navigates away or unloads
  window.addEventListener('pagehide', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'STUDIO_UNLOADING' });
    } catch {
      // Ignore during teardown
    }
  });

  // Keyboard Shortcuts (native Cmd/Ctrl+C strictly preserved)
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const isTextField =
      target instanceof HTMLElement &&
      (target.tagName === 'TEXTAREA' ||
        (target.tagName === 'INPUT' && target.type !== 'range' && target.type !== 'button'));

    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();

    if (mod && !event.altKey) {
      if (key === 'z' && !isTextField) {
        event.preventDefault();
        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (key === 'e' && !isTextField) {
        event.preventDefault();
        handleExportSvg();
        return;
      }
      return;
    }

    if (isTextField || event.altKey) return;

    if (event.key === '[') {
      event.preventDefault();
      adjustBrushSize(-1);
    } else if (event.key === ']') {
      event.preventDefault();
      adjustBrushSize(1);
    } else if (key === 'm') {
      event.preventDefault();
      toggleMirror();
    } else if (key === 'g') {
      event.preventDefault();
      toggleGuides();
    } else if (event.key === '0') {
      event.preventDefault();
      snapPivotToCenter();
    }
  });

  // Crisp High-DPI resize handling
  const ro = new ResizeObserver(() => {
    if (state.scene) {
      renderCanvasOnly();
    }
  });
  ro.observe(els.canvasFrame);

  // Synchronize live updates from Service Worker (including incoming toolbar page samples!)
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
          if (!isSelfOrigin) {
            state.previewScene = null;
          }
        }
      }
      showSaveError(message.saveError || null);
      if (!isSelfOrigin) {
        renderAll();
      }
    }
  });
}

async function init() {
  buildStaticControls();
  bindEvents();

  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATE', surface: 'studio' });
    if (res?.scene) {
      state.scene = res.scene;
      const motif = getMotifItem(state.scene);
      if (motif) {
        state.brush.mirror = motif.mirror !== false;
      }
      maybeConsumePendingUndo(res.pendingSampleUndo, res.scene);
      showSaveError(res.saveError || null);
      renderAll();
    }
  } catch (err) {
    console.error('[Radia Studio] Failed to load initial draft:', err);
  }
}

init();
