# AI Usage Disclosure

In accordance with Journal of Open Source Software (JOSS) transparency practices, this document discloses how AI coding assistance is used in GlassBrain.

## Ownership & Scientific Responsibility

- **Human Author / Maintainer:** Joemugen Hoga Kirana (`joemugen.k@gmail.com`) retains sole ownership of scientific scope, architectural decisions, biophysical assumptions, acceptance criteria, dataset curation, and publication claims.
- **No Unverified Scientific Claims:** All numerical metrics, biophysical accuracy boundaries, colormap properties, and validation gates are verified by deterministic automated tests, reproducible scripts, and human review before acceptance.

## Phase 1 Disclosure Log

| Date | Area | AI Assistance Used | Human Verification / Control |
| --- | --- | --- | --- |
| 2027-01-01 | Repository foundation & governance docs | Drafted initial scaffolding for `README.md`, `SCOPE.md`, `DESIGN_SYSTEM.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CITATION.cff`, and `.gitignore`. | Scope boundaries, publication tracks, non-clinical disclaimer, and authorship defined by maintainer. |
| 2027-01-01 | Frontend shell & WebGL2 shaders | Scaffolded Vite 8 + React 19 + R3F v9 + Tailwind v4 app, procedural preview cortex generator, custom GLSL cortical/Fresnel shaders, 256-entry CVD-safe colormap LUTs, Zustand store, and Vitest tests. | Verified via `tsc --noEmit`, `vitest run`, production `vite build`, COOP/COEP header check, and live browser inspection. |
| 2027-01-01 | Python physics workspace & CI | Scaffolded `physics/` (`pyproject.toml`, `contracts.py`, `bids_check.py`, `verify_dataset.py`, `pytest` suite) and `.github/workflows/ci.yml`. | Verified inside Python 3.12 `uv` virtualenv via `pytest` and CLI diagnostics. |
| 2027-01-01 | `fsaverage5` anatomy, DK atlas & CC0 mannequin glass head | Authored `bake_anatomy.py` and `fetch_mannequin.py` using FreeSurfer 6 `fsaverage` (via MNE-Python) and the CC0 1.0 sculpted mannequin head (`https://mint.gg/free-3d-models/mannequin-head`), plus two-pass crystal glass GLSL shaders. | Verified outward normals, cranial containment clearances, preserved `fsaveragePosition` coordinates, `pytest`, `vitest`, `vite build`, and multi-angle browser screenshots. |

## Policy Going Forward

Future phases will append entries here whenever AI tools materially assist with code generation, shader authoring, solver implementation, or documentation drafting.
