#!/usr/bin/env python3
"""Bake real FreeSurfer `fsaverage5` cortical surfaces, curvature/sulcal maps,
68-region Desikan-Killiany (`aparc`) parcellation, sculpted `fsaverage` human
head glass shell, cerebellum & brainstem hindbrain meshes (aligned strictly via
`vox2ras_tkr`), and 32-channel 10-20 scalp electrode montage.

Outputs are written to `frontend/public/assets/anatomy/`:
  - pial_positions.bin, inflated_positions.bin
  - pial_normals.bin, inflated_normals.bin
  - indices.bin (Uint32)
  - curv.bin, sulc.bin
  - aparc_labels.bin (Uint8, 20484 bytes: 0=medial/unknown, 1..34=LH, 35..68=RH)
  - atlas.json (69 entries with clinical name, lobe, desaturated color, centroid)
  - head_positions.bin, head_normals.bin, head_indices.bin (sculpted fsaverage head)
  - cerebellum_positions.bin, cerebellum_normals.bin, cerebellum_indices.bin
  - brainstem_positions.bin, brainstem_normals.bin, brainstem_indices.bin
  - electrodes.json (32-ch colin27_1020 projected flush onto sculpted scalp)
  - manifest.json
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import Any

import fast_simplification
import mne
import nibabel as nib
import nibabel.freesurfer as nib_fs
import numpy as np
from mne.io.constants import FIFF
from mne.transforms import apply_trans, invert_transform
from scipy import sparse
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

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

# Desikan-Killiany (aparc) human-readable name, lobe, and curated desaturated mineral palette
# Grouped harmoniously by lobe; NO garish rainbow/neon FreeSurfer RGB defaults.
DK_METADATA: dict[str, tuple[str, str, str]] = {
    # Frontal (cool muted steel-blue slate family)
    "superiorfrontal": ("Superior Frontal Gyrus", "Frontal", "#4A647F"),
    "rostralmiddlefrontal": ("Rostral Middle Frontal Gyrus", "Frontal", "#55718D"),
    "caudalmiddlefrontal": ("Caudal Middle Frontal Gyrus", "Frontal", "#435C76"),
    "parsopercularis": ("Pars Opercularis", "Frontal", "#5E7B96"),
    "parstriangularis": ("Pars Triangularis", "Frontal", "#66839E"),
    "parsorbitalis": ("Pars Orbitalis", "Frontal", "#526D86"),
    "lateralorbitofrontal": ("Lateral Orbitofrontal Cortex", "Frontal", "#465D75"),
    "medialorbitofrontal": ("Medial Orbitofrontal Cortex", "Frontal", "#4E6882"),
    "precentral": ("Precentral Gyrus", "Frontal", "#5B7894"),
    "paracentral": ("Paracentral Lobule", "Frontal", "#4C6780"),
    "frontalpole": ("Frontal Pole", "Frontal", "#6B88A3"),
    # Parietal (calm muted sage-teal slate family)
    "postcentral": ("Postcentral Gyrus", "Parietal", "#4E7874"),
    "superiorparietal": ("Superior Parietal Lobule", "Parietal", "#456C69"),
    "inferiorparietal": ("Inferior Parietal Lobule", "Parietal", "#588480"),
    "supramarginal": ("Supramarginal Gyrus", "Parietal", "#608D88"),
    "precuneus": ("Precuneus", "Parietal", "#48706C"),
    # Temporal (warm muted bronze-taupe family)
    "superiortemporal": ("Superior Temporal Gyrus", "Temporal", "#846F5A"),
    "middletemporal": ("Middle Temporal Gyrus", "Temporal", "#78634F"),
    "inferiortemporal": ("Inferior Temporal Gyrus", "Temporal", "#6C5846"),
    "bankssts": ("Banks of Superior Temporal Sulcus", "Temporal", "#8D7761"),
    "fusiform": ("Fusiform Gyrus", "Temporal", "#715D4B"),
    "transversetemporal": ("Transverse Temporal Gyrus", "Temporal", "#947E68"),
    "entorhinal": ("Entorhinal Cortex", "Temporal", "#655242"),
    "temporalpole": ("Temporal Pole", "Temporal", "#8A745E"),
    "parahippocampal": ("Parahippocampal Gyrus", "Temporal", "#75604C"),
    # Occipital (restrained muted ochre-amber slate family)
    "lateraloccipital": ("Lateral Occipital Cortex", "Occipital", "#7D7659"),
    "lingual": ("Lingual Gyrus", "Occipital", "#6F694E"),
    "cuneus": ("Cuneus", "Occipital", "#888162"),
    "pericalcarine": ("Pericalcarine Cortex", "Occipital", "#928B6B"),
    # Cingulate (quiet muted dusty plum-gray family)
    "rostralanteriorcingulate": ("Rostral Anterior Cingulate", "Cingulate", "#6F5F73"),
    "caudalanteriorcingulate": ("Caudal Anterior Cingulate", "Cingulate", "#645568"),
    "posteriorcingulate": ("Posterior Cingulate Cortex", "Cingulate", "#78677C"),
    "isthmuscingulate": ("Isthmus Cingulate Cortex", "Cingulate", "#5C4E61"),
    # Insula (neutral muted mauve-slate)
    "insula": ("Insular Cortex", "Insula", "#696E7E"),
}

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
    zero_mask = (lengths.ravel() < 1e-8)
    if np.any(zero_mask):
        fallback = verts[zero_mask].astype(np.float64)
        fb_len = np.linalg.norm(fallback, axis=1, keepdims=True)
        fb_len[fb_len < 1e-8] = 1.0
        normals[zero_mask] = fallback / fb_len
        normals[zero_mask & (np.linalg.norm(normals, axis=1) < 1e-8)] = np.array([0.0, 0.0, 1.0])
        lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    return (normals / lengths).astype(np.float32)


def compact_mesh(verts: np.ndarray, tris: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Remove unreferenced vertices and remap triangle indices cleanly."""
    used = np.unique(tris.ravel())
    remap = np.full(len(verts), -1, dtype=np.int64)
    remap[used] = np.arange(len(used), dtype=np.int64)
    return verts[used].copy(), remap[tris].astype(np.uint32)


def taubin_smooth(
    verts: np.ndarray,
    tris: np.ndarray,
    iterations: int = 6,
    lam: float = 0.45,
    mu: float = -0.47,
) -> np.ndarray:
    """Volume-preserving Taubin Laplacian smoothing without shrinking scalp geometry."""
    n = len(verts)
    rows = np.concatenate([tris[:, 0], tris[:, 1], tris[:, 1], tris[:, 2], tris[:, 2], tris[:, 0]])
    cols = np.concatenate([tris[:, 1], tris[:, 0], tris[:, 2], tris[:, 1], tris[:, 0], tris[:, 2]])
    data = np.ones(len(rows), dtype=np.float64)
    adj = sparse.csr_matrix((data, (rows, cols)), shape=(n, n))
    adj.data[:] = 1.0  # binary adjacency
    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.where(deg > 0, 1.0 / deg, 0.0)
    lap_w = sparse.diags(inv_deg) @ adj

    out = verts.astype(np.float64).copy()
    for _ in range(iterations):
        avg = lap_w @ out
        out = out + lam * (avg - out)
        avg = lap_w @ out
        out = out + mu * (avg - out)
    return out


def normalize_morphology(
    sulc_raw: np.ndarray,
    curv_raw: np.ndarray,
    pial_verts: np.ndarray,
    hemi_label: str,
) -> tuple[np.ndarray, np.ndarray]:
    """Normalize sulc and curv to [-1, 1] with +1 = gyral crown, -1 = sulcal fundus."""
    sulc = sulc_raw.astype(np.float64).copy()
    curv = curv_raw.astype(np.float64).copy()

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
    """Exact closest point on triangle (a, b, c) to point p."""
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
    offset_mm: float = 0.9,
) -> tuple[np.ndarray, np.ndarray, float]:
    """Project a 3D point onto the closest surface point of a triangle mesh."""
    _, nearest_v = tree.query(point, k=8)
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
    return best_pt + best_n * offset_mm, best_n, float(np.sqrt(best_dist_sq))


def extract_aseg_structure(
    data: np.ndarray,
    label_ids: list[int],
    vox2ras_tkr: np.ndarray,
    center_offset_mm: np.ndarray,
    target_tris: int,
    label: str,
    sigma: float = 1.15,
    smooth_iters: int = 4,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Extract a smoothed, decimated surface mesh from aparc+aseg.mgz in Surface RAS mm."""
    mask = np.isin(data, label_ids)
    coords = np.argwhere(mask)
    if len(coords) == 0:
        raise RuntimeError(f"No voxels found for {label} (labels={label_ids})")

    pad = 4
    lo = np.maximum(coords.min(axis=0) - pad, 0)
    hi = np.minimum(coords.max(axis=0) + pad + 1, np.array(data.shape))
    crop = mask[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]].astype(np.float32)

    smoothed = gaussian_filter(crop, sigma=sigma)
    verts_vox, faces, _, _ = marching_cubes(smoothed, level=0.5)
    verts_vox = verts_vox + lo.astype(np.float64)

    # CRITICAL: FreeSurfer TkReg Surface RAS transform (NOT img.affine!)
    ones = np.ones((len(verts_vox), 1), dtype=np.float64)
    verts_ras_mm = (np.hstack([verts_vox, ones]) @ vox2ras_tkr.T)[:, :3]
    verts_centered = verts_ras_mm - center_offset_mm

    faces_u32 = faces.astype(np.uint32)
    if len(faces_u32) > target_tris:
        dec_v, dec_f = fast_simplification.simplify(
            verts_centered.astype(np.float32),
            faces_u32.astype(np.int32),
            target_count=target_tris,
        )
        verts_centered = dec_v.astype(np.float64)
        faces_u32 = dec_f.astype(np.uint32)

    verts_smooth = taubin_smooth(verts_centered, faces_u32, iterations=smooth_iters, lam=0.42, mu=-0.44)
    faces_u32 = ensure_outward_winding(verts_smooth, faces_u32, label)
    normals = compute_vertex_normals(verts_smooth, faces_u32)
    print(f"  [aseg]    {label}: verts={len(verts_smooth)}, tris={len(faces_u32)}, "
          f"min={np.round(verts_smooth.min(0),1).tolist()}, max={np.round(verts_smooth.max(0),1).tolist()}")
    return verts_smooth.astype("<f4"), normals.astype("<f4"), faces_u32.astype("<u4")


def build_aparc_atlas(
    fs_dir: Path,
    src: Any,
    pial_pos: np.ndarray,
    lh_n: int,
) -> tuple[np.ndarray, list[dict[str, Any]]]:
    """Map Desikan-Killiany aparc labels onto exact 20,484 fsaverage5 vertex order."""
    aparc_labels = np.zeros(len(pial_pos), dtype=np.uint8)
    atlas: list[dict[str, Any]] = [
        {
            "id": 0,
            "code": "medial-wall",
            "name": "Medial Wall",
            "hemisphere": "medial",
            "lobe": "Medial",
            "color": "#1E2430",
            "centroid": [0.0, 0.0, 0.0],
        }
    ]

    next_id = 1
    for h_idx, hemi in enumerate(("lh", "rh")):
        vertno = np.asarray(src[h_idx]["vertno"], dtype=np.int64)
        full_labels, _, raw_names = nib_fs.read_annot(fs_dir / "label" / f"{hemi}.aparc.annot")
        names = [n.decode() if isinstance(n, bytes) else str(n) for n in raw_names]
        sub_labels = full_labels[vertno]
        offset = 0 if hemi == "lh" else lh_n
        hemi_label = "Left" if hemi == "lh" else "Right"

        # Deterministic alphabetical order of the 34 valid DK regions
        valid_regions = sorted(
            (i, n) for i, n in enumerate(names) if n not in ("unknown", "corpuscallosum")
        )
        assert len(valid_regions) == 34, f"Expected 34 DK regions for {hemi}, got {len(valid_regions)}"

        for raw_idx, raw_name in valid_regions:
            rid = next_id
            next_id += 1
            mask = sub_labels == raw_idx
            count = int(mask.sum())
            assert count > 0, f"Region {hemi}-{raw_name} has 0 vertices on fsaverage5!"
            aparc_labels[offset:offset + len(vertno)][mask] = np.uint8(rid)

            pretty_name, lobe, color = DK_METADATA[raw_name]
            centroid = pial_pos[offset:offset + len(vertno)][mask].mean(axis=0)
            atlas.append(
                {
                    "id": rid,
                    "code": f"{hemi}-{raw_name}",
                    "name": f"{hemi_label} {pretty_name}",
                    "hemisphere": hemi,
                    "lobe": lobe,
                    "color": color,
                    "centroid": [round(float(c), 3) for c in centroid],
                }
            )

    # Spatial sanity assertions (guarantees zero scrambled vertex/label mapping)
    by_code = {entry["code"]: entry for entry in atlas}
    for hemi in ("lh", "rh"):
        fp = by_code[f"{hemi}-frontalpole"]["centroid"]
        pc = by_code[f"{hemi}-pericalcarine"]["centroid"]
        assert fp[1] > pc[1], f"{hemi} frontalpole Y ({fp[1]}) must be anterior to pericalcarine Y ({pc[1]})"
        print(f"  [atlas]   {hemi}: frontalpole.y={fp[1]:+.1f} > pericalcarine.y={pc[1]:+.1f} (OK)")

    lh_centroids_x = [e["centroid"][0] for e in atlas if e["hemisphere"] == "lh"]
    rh_centroids_x = [e["centroid"][0] for e in atlas if e["hemisphere"] == "rh"]
    assert all(x < 0 for x in lh_centroids_x), "All lh-* centroids must have negative X!"
    assert all(x > 0 for x in rh_centroids_x), "All rh-* centroids must have positive X!"
    assert len(np.unique(aparc_labels[aparc_labels > 0])) == 68, "All 68 DK regions must be present!"
    print(f"  [atlas]   verified 68/68 DK regions (lh max x={max(lh_centroids_x):.1f}, rh min x={min(rh_centroids_x):.1f})")

    return aparc_labels, atlas


def main() -> None:
    print("Fetching FreeSurfer fsaverage assets via MNE-Python...")
    fs_dir = Path(mne.datasets.fetch_fsaverage(verbose=False))
    print(f"Using fsaverage directory: {fs_dir}")

    src_path = fs_dir / "bem" / "fsaverage-ico-5-src.fif"
    src = mne.read_source_spaces(src_path, verbose=False)
    print(f"Loaded ico-5 source space: lh={src[0]['nuse']} verts, rh={src[1]['nuse']} verts")

    hemi_data: dict[str, dict[str, np.ndarray]] = {}
    for h_idx, hemi in enumerate(("lh", "rh")):
        vertno = np.asarray(src[h_idx]["vertno"], dtype=np.int64)
        use_tris = np.asarray(src[h_idx]["use_tris"], dtype=np.int64)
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

    # Preserve EXACT canonical centering offset from ded6ab1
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
        inf_scaled[:, 1] += pial_mid[1]
        inf_scaled[:, 2] += pial_mid[2]
        if sign < 0:
            inf_scaled[:, 0] -= inf_scaled[:, 0].max() + medial_gap_half_mm
        else:
            inf_scaled[:, 0] += -inf_scaled[:, 0].min() + medial_gap_half_mm

        tris = ensure_outward_winding(inf_scaled, d["tris"], f"{hemi}.inflated")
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
    assert lh_max_x < 0.0 < rh_min_x

    # B. 68-region Desikan-Killiany cortical parcellation
    print("\nBaking 68-region Desikan-Killiany atlas...")
    aparc_labels, atlas = build_aparc_atlas(fs_dir, src, pial_pos.astype(np.float64), lh_n)

    # A. Sculpted human head surface (prefer dense head surface, NEVER outer_skin 5120 egg)
    print("\nBaking sculpted fsaverage human head surface...")
    dense_path = fs_dir / "bem" / "fsaverage-head-dense.fif"
    fallback_path = fs_dir / "bem" / "fsaverage-head.fif"
    head_path = dense_path if dense_path.exists() else fallback_path
    head_surfs = mne.read_bem_surfaces(head_path, on_defects="ignore", verbose=False)
    head_surf = head_surfs[0]
    assert int(head_surf["coord_frame"]) == int(FIFF.FIFFV_COORD_MRI), (
        f"Expected FIFFV_COORD_MRI (5), got {head_surf['coord_frame']}"
    )
    head_verts_raw = np.asarray(head_surf["rr"], dtype=np.float64) * 1000.0 - center_offset_mm
    head_tris_raw = np.asarray(head_surf["tris"], dtype=np.uint32)
    print(f"  [head]    loaded {head_path.name}: {len(head_verts_raw)} verts, {len(head_tris_raw)} tris")

    # Clean decimation preserving nose, brow ridge, cheeks, jaw, ears, neck
    dec_head_v, dec_head_f = fast_simplification.simplify(
        head_verts_raw.astype(np.float32),
        head_tris_raw.astype(np.int32),
        target_count=22000,
    )
    compact_v, compact_f = compact_mesh(dec_head_v.astype(np.float64), dec_head_f.astype(np.uint32))
    head_verts = taubin_smooth(compact_v, compact_f, iterations=6, lam=0.45, mu=-0.47)
    head_tris = ensure_outward_winding(head_verts, compact_f, "sculpted_head")
    head_nrm = compute_vertex_normals(head_verts, head_tris).astype("<f4")
    head_pos = head_verts.astype("<f4")
    head_idx = head_tris.astype("<u4")

    z_min = float(head_verts[:, 2].min())
    z_max = float(head_verts[:, 2].max())
    neck_fade_range = [round(z_min + 6.0, 2), round(z_min + 48.0, 2)]
    print(
        f"  [head]    decimated: verts={len(head_pos)}, tris={len(head_idx)}, "
        f"z=[{z_min:.1f},{z_max:.1f}], neckFadeRange={neck_fade_range}"
    )

    # C. Cerebellum & Brainstem extracted from aparc+aseg.mgz in Surface RAS (vox2ras_tkr)
    print("\nBaking cerebellum & brainstem meshes from aparc+aseg.mgz (vox2ras_tkr)...")
    aseg_img = nib.load(fs_dir / "mri" / "aparc+aseg.mgz")
    aseg_data = np.asarray(aseg_img.dataobj)
    vox2ras_tkr = np.asarray(aseg_img.header.get_vox2ras_tkr(), dtype=np.float64)

    cb_pos, cb_nrm, cb_idx = extract_aseg_structure(
        aseg_data,
        label_ids=[7, 8, 46, 47],
        vox2ras_tkr=vox2ras_tkr,
        center_offset_mm=center_offset_mm,
        target_tris=5200,
        label="cerebellum",
        sigma=1.15,
        smooth_iters=4,
    )
    bs_pos, bs_nrm, bs_idx = extract_aseg_structure(
        aseg_data,
        label_ids=[16],
        vox2ras_tkr=vox2ras_tkr,
        center_offset_mm=center_offset_mm,
        target_tris=2400,
        label="brainstem",
        sigma=1.15,
        smooth_iters=4,
    )

    # Alignment sanity check: cerebellum centroid must be posterior & inferior to frontal lobe
    frontal_pts = [e["centroid"] for e in atlas if e["lobe"] == "Frontal"]
    frontal_centroid = np.mean(frontal_pts, axis=0)
    cb_centroid = cb_pos.mean(axis=0)
    print(
        f"  [align]   cerebellum centroid={np.round(cb_centroid, 1).tolist()} vs "
        f"frontal centroid={np.round(frontal_centroid, 1).tolist()}"
    )
    assert cb_centroid[1] < frontal_centroid[1], "Cerebellum must be posterior to frontal lobe!"
    assert cb_centroid[2] < frontal_centroid[2], "Cerebellum must be inferior to frontal lobe!"

    # Project 32-channel colin27_1020 electrodes flush onto sculpted scalp
    print("\nProjecting 32-channel 10-20 montage onto sculpted head...")
    vert_to_tris: list[list[int]] = [[] for _ in range(len(head_verts))]
    for ti, (a, b, c) in enumerate(head_tris):
        vert_to_tris[int(a)].append(ti)
        vert_to_tris[int(b)].append(ti)
        vert_to_tris[int(c)].append(ti)
    head_tree = cKDTree(head_verts)

    try:
        montage = mne.channels.make_standard_montage("colin27_1020")
        montage_name = "colin27_1020"
    except Exception:
        montage = mne.channels.make_standard_montage("standard_1020")
        montage_name = "standard_1020"

    # Check whether montage fiducials are already in fsaverage Surface RAS (MRI) frame
    m_pos = montage.get_positions()
    fids, _ = mne.io.read_fiducials(fs_dir / "bem" / "fsaverage-fiducials.fif", verbose=False)
    fs_nasion_mm = next(np.asarray(f["r"], dtype=np.float64) * 1000.0 for f in fids if int(f["ident"]) == int(FIFF.FIFFV_POINT_NASION))
    m_nasion_mm = np.asarray(m_pos["nasion"], dtype=np.float64) * 1000.0 if m_pos.get("nasion") is not None else None
    already_in_mri = m_nasion_mm is not None and float(np.linalg.norm(m_nasion_mm - fs_nasion_mm)) < 2.0

    head_to_mri = None
    if not already_in_mri:
        trans = mne.read_trans(fs_dir / "bem" / "fsaverage-trans.fif", verbose=False)
        if trans["from"] == FIFF.FIFFV_COORD_HEAD and trans["to"] == FIFF.FIFFV_COORD_MRI:
            head_to_mri = trans
        elif trans["from"] == FIFF.FIFFV_COORD_MRI and trans["to"] == FIFF.FIFFV_COORD_HEAD:
            head_to_mri = invert_transform(trans)
        else:
            raise RuntimeError(f"Unexpected fsaverage-trans frames: {trans['from']} -> {trans['to']}")
    else:
        print(f"  [elec]    montage '{montage_name}' fiducials already match fsaverage Surface RAS (delta={np.linalg.norm(m_nasion_mm - fs_nasion_mm):.2f} mm)")

    ch_pos = m_pos["ch_pos"]
    electrodes: list[dict[str, Any]] = []
    pre_snap_dists: list[float] = []
    for label, region in CANONICAL_32_CHANNELS:
        pos_m = np.asarray(ch_pos[label], dtype=np.float64)
        pos_mri_mm = (pos_m if head_to_mri is None else apply_trans(head_to_mri, pos_m)) * 1000.0 - center_offset_mm
        snapped_pos, surf_normal, pre_dist = project_point_to_mesh(
            pos_mri_mm, head_verts, head_tris, head_nrm.astype(np.float64), head_tree, vert_to_tris, offset_mm=0.9
        )
        pre_snap_dists.append(pre_dist)
        electrodes.append(
            {
                "label": label,
                "position": [round(float(x), 4) for x in snapped_pos],
                "normal": [round(float(x), 5) for x in surf_normal],
                "active": True,
                "region": region,
            }
        )
    print(
        f"  [elec]    pre-snap distance to sculpted scalp: "
        f"median={np.median(pre_snap_dists):.2f} mm, max={np.max(pre_snap_dists):.2f} mm"
    )
    assert float(np.median(pre_snap_dists)) < 5.0, "Electrodes unexpectedly far from sculpted scalp!"

    # Write compact binaries + JSON
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bin_arrays: dict[str, np.ndarray] = {
        "pial_positions.bin": pial_pos,
        "inflated_positions.bin": inflated_pos,
        "pial_normals.bin": pial_nrm,
        "inflated_normals.bin": inflated_nrm,
        "indices.bin": indices,
        "curv.bin": curv_arr,
        "sulc.bin": sulc_arr,
        "aparc_labels.bin": aparc_labels,
        "head_positions.bin": head_pos,
        "head_normals.bin": head_nrm,
        "head_indices.bin": head_idx,
        "cerebellum_positions.bin": cb_pos,
        "cerebellum_normals.bin": cb_nrm,
        "cerebellum_indices.bin": cb_idx,
        "brainstem_positions.bin": bs_pos,
        "brainstem_normals.bin": bs_nrm,
        "brainstem_indices.bin": bs_idx,
    }

    print("\nWriting compact binary anatomy bundle:")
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
        print(f"  wrote {filename:<26} {len(raw_bytes)/1024:7.1f} KB raw | {gz_len/1024:6.1f} KB gz")

    for filename, obj in (("electrodes.json", electrodes), ("atlas.json", atlas)):
        b = json.dumps(obj, indent=2).encode("utf-8")
        (OUT_DIR / filename).write_bytes(b)
        gz_len = len(gzip.compress(b, compresslevel=6))
        file_sizes[filename] = len(b)
        total_raw += len(b)
        total_gz += gz_len
        print(f"  wrote {filename:<26} {len(b)/1024:7.1f} KB raw | {gz_len/1024:6.1f} KB gz")

    manifest = {
        "version": 2,
        "dataset": "fsaverage5",
        "source": "FreeSurfer 6 fsaverage (ico-5, aparc, aparc+aseg, head-dense) via MNE-Python 1.13.2",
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
                "aparcLabels": "aparc_labels.bin",
            },
        },
        "atlas": {
            "name": "Desikan-Killiany (aparc)",
            "count": 68,
            "file": "atlas.json",
        },
        "headShell": {
            "surface": f"{head_path.name} (decimated {len(head_idx)} tris, Taubin-smoothed)",
            "vertexCount": int(len(head_pos)),
            "triangleCount": int(len(head_idx)),
            "neckFadeRange": neck_fade_range,
            "files": {
                "positions": "head_positions.bin",
                "normals": "head_normals.bin",
                "indices": "head_indices.bin",
            },
        },
        "hindbrain": {
            "cerebellum": {
                "vertexCount": int(len(cb_pos)),
                "triangleCount": int(len(cb_idx)),
                "files": {
                    "positions": "cerebellum_positions.bin",
                    "normals": "cerebellum_normals.bin",
                    "indices": "cerebellum_indices.bin",
                },
            },
            "brainstem": {
                "vertexCount": int(len(bs_pos)),
                "triangleCount": int(len(bs_idx)),
                "files": {
                    "positions": "brainstem_positions.bin",
                    "normals": "brainstem_normals.bin",
                    "indices": "brainstem_indices.bin",
                },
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
    assert total_raw < 4.5 * 1024 * 1024, f"Raw bundle exceeds 4.5 MB budget: {total_raw}"
    assert total_gz < 1.8 * 1024 * 1024, f"Gzipped bundle exceeds 1.8 MB budget: {total_gz}"
    print(f"Success! Wrote v2 anatomy bundle to {OUT_DIR}")


if __name__ == "__main__":
    main()
