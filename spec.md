# Product & Technical Specification: **Radia Studio**

> **Store Title:** `Radia Studio — Page Colors to SVG Patterns`
> **Tagline:** *"Turn page colors into editable geometric patterns."*
> **Assignment Context:** Chrome Extension (Manifest V3, Chrome 116+) — Zero-LLM, zero-bundler build focused on real-world designer/developer utility, standout obsidian UI craft, and a command-driven vector architecture ready for future agentic tool-calling modules.

---

## 1. Product Positioning & Upgrade Over *Mandala Maker*

The original **Mandala Maker** extension already offers basic mirroring, movable centers, brushes, shadows, and static patterns on a standalone raster canvas. Rather than competing on brush count or novelty features, **Radia Studio** upgrades the entire **browser-to-asset workflow**: turning a live webpage's colors into an editable SVG/CSS header graphic while the reference page is still in view.

| Capability | Original *Mandala Maker* | **Radia Studio (v1)** |
| :--- | :--- | :--- |
| **Core Workflow** | Standalone drawing page | **1-Click Toolbar Sample → Side Panel Header Preview → Copy CSS / Edit in Studio** |
| **Color Intelligence** | Manual picker only | **Visible-Accent DOM Sampler** + semantic roles (`bg`, `accent`, `secondary`, `ink`) + **1-Click Role Swap** |
| **Drawing & Geometry** | Destructive flat raster canvas | **Command-Driven Vector Scene Graph (JSON)** with editable Lotus Ring, mirrored Ink brush, and bounded Undo/Redo |
| **Exports** | Basic raster save | **Shared-Geometry Editable SVG** & **Copy-Ready Responsive CSS Hero Snippet** |
| **Permissions & Privacy** | Standalone page | Minimal MV3 permissions (`activeTab`, `scripting`, `sidePanel`, `storage`) — **no `<all_urls>` or `tabs`** |

> [!TIP]
> **Agent-Ready Architecture (Zero LLM Required in v1):** Every UI action routes through validated scene commands (`apply_palette`, `set_motif_params`, `set_palette_role`, `swap_palette_roles`, `add_stroke`, `set_pivot`, `undo`, `redo`) over a versioned JSON scene graph with stable item IDs and palette-role bindings. Future AI modules can call those exact commands directly.

---

## 2. Target User & Core Jobs-to-Be-Done

**Primary User:** Designers and frontend developers building a landing page, documentation header, or client prototype who want a brand-matched geometric hero graphic in under 60 seconds.

1. **Instant Header Without Drawing (Side Panel — Milestone 1):** Click the toolbar icon on a reference site → immediately inspect sampled page colors applied to a headline-ready wide Lotus Ring header preview → swap background/accent roles if needed → click **Copy CSS** (or **Download SVG**) and paste straight into a page.
2. **Custom Geometric Refinement (Full Studio — Milestone 2):** When a custom accent is needed, click **Edit in Studio** to open that exact composition full-screen, adjust Lotus Ring geometry or pivot placement, draw mirrored freehand ink curves, undo/redo freely, and export the updated SVG/CSS.

---

## 3. v1 Scope Discipline (Keep / Simplify / Defer)

To ensure Milestone 1 ships fast and every shipped interaction is rock-solid, v1 enforces strict scope boundaries:

| Keep (Core v1) | Simplify (Focused v1 Contract) | Defer (v2+ Backlog) |
| :--- | :--- | :--- |
| Toolbar click → sample → Side Panel preview → Studio handoff (M2) | **1 editable generator** (Lotus Ring) with 3–4 headline-ready starter presets + **1 brush** (constant-width Ink with symmetry folds and kaleidoscope mirror — **no glow**) | Spirograph, Fibonacci Dot Spiral, Sacred Polygon Web; Tapered Ink, Neon/Glow effects, Calligraphic Ribbon, Stipple Dots, Twin Sacred Line |
| Editable SVG & Copy CSS from one shared vector geometry | **1 wide header frame (`1600×500` / `16:5`)** with explicit preview and CSS hero sizing; optional PNG only if core SVG/CSS are rock-solid | 4K wallpaper / Notion / LinkedIn export suites, WebM timelapse capture |
| Undo/redo & crash/close recovery | **1 autosaved draft**, serialized draft writer, bounded in-memory undo history (max 50 steps), and **2 ordered groups** (`motif`, `ink`) | 8-layer manager, blend modes (`screen`/`overlay`), local multi-artwork gallery, replay scrubber |
| Immediate visual feedback on sample & draw | **1 restrained motif reveal animation** (respecting `prefers-reduced-motion`) | Zen focus timer, continuous rotation mode, Web Audio soundscapes |

**Milestone 1 Exit Criterion:** A first-time user can sample a real website and paste an attractive, headline-ready header into a webpage entirely from the Side Panel in under 60 seconds, without opening Studio or needing coaching.

---

## 4. Core Features Specification

### 4.1 Browser-Native Page Color Sampling ("Page Colors")
* **Honest Labeling:** Results are labeled **Page colors** (never "exact brand palette"), because DOM computed styles capture CSS fills, backgrounds, borders, and text—not dominant colors baked into photographs, `<video>`, or `<canvas>`.
* **Single-Gesture Toolbar Sampling:** Clicking the extension icon opens the Side Panel and samples the active tab in the same user gesture (see Section 6.3).
* **First Sample vs. Subsequent Samples (Non-Destructive Rule):**
  * **First sample** (when no draft exists yet) initializes the default headline-ready Lotus Ring composition using the sampled palette.
  * **Subsequent samples** on a second site **recolor the existing composition** via `apply_palette`—preserving custom petal counts, pivot placement, and drawn ink strokes—and push **one undoable command** onto the history stack. Users can still choose a starter preset or click Reset to start fresh.
* **Accent-Weighted Extraction:**
  * Scans a bounded set of visible elements (capped at ~300 above-the-fold/prioritized nodes: `body`, headers, buttons, links, CTAs, badges, headings, borders, and inline SVG fills) while skipping transparent (`alpha === 0`), hidden, or zero-area elements.
  * Weights visible interactive accents (higher chroma + CTA/button/link signals) separately from large neutral backgrounds so a single coral CTA on a mostly white site is captured reliably.
  * Clusters near-duplicates perceptually, preserves at least one usable neutral surface, and **accepts fewer than 6 distinct colors** cleanly without inventing placeholder hexes.
* **Low-Color / Monochrome Rule & Role Mapping:**
  * Maps sampled colors to four semantic roles: `bg`, `accent`, `secondary`, and `ink`.
  * When fewer than 4 distinct swatches exist, **roles may share colors** (e.g., `accent` and `ink` sharing the strongest contrasting swatch) while keeping all raw sampled swatches visible and clickable.
  * Runs a contrast/separation check between `bg` and foreground roles (`accent`/`ink`). If a near-monochrome or image-led page yields poor visual separation, the panel renders an honest preview of the sampled result (using a guaranteed readable luminance fallback if `bg` and foreground would otherwise be identical), keeps the original swatches visible, and surfaces a clearly labeled 1-click **Use Starter Palette** button.
  * Provides a **1-click Swap Background ↔ Accent** control (plus direct swatch click to assign any role) that immediately recolors the active motif.
* **Graceful Edge Cases:**
  * **Tab Switch:** Retains the previously sampled palette labeled with its source hostname (e.g., `stripe.com`) and prompts: *"Click the Radia Studio toolbar icon to sample this tab."*
  * **Restricted Pages (`chrome://`, Chrome Web Store, PDFs):** Clearly labels the state (*Starter palette — restricted page*) and loads a curated studio starter palette rather than failing silently.

### 4.2 Headline-Ready Lotus Ring Presets & Generator
* Presets are designed around real web headers where text lives on the left and geometry frames the right (rather than placing dense centered lines directly behind a headline):
  1. **Quiet Left Hero *(Default)*:** Off-center Lotus Ring anchored on the right third (`pivot: { x: 1180, y: 250 }`), leaving the left side calm and readable for a headline, subtitle, and CTA.
  2. **Corner Bloom:** Larger-radius Lotus Ring anchored near the bottom-right edge (`pivot: { x: 1320, y: 420 }`) for an editorial sweep.
  3. **Minimal Crest:** Clean centered Lotus Ring (`pivot: { x: 800, y: 250 }`) with sparse thin strokes suited for centered hero text.
  4. **Twin Petal Halo:** Layered delicate petal proportions with subtle fill opacity for darker header themes.
* Selecting a preset updates the Lotus Ring parameters and `pivot` while preserving user ink unless explicitly cleared.
* **Editable Parameters (in Studio):**
  * Symmetry folds / petal count (`2–24`; quick presets `6`, `8`, `12`, `16`)
  * Ring radius & petal height
  * Petal curvature / sharpness (`0.1–1.0`)
  * Fill opacity, stroke width, and palette role bindings (`strokeRole`, `fillRole`)

### 4.3 Symmetry Engine, Pivot Semantics & Ink Brush (Studio — Milestone 2)
* **Radial Symmetry Controls:**
  * Configurable **2 to 24 symmetry folds** + **Kaleidoscope Mirror Toggle** (mirrors each wedge across its bisector).
  * **Shared Composition Pivot (`canvas.pivot`):** All Lotus Ring geometry and all freehand ink stroke coordinates are stored **relative to `canvas.pivot`** (`{ dx, dy }`). Dragging the pivot (or calling `set_pivot(x, y)`) moves the **entire composition**—keeping ink accents registered with the Lotus Ring as the user nudges the motif away from headline text. `set_pivot` is a single undoable command; a 1-click **Snap to Center** button resets to `(800, 250)`.
  * **Smart Guide Overlay:** Hairline radial spokes + wide-header frame (`1600×500`) visible on canvas, never included in exports.
* **Constant-Width Ink Brush:**
  * Fluid freehand curves rendered instantaneously across all mirrored wedges with uniform stroke width, `round` line caps, and `round` line joins.
  * Configurable stroke width, opacity, and palette role (`accent`, `secondary`, `ink`).
  * No glow/blur filter in v1, guaranteeing crisp, predictable SVG rendering without filter-region clipping artifacts.

### 4.4 Ordered Groups & Bounded History
* **Two Fixed Ordered Groups:**
  1. `motif` (bottom) — holds editable Lotus Ring items.
  2. `ink` (top) — holds freehand mirrored ink strokes.
* Per-group controls: **Show/Hide**, **Opacity (0–100%)**, and **Clear group**.
* **Bounded Undo / Redo:** Up to **50 command steps** (`Cmd/Ctrl + Z`, `Cmd/Ctrl + Shift + Z`) held in memory for instant response without bloating `chrome.storage.local`.

### 4.5 Export Suite & Verifiable Rendering Guarantee
Both the **Copy CSS** snippet and **Download SVG** export read from the exact same scene geometry module:
* **Shared Rendering Guarantee:** Preview Canvas 2D and SVG export share the exact same path generation (`lotus.js`), symmetry & mirror transforms around `canvas.pivot`, stroke widths, `linecap="round"`, `linejoin="round"`, and group opacity.
  * *Verification test:* Compare Canvas 2D preview and exported `.svg` at the exact same `1600×500` dimensions, then test responsive CSS cropping separately.
* **Editable SVG Export:**
  * Clean, human-readable `<svg viewBox="0 0 1600 500" xmlns="http://www.w3.org/2000/svg">` with `<rect>` background (bound to `palette.roles.bg`), `<g id="group-motif">`, and `<g id="group-ink">`.
* **Copy CSS Hero Snippet:**
  * Generates a copy-ready CSS rule with `background-color`, a properly URI-encoded inline SVG data URI (`background-image: url("data:image/svg+xml,...")` with `#` encoded as `%23` and reserved characters escaped), explicit hero framing, and a sensible `min-height` so pasting onto an empty container renders visibly right away:
    ```css
    .hero-banner {
      min-height: 280px;
      background-color: #0A2540;
      background-image: url("data:image/svg+xml,...");
      background-size: cover;
      background-position: right center;
      background-repeat: no-repeat;
    }
    ```
  * *Responsive Framing Note:* Because `background-size: cover` crops when the receiving container's aspect ratio differs from `16:5`, presets anchored on the right default to `background-position: right center` (centered presets use `center`) so the motif stays framed across both wide-shallow headers (`1440×300`) and narrow-tall containers (`420×380`).

---

## 5. UI / UX Design System

### 5.1 Visual Language & Contrast Safety
* **Obsidian Studio Palette:** `#0A0C10` workspace canvas, `#12161F` solid inspector surface, `rgba(18, 22, 31, 0.84)` translucent top toolbar (`backdrop-filter: blur(12px)`), `1px solid rgba(255, 255, 255, 0.08)` hairlines, and high-contrast off-white typography (`#F3F4F6` / `#9CA3AF`).
* **Strict Chrome Isolation:** Sampled webpage colors are applied **exclusively to the artwork and palette swatches**—never to UI buttons, labels, borders, or keyboard focus outlines. All interactive controls and `:focus-visible` rings use a fixed, WCAG-compliant studio accent (`#60A5FA`) so sampling a pale yellow or near-black page can never make controls disappear.
* **Typography & Motion:** System geometric sans (`Inter`, `-apple-system`, sans-serif) with `font-variant-numeric: tabular-nums` for fold counts and dimensions. Respects `@media (prefers-reduced-motion: reduce)` by disabling the motif reveal animation.

### 5.2 Two-Surface Chrome Layout

```mermaid
flowchart LR
    Icon["Toolbar Icon Click (chrome.action.onClicked)"] --> SW["Service Worker (activeTab + Serialized Draft Writer)"]
    SW -->|"sidePanel.open() + samplePageColors()"| SP["Side Panel (Instant Asset Producer)"]
    SP -->|"Swap Roles / Preset"| Preview["Wide Header Preview (1600x500)"]
    Preview -->|"Primary CTA"| CSS["Copy CSS / Download SVG"]
    SP -.->|"Milestone 2: Edit in Studio"| Studio["Full-Page Studio (Tracked studioTabId)"]
    Studio <-->|"Serialized Draft Updates"| SW
```

1. **Chrome Side Panel (`sidepanel/sidepanel.html`) — Complete On Its Own (Milestone 1):**
   * **Header:** Brand mark + source hostname badge (e.g., `Page colors · stripe.com` or fallback label).
   * **Palette Strip:** Sampled swatches (1–6 colors) with role indicators (`BG`, `Accent`, `2nd`, `Ink`), a **1-click Swap BG ↔ Accent** button, and a **Use Starter Palette** pill when sampled separation is low.
   * **Wide Header Preview:** Live `16:5` canvas preview with optional toggle to preview sample headline overlay + starter preset pills directly underneath.
   * **Action Bar (beside/below preview):** Primary **Copy CSS** button and secondary **Download SVG** button.
   * **Milestone 2 addition:** Secondary **Edit in Studio** button (changes to **Focus Studio** when Studio already holds ownership of the draft, reusing that exact tab instead of opening duplicates).

2. **Full-Page Studio (`studio/studio.html`) — Single Focused Purpose (Milestone 2):**
   * **Two Control Surfaces Only** (keeping maximum canvas space for the signature mirrored drawing interaction):
     1. **One Translucent Top Toolbar:** Brand mark, editable Artwork Title, Undo/Redo, Symmetry Folds stepper (`6/8/12/16` + `2–24`), Mirror toggle, Guides toggle, Snap-to-Center pivot button, and primary **Copy CSS** / **Export SVG** actions.
     2. **One Solid Right Inspector:** Clean stacked sections—no duplicate generator buttons and no ambiguous "Sample Current Tab" button:
        * *Palette & Roles* (swatches + Swap BG ↔ Accent + Starter Palettes)
        * *Lotus Ring Motif* (preset pills, radius, height, sharpness, stroke/fill, role bindings)
        * *Ink Brush* (size, opacity, role binding, Clear Ink)
        * *Groups* (`Motif` and `Ink` visibility & opacity)
   * **Unsaved / Quota Failure Banner:** Non-dismissed inline warning banner if a `chrome.storage.local` write fails, surfacing the failure before the user closes Studio.

### 5.3 Keyboard Shortcuts (Studio — Milestone 2)
| Key | Action | Key | Action |
| :--- | :--- | :--- | :--- |
| `Cmd/Ctrl + Z` | Undo | `[` / `]` | Decrease / Increase ink brush size |
| `Cmd/Ctrl + Shift + Z` | Redo | `M` | Toggle Kaleidoscope Mirror |
| `G` | Toggle Symmetry & Frame Guides | `0` | Snap Symmetry Pivot to Center |
| `Cmd/Ctrl + E` | Download Editable SVG | *(Native `Cmd/Ctrl + C` preserved)* | Copy title, hex values, or selected text |

---

## 6. Technical Architecture (Chrome Manifest V3)

### 6.1 Stack Choice
* **Zero-bundler Vanilla ES Modules + Modern CSS + HTML5 Canvas 2D + Native SVG Serializer.**
  * Instant reload in `chrome://extensions`, direct code inspection by graders, zero external CDN dependencies, and 100% MV3 CSP compliant (no `eval`, no inline scripts or inline event handlers).
  * Bundle footprint will be measured once the core workflow is complete rather than enforced prematurely.

### 6.2 Directory Structure
```text
radia-studio/
├── manifest.json
├── icons/
│   ├── icon-16.png
│   ├── icon-48.png
│   └── icon-128.png
├── background/
│   └── service-worker.js          # chrome.action.onClicked, self-contained sampler, studioTabId tracking, serialized draft writer
├── shared/
│   ├── engine/
│   │   ├── scene-graph.js         # Schema v1 validation, defaults, bounded undo stack
│   │   ├── commands.js            # Validated scene mutations shared by UI & future agents
│   │   ├── lotus.js               # Editable Lotus Ring math + headline-ready presets
│   │   ├── palette-roles.js       # Accent/neutral weighting, low-color role mapping, contrast guard, fallbacks
│   │   ├── renderer.js            # High-DPI Canvas 2D renderer (motif, ink, guides, frame)
│   │   └── svg-exporter.js        # Shared-geometry SVG serializer + URI-encoded CSS hero snippet
│   ├── storage/
│   │   └── draft-store.js         # Serialized chrome.storage.local persistence & quota error handling
│   └── styles/
│       └── design-tokens.css      # Obsidian design tokens with contrast-isolated UI chrome
├── sidepanel/
│   ├── sidepanel.html
│   ├── sidepanel.css
│   └── sidepanel.js               # Instant palette swatches, role swap, preview, Copy CSS, Download SVG
├── studio/                        # (Added in Milestone 2)
│   ├── studio.html
│   ├── studio.css
│   └── studio.js                  # Full-page geometry & mirrored ink editor
└── demo/
    └── header-preview.html        # Prepared local page with real headline + CTA and wide/narrow resize test
```

### 6.3 Manifest V3 Permissions, Ownership & Concurrency Contract
```json
{
  "manifest_version": 3,
  "minimum_chrome_version": "116",
  "name": "Radia Studio — Page Colors to SVG Patterns",
  "version": "1.0.0",
  "description": "Turn page colors into editable geometric SVG and CSS header patterns.",
  "icons": {
    "16": "icons/icon-16.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "action": {
    "default_title": "Sample page colors in Radia Studio"
  },
  "side_panel": {
    "default_path": "sidepanel/sidepanel.html"
  },
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "permissions": [
    "activeTab",
    "scripting",
    "sidePanel",
    "storage"
  ]
}
```

> [!IMPORTANT]
> **Critical MV3 Engineering Rules:**
> * **Chrome 116+ & Explicit `chrome.action.onClicked`:** `chrome.sidePanel.open()` requires Chrome 116+. Do **not** set `openPanelOnActionClick: true` (Chromium returns early before granting `activeTab`). In `chrome.action.onClicked`, call `chrome.sidePanel.open({ tabId: tab.id })` synchronously in the user gesture and invoke `chrome.scripting.executeScript` on that tab via `activeTab`—eliminating `<all_urls>` and `tabs`.
> * **Self-Contained Injected Sampler:** The function passed to `chrome.scripting.executeScript({ func })` has zero imports or external closure variables; it returns raw weighted color candidates back to the service worker.
> * **Serialized Single-Draft Writer & Tab Tracking:** All draft mutations—whether from Side Panel edits, Studio pointer-up/slider commits, or incoming toolbar color samples—pass through **one serialized message queue in `background/service-worker.js`** (persisted to `chrome.storage.local` under a single key with a monotonically increasing `revision` counter). The service worker tracks the open Studio tab's `studioTabId` (persisted in `chrome.storage.session` so worker restarts stay consistent, and cleared on `chrome.tabs.onRemoved`). Clicking **Edit in Studio** when `studioTabId` is live focuses that existing tab instead of opening a second Studio. If a new page is sampled while Studio is open, the service worker applies `apply_palette` onto the latest committed revision and broadcasts the updated draft to both Studio and the Side Panel so neither surface can clobber the other.
> * **Quota & Save-Failure Handling:** `draft-store.js` catches `chrome.storage.local.set()` errors (e.g., exceeding Chrome's 10 MB `storage.local` quota during very long sessions), keeps the in-memory scene intact, and immediately displays a visible inline save-error alert before the user closes Studio.

### 6.4 Core Data Model (Agent-Ready JSON Scene Graph v1)
```json
{
  "schemaVersion": 1,
  "revision": 4,
  "id": "draft_active",
  "title": "Stripe Accent Header",
  "canvas": {
    "width": 1600,
    "height": 500,
    "coordSystem": "top-left-px",
    "pivot": { "x": 1180, "y": 250 },
    "cssPosition": "right center"
  },
  "palette": {
    "source": {
      "hostname": "stripe.com",
      "status": "sampled",
      "lowSeparation": false,
      "sampledAt": 1733452800000
    },
    "swatches": ["#0A2540", "#635BFF", "#00D4FF", "#F6F9FC"],
    "roles": {
      "bg": "#0A2540",
      "accent": "#635BFF",
      "secondary": "#00D4FF",
      "ink": "#F6F9FC"
    }
  },
  "groups": [
    {
      "id": "motif",
      "name": "Motif",
      "visible": true,
      "opacity": 1.0,
      "items": [
        {
          "id": "lotus_1",
          "type": "procedural_lotus",
          "symmetry": 12,
          "mirror": true,
          "params": {
            "radius": 170,
            "height": 115,
            "sharpness": 0.65,
            "fillOpacity": 0.16
          },
          "style": {
            "strokeRole": "accent",
            "fillRole": "secondary",
            "width": 2.5
          }
        }
      ]
    },
    {
      "id": "ink",
      "name": "Ink",
      "visible": true,
      "opacity": 1.0,
      "items": [
        {
          "id": "stroke_1",
          "type": "stroke",
          "brush": "constant_ink",
          "symmetry": 12,
          "mirror": true,
          "style": {
            "strokeRole": "ink",
            "width": 3,
            "opacity": 0.9
          },
          "points": [
            { "dx": 80, "dy": -60 },
            { "dx": 130, "dy": -100 },
            { "dx": 175, "dy": -75 }
          ]
        }
      ]
    }
  ]
}
```

**Validated Command Interface (`shared/engine/commands.js`):**
* `apply_palette(paletteData)` — updates swatches/roles while preserving existing motif parameters, pivot, and ink strokes (single undoable step).
* `swap_palette_roles(roleA, roleB)` — swaps two semantic roles (e.g., `bg` ↔ `accent`).
* `set_palette_role(role, hex)` — assigns a color to a role.
* `apply_preset(presetId)` — updates Lotus Ring parameters, `pivot`, and `cssPosition` while preserving ink.
* `set_motif_params(itemId, patch)` — updates Lotus Ring symmetry, radius, height, sharpness, or style without touching `ink`.
* `add_stroke(stroke)` / `delete_item(itemId)` / `clear_group(groupId)`
* `set_pivot(x, y)` / `reset_pivot()` — translates the shared composition pivot (both motif and pivot-relative ink move together; single undoable step).
* `set_group_props(groupId, { visible, opacity })`
* `undo()` / `redo()`

---

## 7. Phased Implementation Plan (Workflow-First)

1. **Milestone 1 — Standalone Side Panel & Browser-to-CSS Loop (Ship & Validate First):**
   * Scaffold MV3 extension (`manifest.json` with `minimum_chrome_version: "116"`, generated PNG icons, obsidian `design-tokens.css`).
   * Build `background/service-worker.js` with `chrome.action.onClicked` calling `chrome.sidePanel.open()` + self-contained `samplePageColors()` DOM extractor + serialized draft writer.
   * Implement `palette-roles.js` (accent/neutral weighting, low-color role sharing, contrast separation check, starter fallbacks), `lotus.js` (4 headline-ready presets including default *Quiet Left Hero*), `renderer.js`, `svg-exporter.js` (shared-geometry SVG + `%23`-encoded CSS hero snippet with `min-height`), `scene-graph.js`, `commands.js`, and `draft-store.js` (with quota-failure handling).
   * Build `sidepanel/` UI: hostname badge, swatches, 1-click **Swap BG ↔ Accent**, low-separation **Use Starter Palette** pill, live `16:5` wide-header preview (with optional sample headline overlay), preset pills, **Copy CSS**, and **Download SVG** *(no stubbed Studio button yet)*.
   * Build `demo/header-preview.html` with a real headline, subtitle, CTA, live CSS paste box, and preset container sizes (wide shallow `1440×300` and narrow tall `420×380`).
   * **Milestone 1 Validation:** Verify a first-time user can sample a real page and paste a headline-ready header into `demo/header-preview.html` in under 60 seconds without coaching.

2. **Milestone 2 — Full-Page Studio & Multi-Surface Ownership:**
   * Add `studioTabId` tracking (`chrome.storage.session` + `chrome.tabs.onRemoved`) and wire the **Edit in Studio** / **Focus Studio** button in the Side Panel.
   * Build `studio/` UI: obsidian canvas, single translucent top toolbar, single solid right inspector, Lotus Ring parameter sliders, constant-width mirrored Ink brush (pivot-relative `{ dx, dy }` points), draggable composition pivot + Snap-to-Center, guide/frame overlay, failed-save banner, and keyboard shortcuts (preserving native `Cmd/Ctrl + C`).

3. **Milestone 3 — Parity, Concurrency & Edge-Case Verification:**
   * **Shared-Geometry & Responsive Framing Tests:** Compare Canvas 2D preview and exported `.svg` at `1600×500` on an off-center mirrored ink stroke + Lotus Ring; then paste the copied CSS into `demo/header-preview.html` and verify both a wide-shallow header (`1440×300`) and a narrow-tall header (`420×380`) behind a real headline and CTA.
   * **Concurrency & Persistence Sequence:** Draw a stroke in Studio → sample a second website from the toolbar icon → close Studio → reopen/resume in Side Panel → confirm **both** the latest sampled palette and the drawn stroke survived intact, and confirm the recolor is undoable.
   * **Command & Pivot Tests:** Change Lotus Ring petals `12 → 8` via `set_motif_params` (ink preserved), move composition pivot via `set_pivot`, undo both steps, reload, and verify exact state recovery.
   * **Site Archetype & Accessibility Tests:** Verify (a) mostly neutral site with one vivid accent CTA, (b) near-monochrome / image-led site (low-separation starter offer), (c) restricted `chrome://` tab, (d) tab switch without toolbar click, (e) fixed focus rings under extreme sampled colors, and (f) `prefers-reduced-motion`.

---

## 8. 60-Second Assignment Demo Flow

1. **0:00–0:10 (Instant Browser Utility):** On a recognizable live website, click the **Radia Studio** toolbar icon. The Side Panel opens beside the page with **Page colors** already extracted and applied to the default *Quiet Left Hero* Lotus Ring preview.
2. **0:10–0:20 (Palette Control):** Click **Swap BG ↔ Accent** once (and preview a second preset) so the wide header recolors immediately while the source page remains visible beside it.
3. **0:20–0:35 (Signature Studio Interaction):** Click **Edit in Studio**. The exact composition opens full-screen; draw one fluid mirrored ink curve across the radial wedges and trigger instant Undo/Redo.
4. **0:35–0:50 (Asset Handoff):** Click **Copy CSS** and paste the generated hero snippet into the prepared local page (`demo/header-preview.html`) behind a real headline and CTA.
5. **0:50–1:00 (Proof in Production Layout):** Toggle `demo/header-preview.html` between a wide, shallow desktop header (`1440×300`) and a narrow, tall mobile/card header (`420×380`) to prove the generated geometric header stays legible and framed in real layout constraints.
