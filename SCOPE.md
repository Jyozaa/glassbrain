# GlassBrain Scientific Scope & Validation Specification

## 1. Frozen Project Thesis

GlassBrain investigates whether a browser-native, zero-install 3D cortical twin can render biophysically faithful EEG source localization and interactive perturbation experiments in real time without compromising numerical rigor, perceptual color honesty, or explicit reporting of inverse-problem uncertainty.

Target publication tracks:
- **Journal of Open Source Software (JOSS)** — reproducible dual-engine architecture, strict validation suite, transparent governance, and CI-verified packaging.
- **Aperture Neuro** — interactive neuroimaging methods & educational twin artifact.
- **Methods Benchmark Track** — browser-vs-MNE-Python numerical parity, Web Worker latency profiling, and multi-channel vs. low-density failure-mode characterization.

## 2. Explicit Physical Accuracy Boundaries of Scalp EEG

GlassBrain explicitly surfaces—rather than hides—the physical limits of scalp EEG source imaging:

1. **Conductivity Uncertainty (4.5–16.8 mm Localization Error):**
   - Head-tissue conductivity variability—especially the skull-to-brain conductivity ratio (commonly modeled from 1:15 to 1:80), skull spongiosa/compacta geometry, and CSF thickness—introduces irreducible localization uncertainty on the order of **4.5–16.8 mm** even with accurate anatomy and dense arrays.
2. **Deep-Source Attenuation & Depth Bias:**
   - Leadfield sensitivity decays rapidly with distance from scalp sensors. Subcortical, thalamic, brainstem, and deep mesial temporal generators suffer steep SNR attenuation and require explicit depth-weighting disclosures (e.g., sLORETA/eLORETA/dSPM normalization vs. unnormalized MNE).
3. **4-Channel Underdetermined Failure-Mode Framing:**
   - Solving thousands of cortical dipoles from 4 scalp electrodes is severely underdetermined. When low-density montages are explored in the Phase 5 Lab, GlassBrain frames them explicitly as *underdetermined failure-mode demonstrations* (comparing point-spread function blur and cross-talk against 32- and 64-channel arrays), never as diagnostic source maps.
4. **3-Shell BEM vs. FEM Lesion Conductivity Distinction:**
   - Standard 3-shell Boundary Element Method (BEM) head models assume piecewise-homogeneous, isotropic compartments (scalp, skull, brain).
   - Focal lesions, resection cavities, skull defects/burr holes, and white-matter anisotropy alter volume conduction in ways a homogeneous 3-shell BEM cannot capture; accurate modeling of such cases requires Finite Element Method (FEM) meshes with compartment-specific or anisotropic conductivity tensors.

## 3. Reference Open Datasets

Raw multi-gigabyte neuroimaging files are never committed to Git. Phase 2–6 validation benchmarks reference public, ethics-approved open datasets:

- **OpenNeuro `ds003768`** — Simultaneous 32-channel EEG and 3T BOLD fMRI across 33 subjects during resting state (eyes open/closed) and sleep. Primary Phase 2/6 benchmark for alpha-band cortical localization and EEG–fMRI concordance.
- **Zenodo 7T Simultaneous EEG–fMRI Reference** — High-field anatomical/functional reference dataset for spatial-resolution ceiling comparisons and deep/cortical contrast checks.

## 4. Quantitative Validation Gates

Every scientific phase must pass automated numeric gates before advancing:

| Metric | Gate | Verification Target |
| --- | --- | --- |
| **Forward & Inverse Parity** | `< 1e-5` relative L2 error | Browser matrix inverse output vs. `mne-python >= 1.13.2` reference (`MNE`, `dSPM`, `sLORETA`) |
| **Coordinate Alignment** | `< 0.01 mm` round-trip error | Surface RAS mm transform consistency across R3F viewport, `fsaverage`, and NiiVue |
| **Web Worker Frame Budget** | `< 10 ms` per frame | Per-frame bandpass + inverse matvec in dedicated worker on mid-tier laptop hardware |
| **Viewport Responsiveness** | `>= 60 FPS` sustained | Zero React `setState` in `useFrame`; shader/attribute mutation via transient Zustand refs |
| **Colormap Integrity** | Strict luminance monotonicity | Automated Vitest checks for `cividis` & `inferno`; zero-centered symmetry for `crameri_vik` |

## 5. Non-Clinical Disclaimer

GlassBrain is strictly for **research, methods benchmarking, and education**. It is not validated or approved for clinical diagnostics, seizure focus localization in patients, or surgical guidance.
