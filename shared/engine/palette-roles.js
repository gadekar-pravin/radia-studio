/**
 * Palette role extraction, perceptual clustering, contrast checks, and curated starter palettes.
 * Never invents fake sampled hexes: keeps raw swatches faithful to DOM findings and allows
 * semantic roles (bg, accent, secondary, ink) to share colors cleanly on low-color pages.
 */

export const STARTER_PALETTES = [
  {
    id: 'obsidian-indigo',
    name: 'Obsidian Indigo',
    swatches: ['#0B1120', '#6366F1', '#38BDF8', '#F8FAFC'],
    roles: {
      bg: '#0B1120',
      accent: '#6366F1',
      secondary: '#38BDF8',
      ink: '#F8FAFC',
    },
  },
  {
    id: 'midnight-coral',
    name: 'Midnight Coral',
    swatches: ['#12131A', '#FF5C5C', '#F59E0B', '#F8FAFC'],
    roles: {
      bg: '#12131A',
      accent: '#FF5C5C',
      secondary: '#F59E0B',
      ink: '#F8FAFC',
    },
  },
  {
    id: 'emerald-slate',
    name: 'Emerald Slate',
    swatches: ['#071A19', '#10B981', '#5EEAD4', '#ECFDF5'],
    roles: {
      bg: '#071A19',
      accent: '#10B981',
      secondary: '#5EEAD4',
      ink: '#ECFDF5',
    },
  },
  {
    id: 'editorial-ivory',
    name: 'Editorial Ivory',
    swatches: ['#FAF8F5', '#2563EB', '#0EA5E9', '#111827'],
    roles: {
      bg: '#FAF8F5',
      accent: '#2563EB',
      secondary: '#0EA5E9',
      ink: '#111827',
    },
  },
];

export function normalizeHex(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9A-F]{3}$/.test(trimmed)) {
    return (
      '#' +
      trimmed[1] +
      trimmed[1] +
      trimmed[2] +
      trimmed[2] +
      trimmed[3] +
      trimmed[3]
    );
  }
  return null;
}

export function hexToRgb(hex) {
  const norm = normalizeHex(hex) || '#000000';
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex(r, g, b) {
  const toByte = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

export function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const linear = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Redmean perceptual RGB distance (0..~765). Threshold ~36 cleanly merges near-duplicates.
 */
export function colorDistance(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const rMean = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
}

export function isVividAccent(hex) {
  const { s, l } = hexToHsl(hex);
  return s >= 0.24 && l >= 0.14 && l <= 0.86;
}

export function isNeutralColor(hex) {
  const { s, l } = hexToHsl(hex);
  return s < 0.18 || l <= 0.1 || l >= 0.92;
}

export function pickReadableTextColor(bgHex) {
  return contrastRatio(bgHex, '#F8FAFC') >= contrastRatio(bgHex, '#0F172A')
    ? '#F8FAFC'
    : '#0F172A';
}

export function createFallbackPalette({
  hostname = '',
  status = 'starter',
  presetId = 'obsidian-indigo',
  sampledAt = Date.now(),
  lowSeparation = false,
  tabId = null,
  windowId = null,
} = {}) {
  const preset =
    STARTER_PALETTES.find((p) => p.id === presetId) || STARTER_PALETTES[0];
  return {
    source: {
      hostname,
      status,
      lowSeparation,
      sampledAt,
      tabId: typeof tabId === 'number' ? tabId : null,
      windowId: typeof windowId === 'number' ? windowId : null,
    },
    swatches: [...preset.swatches],
    roles: { ...preset.roles },
  };
}

/**
 * Clusters raw DOM color candidates into up to 6 distinct swatches and assigns
 * semantic roles (bg, accent, secondary, ink) with separate weighting for visible accents
 * versus large neutral surfaces.
 *
 * @param {Array<{hex: string, surfaceWeight?: number, accentWeight?: number, textWeight?: number}>} candidates
 * @param {{hostname?: string, status?: string, sampledAt?: number}} meta
 */
export function buildPaletteFromCandidates(candidates = [], meta = {}) {
  const hostname = meta.hostname || '';
  const sampledAt = meta.sampledAt || Date.now();

  // Merge exact hex matches first
  const merged = new Map();
  for (const item of candidates) {
    const hex = normalizeHex(item?.hex);
    if (!hex) continue;
    const prev = merged.get(hex) || {
      hex,
      surfaceWeight: 0,
      accentWeight: 0,
      textWeight: 0,
    };
    prev.surfaceWeight += Number(item.surfaceWeight || 0);
    prev.accentWeight += Number(item.accentWeight || 0);
    prev.textWeight += Number(item.textWeight || 0);
    merged.set(hex, prev);
  }

  const entries = Array.from(merged.values());
  if (entries.length === 0) {
    return createFallbackPalette({
      hostname,
      status: 'fallback',
      lowSeparation: true,
      sampledAt,
    });
  }

  // Enrich with HSL and combined salience
  for (const e of entries) {
    const hsl = hexToHsl(e.hex);
    e.hsl = hsl;
    e.vivid = isVividAccent(e.hex);
    e.neutral = isNeutralColor(e.hex);
    const chromaBoost = e.vivid ? 1 + hsl.s * 2.2 : 0.35;
    e.accentScore = e.accentWeight * chromaBoost + (e.vivid ? e.surfaceWeight * 0.12 : 0);
    e.surfaceScore = e.surfaceWeight * (e.neutral ? 1.35 : 0.85);
    e.totalScore = e.surfaceScore + e.accentScore * 1.6 + e.textWeight * 0.7;
  }

  // Cluster near-duplicates perceptually (prefer vivid representative when clustering accents)
  entries.sort((a, b) => b.totalScore - a.totalScore);
  const clusters = [];
  const MERGE_DISTANCE = 36;

  for (const entry of entries) {
    let matched = null;
    for (const cluster of clusters) {
      if (colorDistance(cluster.hex, entry.hex) < MERGE_DISTANCE) {
        matched = cluster;
        break;
      }
    }
    if (!matched) {
      clusters.push({ ...entry });
    } else {
      matched.surfaceWeight += entry.surfaceWeight;
      matched.accentWeight += entry.accentWeight;
      matched.textWeight += entry.textWeight;
      matched.surfaceScore += entry.surfaceScore;
      matched.accentScore += entry.accentScore;
      matched.totalScore += entry.totalScore;
      // Preserve higher-chroma representative inside vivid clusters
      if (entry.vivid && (!matched.vivid || entry.hsl.s > matched.hsl.s + 0.08)) {
        matched.hex = entry.hex;
        matched.hsl = entry.hsl;
        matched.vivid = entry.vivid;
        matched.neutral = entry.neutral;
      }
    }
  }

  // 1. Choose background surface candidate
  const bySurface = [...clusters].sort((a, b) => b.surfaceScore - a.surfaceScore);
  const bgCluster = bySurface[0];
  const bg = bgCluster.hex;

  // 2. Choose visible accent candidates (separate from bg)
  const accentCandidates = clusters
    .filter((c) => c.hex !== bg)
    .sort((a, b) => {
      const aContrastOk = contrastRatio(bg, a.hex) >= 1.85 ? 1 : 0.25;
      const bContrastOk = contrastRatio(bg, b.hex) >= 1.85 ? 1 : 0.25;
      const aVividBoost = a.vivid ? 2.4 : 0.7;
      const bVividBoost = b.vivid ? 2.4 : 0.7;
      const scoreA = (a.accentScore + a.totalScore * 0.15) * aContrastOk * aVividBoost;
      const scoreB = (b.accentScore + b.totalScore * 0.15) * bContrastOk * bVividBoost;
      return scoreB - scoreA;
    });

  // 3. Build up to 6 honest swatches (never invent colors)
  const orderedSwatches = [bg];
  const pushUnique = (hex) => {
    if (!hex || orderedSwatches.length >= 6) return;
    if (!orderedSwatches.includes(hex)) {
      orderedSwatches.push(hex);
    }
  };

  // Prioritize up to 3 vivid accents so signature page accents are immediately visible
  for (const c of accentCandidates) {
    if (c.vivid && orderedSwatches.length < 4) {
      pushUnique(c.hex);
    }
  }

  // Add highest-contrast text/ink color if distinct
  const byContrast = clusters
    .filter((c) => c.hex !== bg)
    .sort((a, b) => contrastRatio(bg, b.hex) - contrastRatio(bg, a.hex));
  if (byContrast[0]) {
    pushUnique(byContrast[0].hex);
  }

  // Fill remaining slots (up to 6) with strongest remaining clusters
  for (const c of clusters) {
    pushUnique(c.hex);
  }

  // 4. Assign semantic roles (roles may share swatches when < 4 distinct colors exist)
  let accent = accentCandidates[0]?.hex || bg;
  const secondaryCandidate = accentCandidates.find(
    (c) =>
      c.hex !== accent &&
      colorDistance(c.hex, accent) >= 42 &&
      contrastRatio(bg, c.hex) >= 1.5
  );
  let secondary = secondaryCandidate?.hex || byContrast.find((c) => c.hex !== accent)?.hex || accent;
  let ink = byContrast[0]?.hex || accent;

  // 5. Check separation on near-monochrome / low-color pages
  const accentContrast = contrastRatio(bg, accent);
  const inkContrast = contrastRatio(bg, ink);
  const bestContrast = Math.max(accentContrast, inkContrast);
  const lowSeparation = orderedSwatches.length < 2 || bestContrast < 2.2;

  // Guarantee the motif never renders completely invisible on a 1-color or ultra-low-contrast sample
  if (accentContrast < 1.45) {
    const safeForeground = pickReadableTextColor(bg);
    if (inkContrast >= 2.2) {
      accent = ink;
      secondary = ink;
    } else {
      accent = safeForeground;
      secondary = safeForeground;
      ink = safeForeground;
    }
  } else if (inkContrast < 2.0) {
    ink = pickReadableTextColor(bg);
  }

  return {
    source: {
      hostname,
      status: meta.status || (orderedSwatches.length <= 1 ? 'limited' : 'sampled'),
      lowSeparation,
      sampledAt,
      tabId: typeof meta.tabId === 'number' ? meta.tabId : null,
      windowId: typeof meta.windowId === 'number' ? meta.windowId : null,
    },
    swatches: orderedSwatches,
    roles: {
      bg,
      accent,
      secondary,
      ink,
    },
  };
}
