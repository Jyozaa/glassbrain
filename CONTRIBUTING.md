# Contributing to GlassBrain

Thank you for contributing to GlassBrain. We welcome contributions spanning neuroimaging physics, WebGL/GLSL visualization, DSP Web Workers, accessibility, and documentation.

## Development Workflow

1. Fork the repository and create a topic branch from `main`.
2. Ensure local checks pass before opening a pull request:
   - **Frontend:** `cd frontend && npm ci && npm run typecheck && npm run test && npm run build`
   - **Physics:** `cd physics && uv venv --python 3.12 && uv pip install -e ".[dev]" && .venv/bin/pytest -v`
3. Use [Conventional Commits](https://www.conventionalcommits.org/) (e.g., `feat(frontend): ...`, `fix(physics): ...`, `docs: ...`, `ci: ...`).

## Scientific & Engineering Standards

- **Never commit large raw neuroimaging files** (`.nii`, `.nii.gz`, `.edf`, `.fif`, `.bdf`, `.eeg`, etc.). Use lightweight metadata parsers or synthetic fixtures for unit tests.
- **Preserve perceptual color integrity:** Never introduce rainbow/`jet` colormaps. All new colormaps must pass luminance/CVD tests in `frontend/src/lib/colormaps.test.ts`.
- **Zero-jank rendering:** Do not call React `setState` inside `useFrame` or high-frequency `requestAnimationFrame` loops.
- **Numerical parity:** Changes affecting forward/inverse physics must include validation tests comparing browser results against MNE-Python reference outputs.
- **Transparent AI disclosure:** Record meaningful AI-assisted contributions in [AI_USAGE.md](AI_USAGE.md).

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
