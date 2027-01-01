# GlassBrain Physics Workspace

Python 3.12+ reference verification workspace for GlassBrain.

- Verifies `mne >= 1.13.2`, `numpy`, `scipy`, and `nibabel` readiness for Phase 2 `fsaverage` BEM leadfield baking.
- Validates shared `SurfaceRAS` cortical mesh contracts (`src/glassbrain_physics/contracts.py`).
- Checks OpenNeuro `ds003768` BIDS metadata without downloading multi-gigabyte raw imaging payloads (`scripts/verify_dataset.py`).
- Fetches the CC0 1.0 sculpted glass mannequin head (`scripts/fetch_mannequin.py`) from [Mint](https://mint.gg/free-3d-models/mannequin-head) into gitignored `physics/assets/mannequin_head.glb` for aesthetic rendering, while preserving exact `fsaverage` Surface RAS coordinates (`fsaveragePosition`) for Phase 2 BEM physics.

```bash
uv venv --python 3.12
uv pip install -e ".[dev]"
.venv/bin/python scripts/fetch_mannequin.py
.venv/bin/python scripts/bake_anatomy.py
.venv/bin/pytest -v
.venv/bin/python scripts/verify_dataset.py
```
