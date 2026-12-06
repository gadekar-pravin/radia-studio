/**
 * Shared-geometry SVG serializer and responsive CSS hero background snippet generator.
 * Shares exact path `d` strings, transforms, line caps/joins, and opacity with renderer.js.
 */

import { buildLotusPrimitives, buildStrokePath } from './lotus.js';
import { CANVAS_HEIGHT, CANVAS_WIDTH, resolveRoleColor } from './scene-graph.js';

function escAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmt(n) {
  return Number(Number(n).toFixed(3));
}

/**
 * Serializes the JSON Scene Graph v1 into a clean, editable standalone SVG string.
 */
export function serializeSceneToSvg(scene) {
  const bg = resolveRoleColor(scene, 'bg');
  const pivot = scene.canvas?.pivot || { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}">`,
    `  <rect width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" fill="${escAttr(bg)}"/>`,
  ];

  for (const group of scene.groups || []) {
    if (!group.visible) continue;
    const groupAlpha = Math.max(0, Math.min(1, Number(group.opacity ?? 1)));
    if (groupAlpha <= 0) continue;

    const opacityAttr = groupAlpha < 1 ? ` opacity="${fmt(groupAlpha)}"` : '';
    lines.push(
      `  <g id="group-${escAttr(group.id)}" transform="translate(${fmt(pivot.x)} ${fmt(pivot.y)})"${opacityAttr}>`
    );

    for (const item of group.items || []) {
      if (item.type === 'procedural_lotus') {
        lines.push(...serializeLotusItem(scene, item));
      } else if (item.type === 'stroke') {
        lines.push(...serializeStrokeItem(scene, item));
      }
    }

    lines.push('  </g>');
  }

  lines.push('</svg>');
  return lines.join('\n');
}

function serializeLotusItem(scene, item) {
  const primitives = buildLotusPrimitives(item);
  const out = [`    <g id="${escAttr(item.id || 'lotus_1')}" stroke-linecap="round" stroke-linejoin="round">`];

  for (const p of primitives) {
    const attrs = [`d="${p.d}"`];

    if (p.rotateDeg) {
      attrs.push(`transform="rotate(${fmt(p.rotateDeg)})"`);
    }

    if (p.fillRole && p.fillOpacity > 0) {
      attrs.push(`fill="${escAttr(resolveRoleColor(scene, p.fillRole))}"`);
      if (p.fillOpacity < 1) {
        attrs.push(`fill-opacity="${fmt(p.fillOpacity)}"`);
      }
    } else {
      attrs.push('fill="none"');
    }

    if (p.strokeRole && p.strokeWidth > 0 && p.strokeOpacity > 0) {
      attrs.push(`stroke="${escAttr(resolveRoleColor(scene, p.strokeRole))}"`);
      attrs.push(`stroke-width="${fmt(p.strokeWidth)}"`);
      if (p.strokeOpacity < 1) {
        attrs.push(`stroke-opacity="${fmt(p.strokeOpacity)}"`);
      }
    } else {
      attrs.push('stroke="none"');
    }

    out.push(`      <path ${attrs.join(' ')}/>`);
  }

  out.push('    </g>');
  return out;
}

function serializeStrokeItem(scene, item) {
  const d = buildStrokePath(item.points);
  if (!d) return [];

  const symmetry = Math.max(2, Math.min(24, Math.round(item.symmetry || 12)));
  const mirror = item.mirror !== false;
  const sectorDeg = 360 / symmetry;
  const strokeColor = resolveRoleColor(scene, item.style?.strokeRole || 'ink');
  const strokeWidth = Math.max(0.5, Number(item.style?.width ?? 3));
  const strokeOpacity = Math.max(0, Math.min(1, Number(item.style?.opacity ?? 0.9)));

  const opacityAttr = strokeOpacity < 1 ? ` stroke-opacity="${fmt(strokeOpacity)}"` : '';
  const out = [
    `    <g id="${escAttr(item.id || 'stroke')}" fill="none" stroke="${escAttr(strokeColor)}" stroke-width="${fmt(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr}>`,
  ];

  for (let i = 0; i < symmetry; i++) {
    const angle = fmt(i * sectorDeg);
    out.push(`      <path d="${d}" transform="rotate(${angle})"/>`);
    if (mirror) {
      out.push(`      <path d="${d}" transform="rotate(${angle}) scale(1 -1)"/>`);
    }
  }

  out.push('    </g>');
  return out;
}

/**
 * Produces a valid, compact CSS data URI with `#`, `%`, quotes, and angle brackets
 * properly percent-encoded so browsers render it reliably in background-image.
 */
export function encodeSvgDataUri(svgString) {
  const compact = svgString
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const encoded = compact
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/"/g, "'")
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\?/g, '%3F')
    .replace(/\{/g, '%7B')
    .replace(/\}/g, '%7D');

  return `data:image/svg+xml,${encoded}`;
}

/**
 * Generates a drop-in, responsive CSS hero background snippet with explicit height
 * and preset-aware focal positioning.
 */
export function serializeSceneToCss(scene, selector = '.hero-banner') {
  const svg = serializeSceneToSvg(scene);
  const dataUri = encodeSvgDataUri(svg);
  const bg = resolveRoleColor(scene, 'bg');
  const position = scene.canvas?.cssPosition || 'right center';

  return [
    `${selector} {`,
    `  min-height: 280px;`,
    `  background-color: ${bg};`,
    `  background-image: url("${dataUri}");`,
    `  background-size: cover;`,
    `  background-position: ${position};`,
    `  background-repeat: no-repeat;`,
    `}`,
  ].join('\n');
}
