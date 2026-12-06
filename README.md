# Radia Studio

**Turn page colors into editable geometric SVG and CSS header patterns.**

`Chrome 116+` · `Manifest V3` · `Zero Build / Zero Dependencies` · `100% Local (Zero-LLM)`

Radia Studio is a zero-build, Manifest V3 Chrome Extension (Chrome 116+) for designers and frontend developers. Click the toolbar icon on any website to sample its live DOM colors into semantic palette roles, preview a headline-ready `1600×500` geometric Lotus Ring header right beside the page in the Chrome Side Panel, refine symmetry and mirrored freehand ink in the Full-Page Studio, and export clean SVG or copy-ready responsive CSS in seconds.

## Demo

https://github.com/user-attachments/assets/c1e5a616-aa2a-4716-9fb4-846441b5253c

A 54-second end-to-end walkthrough: sampling `stripe.com`, swapping background and accent with Corner Bloom in the Side Panel, adjusting symmetry folds and sketching mirrored coral ink with instant undo/redo in the Full-Page Studio, and pasting the self-contained CSS into wide desktop (`1440×300`) and narrow mobile (`420×380`) hero layouts.

[Download MP4 (6.5 MB)](https://github.com/gadekar-pravin/demo-video/raw/main/docs/radia-studio-demo.mp4) · Recorded automatically from [`radia-studio.demo.json`](https://github.com/gadekar-pravin/demo-video/blob/main/examples/radia-studio.demo.json) using [demo-video](https://github.com/gadekar-pravin/demo-video).

---

## Key Features

### 1. Browser-Native Page Color Sampling
- **Single-Gesture Sample & Open:** Clicking the Radia Studio toolbar icon opens the Side Panel and samples the active tab in the same user gesture.
- **CSS Color 4 Support:** Parses standard `rgb()`/`rgba()` as well as modern browser-computed spaces (`oklch()`, `oklab()`, `lab()`, `lch()`, `color(display-p3 ...)`, `hsl()`, CSS gradients, borders, visible text, and inline SVG fills/strokes).
- **Accent-Weighted Role Extraction:** Separately weights visible interactive accents (buttons, links, CTAs, badges) from large neutral backgrounds, perceptually clusters near-duplicates, and maps results to four semantic roles: `bg`, `accent`, `secondary`, and `ink`.
- **Honest Edge-Case Handling:** Never invents fake hexes. On near-monochrome or image-led pages, keeps raw swatches visible, guarantees readable contrast, and surfaces a 1-click **Use Starter Palette** fallback. On restricted pages (`chrome://`, Chrome Web Store, PDFs), clearly labels the state and loads a curated starter palette.
- **Non-Destructive Resampling:** Sampling a new site updates only the palette on your active composition—preserving custom petal counts, pivot placement, and drawn ink strokes—as a single undoable action.
- **1-Click Swaps & Starters:** Swap `bg` ↔ `accent` in one click, assign any sampled swatch to any semantic role, or choose from four built-in starter palettes (*Obsidian Indigo*, *Midnight Coral*, *Emerald Slate*, *Editorial Ivory*).

### 2. Headline-Ready Lotus Ring Presets
Four wide-header (`1600×500` / `16:5`) layout presets engineered to frame hero typography cleanly:

| Preset | Focal Pivot | CSS `background-position` | Intended Layout |
| :--- | :--- | :--- | :--- |
| **Quiet Left** *(Default)* | `(1180, 250)` | `right center` | Calm left space for left-aligned headlines and CTAs |
| **Corner Bloom** | `(1320, 420)` | `right bottom` | Architectural bottom-right radial sweep |
| **Minimal Crest** | `(800, 250)` | `center` | Symmetrical emblem for centered hero text |
| **Twin Halo** | `(1150, 250)` | `right center` | Dense 16-fold filigree ring balanced on the right third |

### 3. Full-Page Studio Editor
Click **Edit in Studio** from the Side Panel to open the active draft in a dedicated full-page workspace with live cross-surface sync:
- **Parametric Lotus Ring Controls:** Adjust symmetry folds (`2–24`, with quick pills for `6`, `8`, `12`, `16`), ring radius, petal height, sharpness, fill opacity, stroke width, and `strokeRole` / `fillRole` bindings.
- **Mirrored Freehand Ink Brush:** Draw smooth constant-width quadratic curves mirrored across all symmetry wedges with optional kaleidoscope reflection, configurable brush size, opacity, and palette role.
- **Shared Composition Pivot:** Drag the blue pivot handle directly on the canvas (or snap to center) to reposition the entire Lotus Ring and all pivot-relative ink strokes together as a single undoable command.
- **Ordered Groups & Bounded History:** Toggle visibility, adjust isolated group opacity (`0–100%`), or clear the fixed `motif` (bottom) and `ink` (top) groups. Bounded 50-step in-memory Undo/Redo with autosave to `chrome.storage.local`.

### 4. Shared-Geometry SVG & Responsive CSS Export
Canvas 2D previews and SVG exports execute the exact same path generation (`shared/engine/lotus.js`), symmetry transforms, round caps/joins, and isolated group opacity:
- **Download SVG:** Clean, human-readable `<svg viewBox="0 0 1600 500">` with a background `<rect>`, `<g id="group-motif">`, and `<g id="group-ink">`.
- **Copy CSS:** Generates a drop-in `.hero-banner` rule containing `min-height: 280px`, `background-color`, a percent-encoded `data:image/svg+xml` URI, `background-size: cover`, and preset-aware `background-position`.

```css
.hero-banner {
  min-height: 280px;
  background-color: #0B1120;
  background-image: url("data:image/svg+xml,...");
  background-size: cover;
  background-position: right center;
  background-repeat: no-repeat;
}
```

---

## Installation (Load Unpacked)

Radia Studio uses vanilla ES modules and requires **no build step or npm dependencies**.

1. Clone or download this repository.
2. Open Chrome (version **116 or newer**) and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the `radia-studio` directory (the folder containing `manifest.json`).
5. *(Recommended)* Pin **Radia Studio** to the Chrome toolbar so you can sample any page in one click.

---

## Quick Usage

1. Navigate to any website whose colors you want to match.
2. Click the **Radia Studio** toolbar icon to open the Side Panel and sample the page.
3. Toggle the **Headline overlay**, try different **Layout Presets**, or click **Swap BG ↔ Accent** to dial in contrast.
4. Click **Copy CSS** or **Download SVG** directly from the Side Panel—or click **Edit in Studio** to fine-tune geometry, drag the pivot, and sketch mirrored ink accents.
5. Open [`demo/header-preview.html`](demo/header-preview.html) in your browser and paste the copied CSS (`Cmd/Ctrl + V`) to test responsive framing across **Wide Shallow (`1440×300`)**, **Narrow Tall (`420×380`)**, and **Fluid Viewport** modes.

---

## Keyboard Shortcuts

| Shortcut | Surface | Action |
| :--- | :--- | :--- |
| `Cmd/Ctrl + Z` | Side Panel & Studio | Undo |
| `Cmd/Ctrl + Shift + Z` | Side Panel & Studio | Redo |
| `Cmd/Ctrl + E` | Studio | Export editable `.svg` |
| `[` / `]` | Studio | Decrease / increase ink brush size |
| `M` | Studio | Toggle kaleidoscope mirror |
| `G` | Studio | Toggle radial symmetry & frame guides |
| `0` | Studio | Snap composition pivot to center `(800, 250)` |

*Native `Cmd/Ctrl + C` is strictly preserved across all surfaces.*

---

## Architecture & Project Structure

Radia Studio is built around a **command-driven JSON Scene Graph (`schemaVersion: 1`)** with a serialized service-worker draft writer so the Side Panel, Full-Page Studio, and future agentic tool-calling workflows all operate through the same pure, validated command interface (`shared/engine/commands.js`).

```text
radia-studio/
├── manifest.json                   # MV3 manifest (Chrome 116+, minimal permissions)
├── background/
│   └── service-worker.js           # Action click handler, DOM sampler injection, serialized draft store & message router
├── sidepanel/
│   ├── sidepanel.html              # Companion Side Panel UI
│   ├── sidepanel.css               # Obsidian chrome-isolated styling
│   └── sidepanel.js                # Preview, palette role editing, presets, export & Studio handoff
├── studio/
│   ├── studio.html                 # Full-Page Studio editor UI
│   ├── studio.css                  # Full-screen canvas & right inspector styling
│   └── studio.js                   # Interactive canvas drawing, pivot dragging, shortcuts & live sync
├── shared/
│   ├── engine/
│   │   ├── scene-graph.js          # Schema v1 validation, default scene builder, 50-step history manager
│   │   ├── commands.js             # Pure command reducer (apply_palette, set_motif_params, add_stroke, set_pivot, ...)
│   │   ├── lotus.js                # Parametric Lotus Ring & quadratic stroke SVG path builders + 4 presets
│   │   ├── palette-roles.js        # Perceptual color clustering, contrast checks, role mapping & starter palettes
│   │   ├── renderer.js             # High-DPI Canvas 2D renderer with isolated group opacity & non-exported guides
│   │   └── svg-exporter.js         # Shared-geometry SVG serializer & percent-encoded CSS hero snippet builder
│   ├── storage/
│   │   └── draft-store.js          # chrome.storage.local draft persistence & chrome.storage.session metadata
│   └── styles/
│       └── design-tokens.css       # Fixed-contrast obsidian UI design tokens
├── demo/
│   ├── header-preview.html         # Standalone responsive CSS hero integration test page
│   └── header-preview.js           # Auto-apply pasted CSS & viewport frame switcher
├── icons/                          # Extension icons (16, 48, 128 px)
├── docs/
│   └── m3-verification.md          # End-to-end Milestone 3 verification matrix & parity measurements
└── spec.md                         # Full product & technical specification
```

### Supported Scene Commands (`shared/engine/commands.js`)
Every edit routes through `executeCommand(scene, command)`:
- `apply_palette`, `swap_palette_roles`, `set_palette_role`
- `apply_preset`, `set_motif_params`
- `add_stroke`, `delete_item`, `clear_group`
- `set_pivot`, `reset_pivot`
- `set_group_props`, `set_title`

---

## Permissions & Privacy

Radia Studio requests only the minimal Manifest V3 permissions required for its workflow—no `<all_urls>`, no `tabs` permission, no background tracking, and no external network requests.

| Permission | Why It Is Needed |
| :--- | :--- |
| `activeTab` | Grants temporary access to the active tab *only* when you explicitly click the toolbar icon. |
| `scripting` | Injects the self-contained DOM color sampler (`samplePageColors`) into the active tab on click. |
| `sidePanel` | Opens the companion Side Panel alongside the sampled webpage. |
| `storage` | Persists the active draft in `chrome.storage.local` and ephemeral tab/undo state in `chrome.storage.session`. |

All color sampling, vector rendering, and SVG/CSS exports run **100% locally** in your browser.

---

## Documentation & Verification

- **Product & Technical Spec:** [`spec.md`](spec.md)
- **Verification Record:** [`docs/m3-verification.md`](docs/m3-verification.md) — covers Canvas 2D vs. SVG pixel parity (`1600×500`), responsive CSS framing in `demo/header-preview.html`, cross-surface concurrency/persistence, edge-case sampling fixtures, contrast isolation, and `prefers-reduced-motion` compliance.

---

Built by **Pravin Gadekar** · Demo video automated with [demo-video](https://github.com/gadekar-pravin/demo-video).
