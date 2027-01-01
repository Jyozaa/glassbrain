# GlassBrain

**In-Browser 3D Glass Brain Twin** combining anatomical MRI segmentation, real-time EEG cortical source localization, and interactive biophysical perturbation testing.

> **Research & Educational Use Only — Not a Clinical Diagnostic Device.**
> GlassBrain is an open-source scientific visualization and computational modeling platform. It is not cleared, approved, or intended for clinical diagnosis, presurgical planning, or medical decision-making.

---

## Architecture: Coupled Dual-Engine Strategy

GlassBrain separates high-frame-rate cortical rendering from multi-planar anatomical volume inspection while keeping both strictly synchronized in **FreeSurfer Surface RAS** millimeter coordinates:

1. **Hero 3D Viewport (WebGL2 — Three.js + React Three Fiber v9 + Drei v10)**
   - Renders translucent cranial glass optics and real-time cortical activation shaders at 60–120 FPS with zero React `setState` calls inside `useFrame`.
   - Consumes a standardized binary geometry contract (`CorticalMeshData`: Surface RAS `positions`, `normals`, `indices`, `sulcalDepth`, and dynamic per-vertex `Float32Array` activations).
   - Phase 1 ships a deterministic dual-hemisphere gyral preview mesh; Phase 2 replaces it 1-for-1 with the exact MNE-Python exported `fsaverage` pial/inflated mesh without shader rewrites.
2. **Linked 2D/3D Anatomical MRI & Segmentation Drawer (architected now, wired in Phase 3)**
   - Reserved for **NiiVue** (`@niivue/niivue@next` v1.0 track) and **`@brainchop/core`** (WebGPU V4 + WebGL2 + threaded WASM CPU) inside the collapsible `Anatomy` drawer.
   - Configured today with strict COOP/COEP headers (`same-origin` / `require-corp`) so `SharedArrayBuffer` and multi-threaded WASM run out of the box.

## Repository Structure

```text
glassbrain/
├── frontend/               # Vite 8 + React 19 + R3F v9 + Tailwind v4 WebGL2 viewport
├── physics/                # Python 3.12+ MNE-Python verification & OpenNeuro tooling
├── .github/workflows/      # CI for frontend (typecheck, test, build) and physics (pytest)
├── SCOPE.md                # Frozen thesis, biophysical accuracy boundaries, validation gates
├── DESIGN_SYSTEM.md        # Matte obsidian visual grammar, CVD colormaps, motion spec
├── AI_USAGE.md             # Transparent JOSS-compliant AI disclosure log
├── CITATION.cff            # Citation File Format 1.2.0 metadata
├── CONTRIBUTING.md         # Contributor workflow & reproducibility rules
└── CODE_OF_CONDUCT.md      # Contributor Covenant v2.1
```

## Quickstart

### Frontend (`frontend/`)

Requires Node.js 22+ and npm.

```bash
cd frontend
npm ci
npm run dev       # Local server with COOP/COEP headers at http://localhost:5173
npm run typecheck # Strict TypeScript check
npm run test      # Vitest unit & smoke tests
npm run build     # Production build check
```

### Physics Workspace (`physics/`)

Requires Python 3.12+ (recommended via `uv`).

```bash
cd physics
uv venv --python 3.12
uv pip install -e ".[dev]"
.venv/bin/pytest -v
.venv/bin/python scripts/verify_dataset.py --help
```

## Roadmap

| Phase | Milestone | Status |
| --- | --- | --- |
| **Phase 1** | Repository foundation, JOSS governance, design system, dual-engine shell, GPU shader & motion sandbox, Python physics workspace, CI | In progress |
| **Phase 2** | `fsaverage` pial/inflated cortical mesh export, 3-shell BEM leadfield baking, MNE-Python inverse parity (`< 1e-5` relative L2 error) | Planned |
| **Phase 3** | Linked NiiVue NIfTI drawer & client-side `@brainchop/core` 18-class MRI segmentation synced to Surface RAS | Planned |
| **Phase 4** | Real-time EEG bandpass/spectral DSP & inverse solver in dedicated Web Workers (`< 10 ms/frame`) | Planned |
| **Phase 5** | Interactive biophysical perturbation, channel-dropout & conductivity sensitivity lab (BEM vs. FEM scope limits) | Planned |
| **Phase 6** | OpenNeuro `ds003768` & 7T EEG–fMRI benchmark validation, reproducibility bundle, and JOSS / Aperture Neuro submission | Planned |

## License

Released under the [MIT License](LICENSE). See [CITATION.cff](CITATION.cff) for citation metadata and [AI_USAGE.md](AI_USAGE.md) for transparent development disclosures.
