# GlassBrain Design System

GlassBrain follows a **precision radiology / scientific-instrument** visual grammar inspired by Linear's typographic clarity, Blender's viewport discipline, and Teenage Engineering's restrained hardware ergonomics.

## 1. Anti-Slop Visual Rules

**Explicitly banned:**
- Neon purple, cyan, or pink gradients
- Glowing glassmorphism borders or drop-shadow halos
- Multi-card KPI dashboards or hero marketing banners
- Emoji clutter or pulsing SaaS status badges
- Rainbow / `jet` colormaps (perceptually non-uniform and colorblind-hostile)

**Required:**
- Calm, matte obsidian chrome where **UI stays neutral** and **color comes exclusively from scientific data**.
- **Canvas-First Rule:** At least **85% of the viewport** belongs to the unobstructed, full-bleed 3D Glass Brain canvas.
- Crisp `1px` hairlines (`rgba(255, 255, 255, 0.075)`) and restrained translucent backdrop blur solely on floating surfaces sitting above the 3D scene.

## 2. Color Tokens (Matte Obsidian & Graphite)

| Role | Token | Value |
| --- | --- | --- |
| Canvas Base | `--color-obsidian` | `#0B0D10` |
| Floating Surface | `--color-surface` | `#12151B` |
| Elevated Control | `--color-elevated` | `#191E26` |
| Primary Text | `--color-ink` | `#E6EAF0` |
| Muted Text | `--color-muted` | `#8A94A6` |
| Subtle Border | `--color-border-subtle` | `#252C38` |
| Hairline Overlay | `--color-hairline` | `rgba(255, 255, 255, 0.075)` |
| Interactive Accent | `--color-accent` | `#DCE3EE` |

## 3. Typography

Bundled locally via `@fontsource` so rendering works cleanly under strict `Cross-Origin-Embedder-Policy: require-corp`:

- **UI Labels & Headings:** `IBM Plex Sans` (weights 400, 500, 600)
- **Numeric Readouts & Telemetry:** `JetBrains Mono` (weights 400, 500) with `font-variant-numeric: tabular-nums` on every numeric value (FPS, playback time, frequency, threshold, vertex counts, coordinates) so glyphs never jitter horizontally during animation.

## 4. Scientific Colormaps (CVD-Safe & Perceptually Uniform)

All brain activation colors are sampled from verified 256-entry RGB lookup tables stored as GPU `DataTexture`s (`LinearFilter`, `ClampToEdgeWrapping`):

- **`cividis`** (Nuñez et al., 2018) — Default sequential colormap for positive band power / source amplitude. Optimized for deuteranopia/protanopia with strictly monotonic luminance.
- **`inferno`** (van der Walt & Smith, 2015) — High-contrast sequential alternative for cortical surges. Strictly monotonic luminance.
- **`crameri_vik`** (Crameri, 2018) — Symmetric diverging colormap centered strictly at zero for signed / perturbation-delta maps (`Perturbation Preview`).
- **`okabe_ito`** (Okabe & Ito, 2008) — 8-color qualitative palette reserved for EEG sensor and ROI signal traces in future phases.

## 5. Layout: Three Quiet Floating Anchors

1. **Minimal Top Bar (`44px`):** Quiet `GlassBrain` wordmark, single preset selector pill (`Alpha Surge Preview` | `Perturbation Preview`), compact `Preview Mesh` badge noting Phase 1 status, and Inspector Drawer toggle (`I`).
2. **Floating Bottom Transport Dock (centered):** Play/Pause (`Space`), continuous time scrubber with `tabular-nums` clock, segmented frequency-band pill (`Delta | Theta | Alpha | Beta`), and colormap switcher (`Cividis | Inferno | Vik`).
3. **Collapsible Right Inspector Drawer (`300px`):** Closed by default to maximize the canvas reading room; organized into three tabs (`View`, `Anatomy`, `Lab`) using progressive disclosure.

Quiet corner anchors:
- Bottom-left: single-line monospace HUD (`FPS · Surface RAS · Phase 1 Preview`).
- Bottom-right: compact colorbar legend matching the active GPU shader colormap.

## 6. Motion Architecture

- **WebGL Loop (60–120 FPS):** Zero React `setState` or Zustand `setState` inside `useFrame` or `requestAnimationFrame`. Transient `playbackClock`, shader uniforms, pulse rings, traveling signal arcs, time scrubber, and FPS DOM readouts mutate imperatively via refs.
- **UI Transitions (`motion/react`):** Restrained, critically damped scientific spring (`stiffness: 340, damping: 34, mass: 0.9`) — responsive and tactile, never bouncy.
- **Accessibility:** Root app is wrapped in `<MotionConfig reducedMotion="user">`; idle orbital camera drift and signal-arc velocity respect `prefers-reduced-motion`.
