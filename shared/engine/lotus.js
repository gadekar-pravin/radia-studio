/**
 * Shared vector geometry builders for Lotus Ring motifs and pivot-relative ink strokes.
 * Generates pure SVG path `d` strings so Canvas 2D (Path2D) and SVG export execute the
 * exact same curves, symmetry transforms, caps, joins, and opacity.
 */

export const LOTUS_PRESETS = [
  {
    id: 'quiet-left-hero',
    name: 'Quiet Left',
    description: 'Calm left space for headlines with right-anchored geometry',
    pivot: { x: 1180, y: 250 },
    cssPosition: 'right center',
    motif: {
      symmetry: 12,
      mirror: true,
      params: {
        radius: 132,
        height: 158,
        sharpness: 0.62,
        fillOpacity: 0.14,
      },
      style: {
        strokeRole: 'accent',
        fillRole: 'secondary',
        width: 2.2,
      },
    },
  },
  {
    id: 'corner-bloom',
    name: 'Corner Bloom',
    description: 'Architectural bottom-right radial sweep for bold headers',
    pivot: { x: 1340, y: 410 },
    cssPosition: 'right bottom',
    motif: {
      symmetry: 16,
      mirror: true,
      params: {
        radius: 175,
        height: 190,
        sharpness: 0.56,
        fillOpacity: 0.15,
      },
      style: {
        strokeRole: 'accent',
        fillRole: 'secondary',
        width: 2.0,
      },
    },
  },
  {
    id: 'minimal-crest',
    name: 'Minimal Crest',
    description: 'Centered delicate emblem for symmetrical hero layouts',
    pivot: { x: 800, y: 250 },
    cssPosition: 'center',
    motif: {
      symmetry: 8,
      mirror: true,
      params: {
        radius: 96,
        height: 112,
        sharpness: 0.72,
        fillOpacity: 0.1,
      },
      style: {
        strokeRole: 'accent',
        fillRole: 'secondary',
        width: 1.8,
      },
    },
  },
  {
    id: 'twin-halo',
    name: 'Twin Halo',
    description: 'Dense 16-fold filigree ring balanced on the right third',
    pivot: { x: 1150, y: 250 },
    cssPosition: 'right center',
    motif: {
      symmetry: 16,
      mirror: true,
      params: {
        radius: 108,
        height: 168,
        sharpness: 0.44,
        fillOpacity: 0.17,
      },
      style: {
        strokeRole: 'accent',
        fillRole: 'secondary',
        width: 2.2,
      },
    },
  },
];

function fmt(n) {
  return Number(n.toFixed(2));
}

/**
 * Builds a single symmetrical lotus petal centered on +X axis, starting on baseRadius
 * and peaking at (baseRadius + height, 0).
 */
export function buildSinglePetalPath(baseRadius, height, halfAngleRad, sharpness) {
  const s = Math.max(0.1, Math.min(1.0, sharpness));
  const x0 = baseRadius * Math.cos(-halfAngleRad);
  const y0 = baseRadius * Math.sin(-halfAngleRad);
  const xEnd = baseRadius * Math.cos(halfAngleRad);
  const yEnd = baseRadius * Math.sin(halfAngleRad);
  const tipX = baseRadius + height;

  // Control points shape the petal from soft botanical arch (low s) to crisp lancet (high s)
  const bulgeR = baseRadius + height * (0.34 + (1 - s) * 0.24);
  const bulgeAngle = halfAngleRad * (1.05 - s * 0.28);
  const cp1x = bulgeR * Math.cos(-bulgeAngle);
  const cp1y = bulgeR * Math.sin(-bulgeAngle);

  const neckX = baseRadius + height * (0.72 + s * 0.18);
  const neckY = Math.abs(y0) * (0.58 * (1 - s * 0.62));

  const cp2x = neckX;
  const cp2y = -neckY;
  const cp3x = neckX;
  const cp3y = neckY;
  const cp4x = bulgeR * Math.cos(bulgeAngle);
  const cp4y = bulgeR * Math.sin(bulgeAngle);

  return [
    `M ${fmt(x0)} ${fmt(y0)}`,
    `C ${fmt(cp1x)} ${fmt(cp1y)} ${fmt(cp2x)} ${fmt(cp2y)} ${fmt(tipX)} 0`,
    `C ${fmt(cp3x)} ${fmt(cp3y)} ${fmt(cp4x)} ${fmt(cp4y)} ${fmt(xEnd)} ${fmt(yEnd)}`,
    'Z',
  ].join(' ');
}

export function buildCirclePath(r) {
  const rr = fmt(Math.max(1, r));
  return `M ${rr} 0 A ${rr} ${rr} 0 1 0 ${-rr} 0 A ${rr} ${rr} 0 1 0 ${rr} 0 Z`;
}

/**
 * Produces deterministic, ordered vector primitives for one `procedural_lotus` item,
 * all in local coordinates centered at (0, 0).
 */
export function buildLotusPrimitives(item) {
  const symmetry = Math.max(2, Math.min(24, Math.round(item.symmetry || 12)));
  const radius = Math.max(24, Math.min(420, Number(item.params?.radius ?? 132)));
  const height = Math.max(20, Math.min(360, Number(item.params?.height ?? 158)));
  const sharpness = Math.max(0.1, Math.min(1.0, Number(item.params?.sharpness ?? 0.62)));
  const fillOpacity = Math.max(0, Math.min(0.85, Number(item.params?.fillOpacity ?? 0.14)));
  const strokeWidth = Math.max(0.5, Math.min(12, Number(item.style?.width ?? 2.2)));
  const strokeRole = item.style?.strokeRole || 'accent';
  const fillRole = item.style?.fillRole || 'secondary';

  const sectorDeg = 360 / symmetry;
  const sectorRad = (Math.PI * 2) / symmetry;
  const outerHalfAngle = sectorRad * 0.56;
  const innerHalfAngle = sectorRad * 0.48;

  const outerPetalD = buildSinglePetalPath(radius * 0.64, height, outerHalfAngle, sharpness);
  const innerPetalD = buildSinglePetalPath(
    radius * 0.36,
    height * 0.58,
    innerHalfAngle,
    Math.min(1, sharpness + 0.08)
  );

  const primitives = [];

  // 1. Subtle outer halo orbit ring
  primitives.push({
    kind: 'ring',
    d: buildCirclePath(radius * 0.64 + height * 0.88),
    fillRole: null,
    fillOpacity: 0,
    strokeRole: fillRole,
    strokeWidth: Math.max(0.8, strokeWidth * 0.45),
    strokeOpacity: 0.22,
    rotateDeg: 0,
  });

  // 2. Secondary offset inner petal crown (rotated half-sector)
  for (let i = 0; i < symmetry; i++) {
    primitives.push({
      kind: 'inner-petal',
      d: innerPetalD,
      fillRole: strokeRole,
      fillOpacity: fillOpacity * 0.5,
      strokeRole: fillRole,
      strokeWidth: Math.max(0.9, strokeWidth * 0.68),
      strokeOpacity: 0.55,
      rotateDeg: i * sectorDeg + sectorDeg * 0.5,
    });
  }

  // 3. Primary outer lotus petals
  for (let i = 0; i < symmetry; i++) {
    primitives.push({
      kind: 'outer-petal',
      d: outerPetalD,
      fillRole,
      fillOpacity,
      strokeRole,
      strokeWidth,
      strokeOpacity: 0.92,
      rotateDeg: i * sectorDeg,
    });
  }

  // 4. Architectural concentric base & core rings
  primitives.push({
    kind: 'ring',
    d: buildCirclePath(radius * 0.64),
    fillRole: null,
    fillOpacity: 0,
    strokeRole,
    strokeWidth: Math.max(1, strokeWidth * 0.72),
    strokeOpacity: 0.55,
    rotateDeg: 0,
  });

  primitives.push({
    kind: 'ring',
    d: buildCirclePath(radius * 0.26),
    fillRole: fillRole,
    fillOpacity: fillOpacity * 0.7,
    strokeRole: fillRole,
    strokeWidth: Math.max(0.9, strokeWidth * 0.65),
    strokeOpacity: 0.72,
    rotateDeg: 0,
  });

  return primitives;
}

/**
 * Builds a smooth quadratic midpoint SVG path string from pivot-relative points [{ dx, dy }].
 */
export function buildStrokePath(points) {
  if (!Array.isArray(points) || points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${fmt(p.dx)} ${fmt(p.dy)} L ${fmt(p.dx + 0.01)} ${fmt(p.dy)}`;
  }
  if (points.length === 2) {
    return `M ${fmt(points[0].dx)} ${fmt(points[0].dy)} L ${fmt(points[1].dx)} ${fmt(points[1].dy)}`;
  }
  const cmds = [`M ${fmt(points[0].dx)} ${fmt(points[0].dy)}`];
  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.dx + next.dx) / 2;
    const midY = (curr.dy + next.dy) / 2;
    cmds.push(`Q ${fmt(curr.dx)} ${fmt(curr.dy)} ${fmt(midX)} ${fmt(midY)}`);
  }
  const last = points[points.length - 1];
  cmds.push(`L ${fmt(last.dx)} ${fmt(last.dy)}`);
  return cmds.join(' ');
}
