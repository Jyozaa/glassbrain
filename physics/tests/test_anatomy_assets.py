"""Integrity tests for the baked FreeSurfer fsaverage5 anatomical binary assets (v2)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

ANATOMY_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "assets" / "anatomy"


def _signed_volume(verts: np.ndarray, tris: np.ndarray) -> float:
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    return float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)


def test_fsaverage5_manifest_and_sizes() -> None:
    manifest_path = ANATOMY_DIR / "manifest.json"
    assert manifest_path.is_file(), f"Missing {manifest_path}"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    assert manifest["dataset"] == "fsaverage5"
    assert manifest["coordinateFrame"] == "SurfaceRAS"
    assert manifest["cortex"]["vertexCount"] == 20484
    assert manifest["cortex"]["triangleCount"] == 40960
    assert manifest["atlas"]["count"] == 68
    assert manifest["headShell"]["triangleCount"] >= 10000
    assert len(manifest["headShell"]["neckFadeRange"]) == 2
    assert manifest["headShell"]["neckFadeRange"][0] < manifest["headShell"]["neckFadeRange"][1]
    assert manifest["hindbrain"]["cerebellum"]["triangleCount"] >= 2000
    assert manifest["hindbrain"]["brainstem"]["triangleCount"] >= 1000
    assert manifest["electrodes"]["count"] == 32
    assert manifest["totalBytesRaw"] < 4.5 * 1024 * 1024
    assert manifest["totalBytesGzip"] < 1.8 * 1024 * 1024


def test_fsaverage5_binary_geometry_and_alignment() -> None:
    manifest = json.loads((ANATOMY_DIR / "manifest.json").read_text(encoding="utf-8"))
    v_count = manifest["cortex"]["vertexCount"]
    lh_count = manifest["cortex"]["lhVertexCount"]
    t_count = manifest["cortex"]["triangleCount"]

    pial = np.fromfile(ANATOMY_DIR / "pial_positions.bin", dtype="<f4").reshape(v_count, 3)
    inflated = np.fromfile(ANATOMY_DIR / "inflated_positions.bin", dtype="<f4").reshape(v_count, 3)
    pial_nrm = np.fromfile(ANATOMY_DIR / "pial_normals.bin", dtype="<f4").reshape(v_count, 3)
    inf_nrm = np.fromfile(ANATOMY_DIR / "inflated_normals.bin", dtype="<f4").reshape(v_count, 3)
    tris = np.fromfile(ANATOMY_DIR / "indices.bin", dtype="<u4").reshape(t_count, 3)
    curv = np.fromfile(ANATOMY_DIR / "curv.bin", dtype="<f4")
    sulc = np.fromfile(ANATOMY_DIR / "sulc.bin", dtype="<f4")

    for arr in (pial, inflated, pial_nrm, inf_nrm, curv, sulc):
        assert np.all(np.isfinite(arr))

    assert tris.max() < v_count
    assert np.allclose(np.linalg.norm(pial_nrm, axis=1), 1.0, atol=1e-3)
    assert np.allclose(np.linalg.norm(inf_nrm, axis=1), 1.0, atol=1e-3)
    assert curv.min() >= -1.001 and curv.max() <= 1.001
    assert sulc.min() >= -1.001 and sulc.max() <= 1.001

    # Inflated hemispheres must remain separated medially with zero collision
    assert inflated[:lh_count, 0].max() < 0.0 < inflated[lh_count:, 0].min()

    # Outward triangle winding verified by positive signed volume on both hemispheres
    half_t = t_count // 2
    assert _signed_volume(pial, tris[:half_t]) > 0.0
    assert _signed_volume(pial, tris[half_t:]) > 0.0

    # Sculpted head shell checks (high-detail face/neck, not old 5120 BEM egg)
    hv = manifest["headShell"]["vertexCount"]
    ht = manifest["headShell"]["triangleCount"]
    head_pos = np.fromfile(ANATOMY_DIR / "head_positions.bin", dtype="<f4").reshape(hv, 3)
    head_nrm = np.fromfile(ANATOMY_DIR / "head_normals.bin", dtype="<f4").reshape(hv, 3)
    head_tris = np.fromfile(ANATOMY_DIR / "head_indices.bin", dtype="<u4").reshape(ht, 3)
    assert ht >= 10000
    assert np.all(np.isfinite(head_pos))
    assert np.allclose(np.linalg.norm(head_nrm, axis=1), 1.0, atol=1e-3)
    assert _signed_volume(head_pos, head_tris) > 0.0

    # Cortex, cerebellum, and brainstem must fit cleanly inside sculpted head bounds
    head_lo = head_pos.min(axis=0)
    head_hi = head_pos.max(axis=0)
    assert np.all(pial.min(axis=0) >= head_lo - 1.0)
    assert np.all(pial.max(axis=0) <= head_hi + 1.0)

    cb_meta = manifest["hindbrain"]["cerebellum"]
    cb_pos = np.fromfile(ANATOMY_DIR / "cerebellum_positions.bin", dtype="<f4").reshape(cb_meta["vertexCount"], 3)
    cb_nrm = np.fromfile(ANATOMY_DIR / "cerebellum_normals.bin", dtype="<f4").reshape(cb_meta["vertexCount"], 3)
    cb_tris = np.fromfile(ANATOMY_DIR / "cerebellum_indices.bin", dtype="<u4").reshape(cb_meta["triangleCount"], 3)
    assert np.all(np.isfinite(cb_pos))
    assert np.allclose(np.linalg.norm(cb_nrm, axis=1), 1.0, atol=1e-3)
    assert _signed_volume(cb_pos, cb_tris) > 0.0
    assert np.all(cb_pos.min(axis=0) >= head_lo - 1.0)
    assert np.all(cb_pos.max(axis=0) <= head_hi + 1.0)

    bs_meta = manifest["hindbrain"]["brainstem"]
    bs_pos = np.fromfile(ANATOMY_DIR / "brainstem_positions.bin", dtype="<f4").reshape(bs_meta["vertexCount"], 3)
    bs_nrm = np.fromfile(ANATOMY_DIR / "brainstem_normals.bin", dtype="<f4").reshape(bs_meta["vertexCount"], 3)
    bs_tris = np.fromfile(ANATOMY_DIR / "brainstem_indices.bin", dtype="<u4").reshape(bs_meta["triangleCount"], 3)
    assert np.all(np.isfinite(bs_pos))
    assert np.allclose(np.linalg.norm(bs_nrm, axis=1), 1.0, atol=1e-3)
    assert _signed_volume(bs_pos, bs_tris) > 0.0
    assert np.all(bs_pos.min(axis=0) >= head_lo - 1.0)
    assert np.all(bs_pos.max(axis=0) <= head_hi + 1.0)

    # Verify vox2ras_tkr alignment: cerebellum strictly posterior & inferior to frontal lobe
    atlas = json.loads((ANATOMY_DIR / "atlas.json").read_text(encoding="utf-8"))
    frontal_mean = np.mean([r["centroid"] for r in atlas if r["lobe"] == "Frontal"], axis=0)
    cb_mean = cb_pos.mean(axis=0)
    assert cb_mean[1] < frontal_mean[1]
    assert cb_mean[2] < frontal_mean[2]


def test_aparc_labels_and_atlas_spatial_sanity() -> None:
    labels = np.fromfile(ANATOMY_DIR / "aparc_labels.bin", dtype=np.uint8)
    assert len(labels) == 20484
    unique_pos = set(int(x) for x in np.unique(labels) if x > 0)
    assert unique_pos == set(range(1, 69))

    atlas = json.loads((ANATOMY_DIR / "atlas.json").read_text(encoding="utf-8"))
    assert len(atlas) == 69
    by_code = {r["code"]: r for r in atlas}

    for hemi in ("lh", "rh"):
        assert by_code[f"{hemi}-frontalpole"]["centroid"][1] > by_code[f"{hemi}-pericalcarine"]["centroid"][1]

    for r in atlas:
        if r["hemisphere"] == "lh":
            assert r["centroid"][0] < 0.0
        elif r["hemisphere"] == "rh":
            assert r["centroid"][0] > 0.0


def test_fsaverage5_electrodes_json() -> None:
    electrodes = json.loads((ANATOMY_DIR / "electrodes.json").read_text(encoding="utf-8"))
    assert len(electrodes) == 32
    labels = {e["label"] for e in electrodes}
    for required in ("Fp1", "Fp2", "Cz", "Pz", "O1", "O2", "T7", "T8"):
        assert required in labels
    for e in electrodes:
        assert len(e["position"]) == 3
        assert len(e["normal"]) == 3
        assert np.all(np.isfinite(e["position"]))
        assert np.isclose(np.linalg.norm(e["normal"]), 1.0, atol=1e-2)
