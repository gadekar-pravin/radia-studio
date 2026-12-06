/**
 * Versioned JSON Scene Graph (schemaVersion: 1), validation, role resolution,
 * and bounded in-memory Undo/Redo history manager.
 */

import { LOTUS_PRESETS } from './lotus.js';
import { createFallbackPalette, normalizeHex } from './palette-roles.js';

export const SCHEMA_VERSION = 1;
export const CANVAS_WIDTH = 1600;
export const CANVAS_HEIGHT = 500;
export const DEFAULT_HISTORY_LIMIT = 50;

export function cloneScene(scene) {
  return structuredClone(scene);
}

export function createDefaultScene(palette = null, presetId = 'quiet-left-hero') {
  const preset =
    LOTUS_PRESETS.find((p) => p.id === presetId) || LOTUS_PRESETS[0];
  const activePalette = palette ? structuredClone(palette) : createFallbackPalette();
  const hostLabel = activePalette.source?.hostname
    ? `${activePalette.source.hostname} Header`
    : 'Radia Header';

  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 1,
    id: 'draft_active',
    title: hostLabel,
    titleCustomized: false,
    presetId: preset.id,
    canvas: {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      coordSystem: 'top-left-px',
      pivot: { ...preset.pivot },
      cssPosition: preset.cssPosition,
    },
    palette: activePalette,
    groups: [
      {
        id: 'motif',
        name: 'Motif',
        visible: true,
        opacity: 1.0,
        items: [
          {
            id: 'lotus_1',
            type: 'procedural_lotus',
            symmetry: preset.motif.symmetry,
            mirror: preset.motif.mirror,
            params: { ...preset.motif.params },
            style: { ...preset.motif.style },
          },
        ],
      },
      {
        id: 'ink',
        name: 'Ink',
        visible: true,
        opacity: 1.0,
        items: [],
      },
    ],
  };
}

export function resolveRoleColor(scene, roleOrHex) {
  if (!roleOrHex) return '#F8FAFC';
  const roles = scene?.palette?.roles || {};
  if (roles[roleOrHex]) return roles[roleOrHex];
  return normalizeHex(roleOrHex) || roles.accent || '#6366F1';
}

export function getGroup(scene, groupId) {
  return scene?.groups?.find((g) => g.id === groupId) || null;
}

export function validateScene(raw) {
  if (!raw || typeof raw !== 'object') {
    return createDefaultScene();
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return createDefaultScene();
  }
  const fallback = createDefaultScene();
  const scene = cloneScene(raw);

  scene.revision = Number.isInteger(scene.revision) && scene.revision > 0 ? scene.revision : 1;
  scene.id = typeof scene.id === 'string' && scene.id ? scene.id : 'draft_active';
  scene.title = typeof scene.title === 'string' && scene.title.trim() ? scene.title.trim() : fallback.title;
  scene.titleCustomized = Boolean(raw.titleCustomized);
  scene.presetId = typeof scene.presetId === 'string' ? scene.presetId : 'quiet-left-hero';

  scene.canvas = {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    coordSystem: 'top-left-px',
    pivot: {
      x: clampNum(scene.canvas?.pivot?.x, 0, CANVAS_WIDTH, fallback.canvas.pivot.x),
      y: clampNum(scene.canvas?.pivot?.y, 0, CANVAS_HEIGHT, fallback.canvas.pivot.y),
    },
    cssPosition:
      typeof scene.canvas?.cssPosition === 'string'
        ? scene.canvas.cssPosition
        : fallback.canvas.cssPosition,
  };

  // Validate palette
  const roles = scene.palette?.roles || fallback.palette.roles;
  scene.palette = {
    source: {
      hostname: String(scene.palette?.source?.hostname || ''),
      status: String(scene.palette?.source?.status || 'starter'),
      lowSeparation: Boolean(scene.palette?.source?.lowSeparation),
      sampledAt: Number(scene.palette?.source?.sampledAt || Date.now()),
      tabId: typeof scene.palette?.source?.tabId === 'number' ? scene.palette.source.tabId : null,
      windowId:
        typeof scene.palette?.source?.windowId === 'number' ? scene.palette.source.windowId : null,
    },
    swatches: Array.isArray(scene.palette?.swatches) && scene.palette.swatches.length > 0
      ? scene.palette.swatches.map(normalizeHex).filter(Boolean).slice(0, 6)
      : [...fallback.palette.swatches],
    roles: {
      bg: normalizeHex(roles.bg) || fallback.palette.roles.bg,
      accent: normalizeHex(roles.accent) || fallback.palette.roles.accent,
      secondary: normalizeHex(roles.secondary) || fallback.palette.roles.secondary,
      ink: normalizeHex(roles.ink) || fallback.palette.roles.ink,
    },
  };

  // Ensure both fixed ordered groups exist
  const motifGroup = Array.isArray(scene.groups)
    ? scene.groups.find((g) => g.id === 'motif')
    : null;
  const inkGroup = Array.isArray(scene.groups)
    ? scene.groups.find((g) => g.id === 'ink')
    : null;

  scene.groups = [
    {
      id: 'motif',
      name: 'Motif',
      visible: motifGroup?.visible !== false,
      opacity: clampNum(motifGroup?.opacity, 0, 1, 1),
      items: Array.isArray(motifGroup?.items)
        ? motifGroup.items
        : fallback.groups[0].items,
    },
    {
      id: 'ink',
      name: 'Ink',
      visible: inkGroup?.visible !== false,
      opacity: clampNum(inkGroup?.opacity, 0, 1, 1),
      items: Array.isArray(inkGroup?.items) ? inkGroup.items : [],
    },
  ];

  return scene;
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Bounded in-memory undo/redo stack (default 50 entries).
 */
export function createHistoryManager(maxSteps = DEFAULT_HISTORY_LIMIT) {
  const past = [];
  const future = [];

  return {
    push(previousScene) {
      if (!previousScene) return;
      past.push(cloneScene(previousScene));
      if (past.length > maxSteps) {
        past.shift();
      }
      future.length = 0;
    },
    canUndo() {
      return past.length > 0;
    },
    canRedo() {
      return future.length > 0;
    },
    peekUndo() {
      return past.length > 0 ? cloneScene(past[past.length - 1]) : null;
    },
    peekRedo() {
      return future.length > 0 ? cloneScene(future[future.length - 1]) : null;
    },
    undo(currentScene) {
      if (past.length === 0) return null;
      const previous = past.pop();
      if (currentScene) {
        future.push(cloneScene(currentScene));
      }
      return previous;
    },
    redo(currentScene) {
      if (future.length === 0) return null;
      const next = future.pop();
      if (currentScene) {
        past.push(cloneScene(currentScene));
      }
      return next;
    },
    clear() {
      past.length = 0;
      future.length = 0;
    },
    size() {
      return { past: past.length, future: future.length };
    },
  };
}
