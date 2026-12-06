/**
 * Validated, pure command interface over Scene Graph v1.
 * Shared by Side Panel, Studio (Milestone 2), Service Worker sampling, and future AI agents.
 */

import { LOTUS_PRESETS } from './lotus.js';
import { contrastRatio, normalizeHex } from './palette-roles.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  cloneScene,
  getGroup,
} from './scene-graph.js';

const VALID_ROLES = new Set(['bg', 'accent', 'secondary', 'ink']);

function hasLowRoleSeparation(roles) {
  const accentC = contrastRatio(roles.bg, roles.accent);
  const inkC = contrastRatio(roles.bg, roles.ink);
  return Math.max(accentC, inkC) < 2.2;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Executes a validated command against a scene snapshot and returns { scene, changed }.
 * Pure function — never mutates the input scene.
 */
export function executeCommand(currentScene, command) {
  if (!currentScene || !command || typeof command.type !== 'string') {
    return { scene: currentScene, changed: false };
  }

  const next = cloneScene(currentScene);
  let changed = false;

  switch (command.type) {
    case 'apply_palette': {
      const p = command.palette;
      if (!p || !p.roles) break;
      const nextSwatches = Array.isArray(p.swatches)
        ? p.swatches.map(normalizeHex).filter(Boolean).slice(0, 6)
        : next.palette.swatches;

      const nextRoles = {
        bg: normalizeHex(p.roles.bg) || next.palette.roles.bg,
        accent: normalizeHex(p.roles.accent) || next.palette.roles.accent,
        secondary: normalizeHex(p.roles.secondary) || next.palette.roles.secondary,
        ink: normalizeHex(p.roles.ink) || next.palette.roles.ink,
      };

      next.palette = {
        source: {
          hostname: String(p.source?.hostname ?? next.palette.source.hostname),
          status: String(p.source?.status ?? 'sampled'),
          lowSeparation: Boolean(p.source?.lowSeparation),
          sampledAt: Number(p.source?.sampledAt || Date.now()),
          tabId: typeof p.source?.tabId === 'number' ? p.source.tabId : null,
          windowId: typeof p.source?.windowId === 'number' ? p.source.windowId : null,
        },
        swatches: nextSwatches.length > 0 ? nextSwatches : next.palette.swatches,
        roles: nextRoles,
      };

      // Update auto-generated title only if the user has not explicitly customized it
      if (p.source?.hostname && !next.titleCustomized) {
        next.title = `${p.source.hostname} Header`;
      }
      changed = true;
      break;
    }

    case 'swap_palette_roles': {
      const { roleA, roleB } = command;
      if (!VALID_ROLES.has(roleA) || !VALID_ROLES.has(roleB) || roleA === roleB) break;
      const tmp = next.palette.roles[roleA];
      next.palette.roles[roleA] = next.palette.roles[roleB];
      next.palette.roles[roleB] = tmp;
      next.palette.source.lowSeparation = hasLowRoleSeparation(next.palette.roles);
      changed = true;
      break;
    }

    case 'set_palette_role': {
      const { role, color } = command;
      const hex = normalizeHex(color);
      if (!VALID_ROLES.has(role) || !hex) break;
      if (next.palette.roles[role] !== hex) {
        next.palette.roles[role] = hex;
        next.palette.source.lowSeparation = hasLowRoleSeparation(next.palette.roles);
        changed = true;
      }
      break;
    }

    case 'apply_preset': {
      const preset = LOTUS_PRESETS.find((p) => p.id === command.presetId);
      if (!preset) break;
      next.presetId = preset.id;
      next.canvas.pivot = { ...preset.pivot };
      next.canvas.cssPosition = preset.cssPosition;
      const motifGroup = getGroup(next, 'motif');
      if (motifGroup) {
        const existingId = motifGroup.items[0]?.id || 'lotus_1';
        motifGroup.items = [
          {
            id: existingId,
            type: 'procedural_lotus',
            symmetry: preset.motif.symmetry,
            mirror: preset.motif.mirror,
            params: { ...preset.motif.params },
            style: { ...preset.motif.style },
          },
        ];
      }
      changed = true;
      break;
    }

    case 'set_motif_params': {
      const { itemId, patch } = command;
      const motifGroup = getGroup(next, 'motif');
      if (!motifGroup || !patch || typeof patch !== 'object') break;
      const item = motifGroup.items.find((it) => it.id === itemId) || motifGroup.items[0];
      if (!item) break;

      if (patch.symmetry !== undefined) {
        const val = Math.round(clamp(Number(patch.symmetry), 2, 24));
        if (val !== item.symmetry) {
          item.symmetry = val;
          changed = true;
        }
      }
      if (patch.mirror !== undefined) {
        const val = Boolean(patch.mirror);
        if (val !== item.mirror) {
          item.mirror = val;
          changed = true;
        }
      }
      if (patch.params && typeof patch.params === 'object') {
        if (patch.params.radius !== undefined) {
          const val = clamp(Number(patch.params.radius), 24, 420);
          if (val !== item.params.radius) {
            item.params.radius = val;
            changed = true;
          }
        }
        if (patch.params.height !== undefined) {
          const val = clamp(Number(patch.params.height), 20, 360);
          if (val !== item.params.height) {
            item.params.height = val;
            changed = true;
          }
        }
        if (patch.params.sharpness !== undefined) {
          const val = clamp(Number(patch.params.sharpness), 0.1, 1.0);
          if (val !== item.params.sharpness) {
            item.params.sharpness = val;
            changed = true;
          }
        }
        if (patch.params.fillOpacity !== undefined) {
          const val = clamp(Number(patch.params.fillOpacity), 0, 0.85);
          if (val !== item.params.fillOpacity) {
            item.params.fillOpacity = val;
            changed = true;
          }
        }
      }
      if (patch.style && typeof patch.style === 'object') {
        if (VALID_ROLES.has(patch.style.strokeRole) && patch.style.strokeRole !== item.style.strokeRole) {
          item.style.strokeRole = patch.style.strokeRole;
          changed = true;
        }
        if (VALID_ROLES.has(patch.style.fillRole) && patch.style.fillRole !== item.style.fillRole) {
          item.style.fillRole = patch.style.fillRole;
          changed = true;
        }
        if (patch.style.width !== undefined) {
          const val = clamp(Number(patch.style.width), 0.5, 12);
          if (val !== item.style.width) {
            item.style.width = val;
            changed = true;
          }
        }
      }
      break;
    }

    case 'add_stroke': {
      const inkGroup = getGroup(next, 'ink');
      const s = command.stroke;
      if (!inkGroup || !s || !Array.isArray(s.points) || s.points.length === 0) break;
      const id =
        typeof s.id === 'string' && s.id
          ? s.id
          : `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      inkGroup.items.push({
        id,
        type: 'stroke',
        brush: 'constant_ink',
        symmetry: Math.round(clamp(Number(s.symmetry ?? 12), 2, 24)),
        mirror: s.mirror !== false,
        style: {
          strokeRole: VALID_ROLES.has(s.style?.strokeRole) ? s.style.strokeRole : 'ink',
          width: clamp(Number(s.style?.width ?? 3), 0.5, 24),
          opacity: clamp(Number(s.style?.opacity ?? 0.9), 0.05, 1),
        },
        points: s.points.map((pt) => ({
          dx: Number(pt.dx),
          dy: Number(pt.dy),
        })),
      });
      changed = true;
      break;
    }

    case 'delete_item': {
      for (const group of next.groups) {
        const before = group.items.length;
        group.items = group.items.filter((it) => it.id !== command.itemId);
        if (group.items.length !== before) {
          changed = true;
          break;
        }
      }
      break;
    }

    case 'clear_group': {
      const group = getGroup(next, command.groupId);
      if (group && group.items.length > 0) {
        group.items = [];
        changed = true;
      }
      break;
    }

    case 'set_pivot': {
      const x = clamp(Number(command.x), 0, CANVAS_WIDTH);
      const y = clamp(Number(command.y), 0, CANVAS_HEIGHT);
      if (!Number.isFinite(x) || !Number.isFinite(y)) break;
      const rx = Math.round(x);
      const ry = Math.round(y);
      if (rx === next.canvas.pivot.x && ry === next.canvas.pivot.y) break;
      next.canvas.pivot = { x: rx, y: ry };
      // Align responsive CSS focal point with the pivot's horizontal third
      next.canvas.cssPosition =
        rx > CANVAS_WIDTH * 0.62
          ? ry > CANVAS_HEIGHT * 0.68
            ? 'right bottom'
            : 'right center'
          : rx < CANVAS_WIDTH * 0.38
            ? 'left center'
            : 'center';
      changed = true;
      break;
    }

    case 'reset_pivot': {
      const cx = CANVAS_WIDTH / 2;
      const cy = CANVAS_HEIGHT / 2;
      if (
        next.canvas.pivot.x === cx &&
        next.canvas.pivot.y === cy &&
        next.canvas.cssPosition === 'center'
      ) {
        break;
      }
      next.canvas.pivot = { x: cx, y: cy };
      next.canvas.cssPosition = 'center';
      changed = true;
      break;
    }

    case 'set_group_props': {
      const group = getGroup(next, command.groupId);
      if (!group) break;
      if (command.visible !== undefined) {
        const val = Boolean(command.visible);
        if (val !== group.visible) {
          group.visible = val;
          changed = true;
        }
      }
      if (command.opacity !== undefined) {
        const val = clamp(Number(command.opacity), 0, 1);
        if (val !== group.opacity) {
          group.opacity = val;
          changed = true;
        }
      }
      break;
    }

    case 'set_title': {
      const trimmed = String(command.title || '').trim();
      if (trimmed && trimmed !== next.title) {
        next.title = trimmed.slice(0, 80);
        next.titleCustomized = true;
        changed = true;
      }
      break;
    }

    default:
      break;
  }

  if (changed) {
    next.revision = (Number(currentScene.revision) || 0) + 1;
  }

  return { scene: next, changed };
}
