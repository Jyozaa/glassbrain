# GlassBrain Physics Workspace

Python 3.12+ reference verification workspace for GlassBrain.

- Verifies `mne >= 1.13.2`, `numpy`, `scipy`, and `nibabel` readiness for Phase 2 `fsaverage` BEM leadfield baking.
- Validates shared `SurfaceRAS` cortical mesh contracts (`src/glassbrain_physics/contracts.py`).
- Checks OpenNeuro `ds003768` BIDS metadata without downloading multi-gigabyte raw imaging payloads (`scripts/verify_dataset.py`).

```bash
uv venv --python 3.12
uv pip install -e ".[dev]"
.venv/bin/pytest -v
.venv/bin/python scripts/verify_dataset.py
```
