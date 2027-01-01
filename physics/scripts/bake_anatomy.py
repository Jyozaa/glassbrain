#!/usr/bin/env python3
"""Bake real FreeSurfer `fsaverage5` cortical surfaces, curvature/sulcal maps,
anatomical BEM head shell (`outer_skin`), and 32-channel 10-20 electrode montage
into compact little-endian binary assets for GlassBrain's WebGL2 viewport.

Outputs are written to `frontend/public/assets/anatomy/`:
  - pial_positions.bin, inflated_positions.bin
  - pial_normals.bin, inflated_normals.bin
  - indices.bin (Uint32)
  - curv.bin, sulc.bin
  - head_positions.bin, head_normals.bin, head_indices.bin
  - electrodes.json (32-ch 10-20/10-10 projected flush onto scalp)
  - manifest.json
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import Any

import mne
import nibabel.freesurfer as nib_fs
import numpy as np
from mne.io.constants import FIFF
from mne.transforms import apply_trans, invert_transform
from scipy.spatial import cKDTree

CANONICAL_32_CHANNELS: list[tuple[str, str]] = [
    ("Fp1", "frontal"),
    ("Fp2", "frontal"),
    ("F7", "frontal"),
    ("F3", "frontal"),
    ("Fz", "frontal"),
    ("F4", "frontal"),
    ("F8", "frontal"),
    ("FC5", "frontal"),
    ("FC1", "central"),
    ("FC2", "central"),
    ("FC6", "frontal"),
    ("T7", "temporal"),
    ("C3", "central"),
    ("Cz", "central"),
    ("C4", "central"),
    ("T8", "temporal"),
    ("CP5", "parietal"),
    ("CP1", "parietal"),
    ("CP2", "parietal"),
    ("CP6", "parietal"),
    ("P7", "parietal"),
    ("P3", "parietal"),
    ("Pz", "parietal"),
    ("P4", "parietal"),
    ("P8", "parietal"),
    ("PO7", "occipital"),
    ("PO3", "occipital"),
    ("POz", "occipital"),
    ("PO4", "occipital"),
    ("PO8", "occipital"),
    ("O1", "occipital"),
    ("O2", "occipital"),
]

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "frontend" / "public" / "assets" / "anatomy"


def signed_volume(verts: np.ndarray, tris: np.ndarray) -> float:
    """Compute signed volume of a closed triangle mesh."""
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    return float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)


def ensure_outward_winding(verts: np.ndarray, tris: np.ndarray, label: str) -> np.ndarray:
    """Flip triangle winding if signed volume is negative."""
    vol = signed_volume(verts, tris)
    if vol < 0.0:
        print(f"  [winding] {label}: signed_volume={vol:.1f} < 0 -> flipping winding")
        tris = tris[:, [0, 2, 1]].copy()
        vol = -vol
    else:
        print(f"  [winding] {label}: signed_volume={vol:.1f} (outward)")
    return tris


def compute_vertex_normals(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Compute smooth area-weighted unit vertex normals."""
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    face_normals = np.cross(v1 - v0, v2 - v0)

    normals = np.zeros_like(verts, dtype=np.float64)
    np.add.at(normals, tris[:, 0], face_normals)
    np.add.at(normals, tris[:, 1], face_normals)
    np.add.at(normals, tris[:, 2], face_normals)

    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    lengths[lengths < 1e-12] = 1.0
    return (normals / lengths).astype(np.float32)


def normalize_morphology(
    sulc_raw: np.ndarray,
    curv_raw: np.ndarray,
    pial_verts: np.ndarray,
    hemi_label: str,
) -> tuple[np.ndarray, np.ndarray]:
    """Normalize sulc and curv to [-1, 1] with +1 = gyral crown, -1 = sulcal fundus."""
    sulc = sulc_raw.astype(np.float64).copy()
    curv = curv_raw.astype(np.float64).copy()

    # Check radial distance correlation to enforce +1 = outer gyral crown, -1 = deep sulcus
    centroid = pial_verts.mean(axis=0)
    radial_dist = np.linalg.norm(pial_verts - centroid, axis=1)
    sulc_corr = float(np.corrcoef(sulc, radial_dist)[0, 1])
    if sulc_corr < 0.0:
        sulc = -sulc
        sulc_corr = -sulc_corr

    curv_corr = float(np.corrcoef(curv, sulc)[0, 1])
    if curv_corr < 0.0:
        curv = -curv
        curv_corr = -curv_corr

    def soft_normalize(arr: np.ndarray) -> np.ndarray:
        arr_centered = arr - np.median(arr)
        scale = float(np.percentile(np.abs(arr_centered), 95))
        if scale < 1e-8:
            return np.zeros_like(arr_centered, dtype=np.float32)
        return np.tanh(arr_centered / (scale * 0.72)).astype(np.float32)

    sulc_n = soft_normalize(sulc)
    curv_n = soft_normalize(curv)
    print(
        f"  [morph]   {hemi_label}: sulc_radial_r={sulc_corr:+.3f}, curv_sulc_r={curv_corr:+.3f}, "
        f"sulc=[{sulc_n.min():.2f},{sulc_n.max():.2f}], curv=[{curv_n.min():.2f},{curv_n.max():.2f}]"
    )
    return sulc_n, curv_n


def closest_point_on_triangle(p: np.ndarray, a: np.ndarray, b: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Exact closest point on triangle (a, b, c) to point p (Ericson, Real-Time Collision Detection)."""
    ab = b - a
    ac = c - a
    ap = p - a
    d1 = float(np.dot(ab, ap))
    d2 = float(np.dot(ac, ap))
    if d1 <= 0.0 and d2 <= 0.0:
        return a

    bp = p - b
    d3 = float(np.dot(ab, bp))
    d4 = float(np.dot(ac, bp))
    if d3 >= 0.0 and d4 <= d3:
        return b

    vc = d1 * d4 - d3 * d2
    if vc <= 0.0 and d1 >= 0.0 and d3 <= 0.0:
        v = d1 / (d1 - d3)
        return a + v * ab

    cp = p - c
    d5 = float(np.dot(ab, cp))
    d6 = float(np.dot(ac, cp))
    if d6 >= 0.0 and d5 <= d6:
        return c

    vb = d5 * d2 - d1 * d6
    if vb <= 0.0 and d2 >= 0.0 and d6 <= 0.0:
        w = d2 / (d2 - d6)
        return a + w * ac

    va = d3 * d6 - d5 * d4
    if va <= 0.0 and (d4 - d3) >= 0.0 and (d5 - d6) >= 0.0:
        w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
        return b + w * (c - b)

    denom = 1.0 / (va + vb + vc)
    v = vb * denom
    w = vc * denom
    return a + ab * v + ac * w


def project_point_to_mesh(
    point: np.ndarray,
    verts: np.ndarray,
    tris: np.ndarray,
    vert_normals: np.ndarray,
    tree: cKDTree,
    vert_to_tris: list[list[int]],
    offset_mm: float = 0.8,
) -> tuple[np.ndarray, np.ndarray]:
    """Project a 3D point onto the closest surface point of a triangle mesh."""
    _, nearest_v = tree.query(point, k=6)
    candidate_tris: set[int] = set()
    for vi in np.atleast_1d(nearest_v):
        candidate_tris.update(vert_to_tris[int(vi)])

    best_dist_sq = float("inf")
    best_pt = verts[int(np.atleast_1d(nearest_v)[0])]
    best_n = vert_normals[int(np.atleast_1d(nearest_v)[0])]

    for ti in candidate_tris:
        i0, i1, i2 = tris[ti]
        a, b, c = verts[i0], verts[i1], verts[i2]
        q = closest_point_on_triangle(point, a, b, c)
        d_sq = float(np.sum((point - q) ** 2))
        if d_sq < best_dist_sq:
            best_dist_sq = d_sq
            best_pt = q
            fn = np.cross(b - a, c - a)
            fn_len = float(np.linalg.norm(fn))
            if fn_len > 1e-12:
                best_n = fn / fn_len

    best_n = best_n / (np.linalg.norm(best_n) + 1e-12)
    return best_pt + best_n * offset_mm, best_n


def main() -> None:
    print("Fetching FreeSurfer fsaverage assets via MNE-Python...")
    fs_dir = Path(mne.datasets.fetch_fsaverage(verbose=True))
    print(f"Using fsaverage directory: {fs_dir}")

    src_path = fs_dir / "bem" / "fsaverage-ico-5-src.fif"
    src = mne.read_source_spaces(src_path, verbose=False)
    print(f"Loaded ico-5 source space: lh={src[0]['nuse']} verts, rh={src[1]['nuse']} verts")

    hemi_data: dict[str, dict[str, np.ndarray]] = {}
    for h_idx, hemi in enumerate(("lh", "rh")):
        vertno = np.asarray(src[h_idx]["vertno"], dtype=np.int64)
        use_tris = np.asarray(src[h_idx]["use_tris"], dtype=np.int64)
        # Remap full-mesh vertex indices to compact 0..nuse-1
        order = np.argsort(vertno)
        sorted_vertno = vertno[order]
        pos_in_sorted = np.searchsorted(sorted_vertno, use_tris)
        local_tris = order[pos_in_sorted].astype(np.uint32)

        pial_full, _ = nib_fs.read_geometry(fs_dir / "surf" / f"{hemi}.pial")
        inflated_full, _ = nib_fs.read_geometry(fs_dir / "surf" / f"{hemi}.inflated")
        curv_full = nib_fs.read_morph_data(fs_dir / "surf" / f"{hemi}.curv")
        sulc_full = nib_fs.read_morph_data(fs_dir / "surf" / f"{hemi}.sulc")

        pial = np.asarray(pial_full[vertno], dtype=np.float64)
        inflated = np.asarray(inflated_full[vertno], dtype=np.float64)
        curv_raw = np.asarray(curv_full[vertno], dtype=np.float64)
        sulc_raw = np.asarray(sulc_full[vertno], dtype=np.float64)

        local_tris = ensure_outward_winding(pial, local_tris, f"{hemi}.pial")
        sulc_n, curv_n = normalize_morphology(sulc_raw, curv_raw, pial, hemi)

        hemi_data[hemi] = {
            "pial": pial,
            "inflated": inflated,
            "tris": local_tris,
            "sulc": sulc_n,
            "curv": curv_n,
        }

    # Canonical centering based on combined pial bounding-box midpoint (Surface RAS mm)
    pial_all_raw = np.vstack([hemi_data["lh"]["pial"], hemi_data["rh"]["pial"]])
    center_offset_mm = 0.5 * (pial_all_raw.min(axis=0) + pial_all_raw.max(axis=0))
    print(f"Center offset (Surface RAS mm): {np.round(center_offset_mm, 3).tolist()}")

    inflated_scale = 0.78
    medial_gap_half_mm = 6.0

    pial_parts: list[np.ndarray] = []
    inflated_parts: list[np.ndarray] = []
    pial_norm_parts: list[np.ndarray] = []
    inflated_norm_parts: list[np.ndarray] = []
    tris_parts: list[np.ndarray] = []
    sulc_parts: list[np.ndarray] = []
    curv_parts: list[np.ndarray] = []

    vertex_offset = 0
    for hemi, sign in (("lh", -1.0), ("rh", 1.0)):
        d = hemi_data[hemi]
        pial_centered = d["pial"] - center_offset_mm
        pial_mid = 0.5 * (pial_centered.min(axis=0) + pial_centered.max(axis=0))

        inf_raw = d["inflated"]
        inf_mid = 0.5 * (inf_raw.min(axis=0) + inf_raw.max(axis=0))
        inf_scaled = (inf_raw - inf_mid) * inflated_scale
        # Align Y/Z to corresponding pial hemisphere center and separate X medially
        inf_scaled[:, 1] += pial_mid[1]
        inf_scaled[:, 2] += pial_mid[2]
        if sign < 0:
            inf_scaled[:, 0] -= inf_scaled[:, 0].max() + medial_gap_half_mm
        else:
            inf_scaled[:, 0] += -inf_scaled[:, 0].min() + medial_gap_half_mm

        tris = ensure_outward_winding(inf_scaled, d["tris"], f"{hemi}.inflated")
        # Re-verify pial winding stays positive after matching
        ensure_outward_winding(pial_centered, tris, f"{hemi}.pial_check")

        pial_normals = compute_vertex_normals(pial_centered, tris)
        inflated_normals = compute_vertex_normals(inf_scaled, tris)

        pial_parts.append(pial_centered.astype(np.float32))
        inflated_parts.append(inf_scaled.astype(np.float32))
        pial_norm_parts.append(pial_normals)
        inflated_norm_parts.append(inflated_normals)
        tris_parts.append(tris + np.uint32(vertex_offset))
        sulc_parts.append(d["sulc"])
        curv_parts.append(d["curv"])
        vertex_offset += len(pial_centered)

    pial_pos = np.vstack(pial_parts).astype("<f4")
    inflated_pos = np.vstack(inflated_parts).astype("<f4")
    pial_nrm = np.vstack(pial_norm_parts).astype("<f4")
    inflated_nrm = np.vstack(inflated_norm_parts).astype("<f4")
    indices = np.vstack(tris_parts).astype("<u4")
    sulc_arr = np.concatenate(sulc_parts).astype("<f4")
    curv_arr = np.concatenate(curv_parts).astype("<f4")

    lh_n = len(hemi_data["lh"]["pial"])
    lh_max_x = float(inflated_pos[:lh_n, 0].max())
    rh_min_x = float(inflated_pos[lh_n:, 0].min())
    print(f"Inflated medial gap check: lh_max_x={lh_max_x:.2f} mm, rh_min_x={rh_min_x:.2f} mm")
    assert lh_max_x < 0.0 < rh_min_x, "Inflated hemispheres must not overlap!"

    # Extract anatomical outer_skin head shell from fsaverage 3-layer BEM
    bem_path = fs_dir / "bem" / "fsaverage-5120-5120-5120-bem.fif"
    bem_surfs = mne.read_bem_surfaces(bem_path, verbose=False)
    head_surf = next(
        (s for s in bem_surfs if int(s["id"]) == int(FIFF.FIFFV_BEM_SURF_ID_HEAD)),
        bem_surfs[0],
    )
    head_verts = np.asarray(head_surf["rr"], dtype=np.float64) * 1000.0 - center_offset_mm
    head_tris = ensure_outward_winding(head_verts, np.asarray(head_surf["tris"], dtype=np.uint32), "outer_skin")
    head_nrm = compute_vertex_normals(head_verts, head_tris).astype("<f4")
    head_pos = head_verts.astype("<f4")
    head_idx = head_tris.astype("<u4")

    # Build vertex -> triangles adjacency for exact point-to-scalp projection
    vert_to_tris: list[list[int]] = [[] for _ in range(len(head_verts))]
    for ti, (a, b, c) in enumerate(head_tris):
        vert_to_tris[int(a)].append(ti)
        vert_to_tris[int(b)].append(ti)
        vert_to_tris[int(c)].append(ti)
    head_tree = cKDTree(head_verts)

    # Load real 32-channel 10-20 montage and transform head -> Surface RAS (mri)
    try:
        montage = mne.channels.make_standard_montage("colin27_1020")
        montage_name = "colin27_1020"
    except Exception:
        montage = mne.channels.make_standard_montage("standard_1020")
        montage_name = "standard_1020"

    trans_path = fs_dir / "bem" / "fsaverage-trans.fif"
    trans = mne.read_trans(trans_path, verbose=False)
    if trans["from"] == FIFF.FIFFV_COORD_HEAD and trans["to"] == FIFF.FIFFV_COORD_MRI:
        head_to_mri = trans
    elif trans["from"] == FIFF.FIFFV_COORD_MRI and trans["to"] == FIFF.FIFFV_COORD_HEAD:
        head_to_mri = invert_transform(trans)
    else:
        raise RuntimeError(f"Unexpected fsaverage-trans frames: {trans['from']} -> {trans['to']}")

    ch_pos = montage.get_positions()["ch_pos"]
    electrodes: list[dict[str, Any]] = []
    for label, region in CANONICAL_32_CHANNELS:
        if label not in ch_pos:
            raise KeyError(f"Electrode {label!r} missing from montage {montage_name!r}")
        pos_head_m = np.asarray(ch_pos[label], dtype=np.float64)
        pos_mri_mm = apply_trans(head_to_mri, pos_head_m) * 1000.0 - center_offset_mm
        snapped_pos, surf_normal = project_point_to_mesh(
            pos_mri_mm, head_verts, head_tris, head_nrm.astype(np.float64), head_tree, vert_to_tris, offset_mm=0.9
        )
        electrodes.append(
            {
                "label": label,
                "position": [round(float(x), 4) for x in snapped_pos],
                "normal": [round(float(x), 5) for x in surf_normal],
                "active": True,
                "region": region,
            }
        )

    # Write compact binaries + manifest
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bin_arrays: dict[str, np.ndarray] = {
        "pial_positions.bin": pial_pos,
        "inflated_positions.bin": inflated_pos,
        "pial_normals.bin": pial_nrm,
        "inflated_normals.bin": inflated_nrm,
        "indices.bin": indices,
        "curv.bin": curv_arr,
        "sulc.bin": sulc_arr,
        "head_positions.bin": head_pos,
        "head_normals.bin": head_nrm,
        "head_indices.bin": head_idx,
    }

    file_sizes: dict[str, int] = {}
    total_raw = 0
    total_gz = 0
    for filename, arr in bin_arrays.items():
        raw_bytes = arr.tobytes(order="C")
        (OUT_DIR / filename).write_bytes(raw_bytes)
        gz_len = len(gzip.compress(raw_bytes, compresslevel=6))
        file_sizes[filename] = len(raw_bytes)
        total_raw += len(raw_bytes)
        total_gz += gz_len
        print(f"  wrote {filename:<24} {len(raw_bytes)/1024:7.1f} KB raw | {gz_len/1024:6.1f} KB gz")

    electrodes_bytes = json.dumps(electrodes, indent=2).encode("utf-8")
    (OUT_DIR / "electrodes.json").write_bytes(electrodes_bytes)
    elec_gz = len(gzip.compress(electrodes_bytes, compresslevel=6))
    file_sizes["electrodes.json"] = len(electrodes_bytes)
    total_raw += len(electrodes_bytes)
    total_gz += elec_gz
    print(f"  wrote {'electrodes.json':<24} {len(electrodes_bytes)/1024:7.1f} KB raw | {elec_gz/1024:6.1f} KB gz")

    manifest = {
        "version": 1,
        "dataset": "fsaverage5",
        "source": "FreeSurfer 6 fsaverage (ico-5) via MNE-Python 1.13.2",
        "coordinateFrame": "SurfaceRAS",
        "units": "mm",
        "mmToScene": 0.01,
        "centerOffsetMm": [round(float(x), 4) for x in center_offset_mm],
        "inflatedScale": inflated_scale,
        "inflatedMedialGapMm": round(rh_min_x - lh_max_x, 3),
        "cortex": {
            "lhVertexCount": int(lh_n),
            "rhVertexCount": int(len(pial_pos) - lh_n),
            "vertexCount": int(len(pial_pos)),
            "triangleCount": int(len(indices)),
            "files": {
                "pialPositions": "pial_positions.bin",
                "inflatedPositions": "inflated_positions.bin",
                "pialNormals": "pial_normals.bin",
                "inflatedNormals": "inflated_normals.bin",
                "indices": "indices.bin",
                "curv": "curv.bin",
                "sulc": "sulc.bin",
            },
        },
        "headShell": {
            "surface": "outer_skin (BEM 5120)",
            "vertexCount": int(len(head_pos)),
            "triangleCount": int(len(head_idx)),
            "files": {
                "positions": "head_positions.bin",
                "normals": "head_normals.bin",
                "indices": "head_indices.bin",
            },
        },
        "electrodes": {
            "montage": montage_name,
            "count": len(electrodes),
            "file": "electrodes.json",
        },
        "fileSizesBytes": file_sizes,
        "totalBytesRaw": total_raw,
        "totalBytesGzip": total_gz,
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(
        f"\nTOTAL anatomy bundle: {total_raw / (1024 * 1024):.2f} MB raw | "
        f"{total_gz / (1024 * 1024):.2f} MB gzipped"
    )
    assert total_raw < 4 * 1024 * 1024, f"Raw bundle exceeds 4 MB budget: {total_raw}"
    assert total_gz < 2 * 1024 * 1024, f"Gzipped bundle exceeds 2 MB budget: {total_gz}"
    print(f"Success! Wrote manifest & binary assets to {OUT_DIR}")


if __name__ == "__main__":
    main()
