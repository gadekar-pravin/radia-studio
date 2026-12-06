/**
 * High-DPI Canvas 2D renderer sharing exact path strings, transforms, caps, joins,
 * and isolated group-level opacity with `svg-exporter.js`.
 */

import { buildLotusPrimitives, buildStrokePath } from './lotus.js';
import { CANVAS_HEIGHT, CANVAS_WIDTH, resolveRoleColor } from './scene-graph.js';

let groupScratchCanvas = null;

function getGroupScratch(width, height) {
  if (!groupScratchCanvas) {
    groupScratchCanvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : document.createElement('canvas');
  }
  if (groupScratchCanvas.width !== width || groupScratchCanvas.height !== height) {
    groupScratchCanvas.width = width;
    groupScratchCanvas.height = height;
  }
  return groupScratchCanvas;
}

/**
 * Renders the 1600×500 scene onto a target HTMLCanvasElement at crisp devicePixelRatio.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} scene
 * @param {{showGuides?: boolean, pixelRatio?: number}} [options]
 */
export function renderSceneToCanvas(canvas, scene, options = {}) {
  if (!canvas || !scene) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = options.pixelRatio || Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.round(rect.width || canvas.clientWidth || 320));
  const cssHeight = Math.max(1, Math.round(rect.height || canvas.clientHeight || 100));

  const targetW = Math.round(cssWidth * dpr);
  const targetH = Math.round(cssHeight * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const scaleX = targetW / CANVAS_WIDTH;
  const scaleY = targetH / CANVAS_HEIGHT;

  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  // 1. Background fill
  ctx.globalAlpha = 1;
  ctx.fillStyle = resolveRoleColor(scene, 'bg');
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const pivot = scene.canvas?.pivot || { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };

  // 2. Ordered groups (motif -> ink) with true isolated group opacity matching SVG <g opacity>
  for (const group of scene.groups || []) {
    if (!group.visible) continue;
    const groupAlpha = Math.max(0, Math.min(1, Number(group.opacity ?? 1)));
    if (groupAlpha <= 0) continue;

    if (groupAlpha < 1) {
      const scratch = getGroupScratch(targetW, targetH);
      const sctx = scratch.getContext('2d');
      if (sctx) {
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, targetW, targetH);
        sctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        sctx.translate(pivot.x, pivot.y);
        drawGroupItems(sctx, scene, group);
        sctx.restore();

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = groupAlpha;
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
        continue;
      }
    }

    ctx.save();
    ctx.translate(pivot.x, pivot.y);
    drawGroupItems(ctx, scene, group);
    ctx.restore();
  }

  // 3. Optional non-exported guides (used in Studio)
  if (options.showGuides) {
    drawGuides(ctx, scene, pivot);
  }

  ctx.restore();
}

function drawGroupItems(ctx, scene, group) {
  for (const item of group.items || []) {
    if (item.type === 'procedural_lotus') {
      drawLotusItem(ctx, scene, item);
    } else if (item.type === 'stroke') {
      drawStrokeItem(ctx, scene, item);
    }
  }
}

function drawLotusItem(ctx, scene, item) {
  const primitives = buildLotusPrimitives(item);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const p of primitives) {
    const path = new Path2D(p.d);
    ctx.save();
    if (p.rotateDeg) {
      ctx.rotate((p.rotateDeg * Math.PI) / 180);
    }

    if (p.fillRole && p.fillOpacity > 0) {
      ctx.globalAlpha = p.fillOpacity;
      ctx.fillStyle = resolveRoleColor(scene, p.fillRole);
      ctx.fill(path);
    }

    if (p.strokeRole && p.strokeWidth > 0 && p.strokeOpacity > 0) {
      ctx.globalAlpha = p.strokeOpacity;
      ctx.strokeStyle = resolveRoleColor(scene, p.strokeRole);
      ctx.lineWidth = p.strokeWidth;
      ctx.stroke(path);
    }
    ctx.restore();
  }
}

function drawStrokeItem(ctx, scene, item) {
  const d = buildStrokePath(item.points);
  if (!d) return;

  const path = new Path2D(d);
  const symmetry = Math.max(2, Math.min(24, Math.round(item.symmetry || 12)));
  const mirror = item.mirror !== false;
  const sectorRad = (Math.PI * 2) / symmetry;
  const strokeColor = resolveRoleColor(scene, item.style?.strokeRole || 'ink');
  const strokeWidth = Math.max(0.5, Number(item.style?.width ?? 3));
  const strokeOpacity = Math.max(0, Math.min(1, Number(item.style?.opacity ?? 0.9)));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.globalAlpha = strokeOpacity;

  for (let i = 0; i < symmetry; i++) {
    ctx.save();
    ctx.rotate(i * sectorRad);
    ctx.stroke(path);
    if (mirror) {
      ctx.scale(1, -1);
      ctx.stroke(path);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawGuides(ctx, scene, pivot) {
  const motifItem = scene.groups?.[0]?.items?.[0];
  const folds = Math.max(2, Math.min(24, Math.round(motifItem?.symmetry || 12)));
  const sectorRad = (Math.PI * 2) / folds;

  ctx.save();
  ctx.translate(pivot.x, pivot.y);
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 6]);

  for (let i = 0; i < folds; i++) {
    const angle = i * sectorRad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle) * 900, Math.sin(angle) * 900);
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.fillStyle = '#60A5FA';
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
