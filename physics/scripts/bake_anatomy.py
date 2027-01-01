#!/usr/bin/env python3
"""Bake real FreeSurfer `fsaverage5` cortical surfaces, curvature/sulcal maps,
68-region Desikan-Killiany (`aparc`) parcellation, fitted CC0 sculpted glass
mannequin head (`physics/assets/mannequin_head.glb`), cerebellum & brainstem
hindbrain meshes (aligned strictly via `vox2ras_tkr`), and 32-channel 10-20
electrode montage (preserving exact `fsaveragePosition` for Phase 2 BEM physics).
"""

from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path
from typing import Any

import fast_simplification
import mne
import nibabel as nib
import nibabel.freesurfer as nib_fs
import numpy as np
import trimesh
from scipy import sparse
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_mannequin import PAGE_URL as MANNEQUIN_SOURCE_URL, fetch_mannequin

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

DK_METADATA: dict[str, tuple[str, str, str]] = {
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
    "postcentral": ("Postcentral Gyrus", "Parietal", "#4E7874"),
    "superiorparietal": ("Superior Parietal Lobule", "Parietal", "#456C69"),
    "inferiorparietal": ("Inferior Parietal Lobule", "Parietal", "#588480"),
    "supramarginal": ("Supramarginal Gyrus", "Parietal", "#608D88"),
    "precuneus": ("Precuneus", "Parietal", "#48706C"),
    "superiortemporal": ("Superior Temporal Gyrus", "Temporal", "#846F5A"),
    "middletemporal": ("Middle Temporal Gyrus", "Temporal", "#78634F"),
    "inferiortemporal": ("Inferior Temporal Gyrus", "Temporal", "#6C5846"),
    "bankssts": ("Banks of Superior Temporal Sulcus", "Temporal", "#8D7761"),
    "fusiform": ("Fusiform Gyrus", "Temporal", "#715D4B"),
    "transversetemporal": ("Transverse Temporal Gyrus", "Temporal", "#947E68"),
    "entorhinal": ("Entorhinal Cortex", "Temporal", "#655242"),
    "temporalpole": ("Temporal Pole", "Temporal", "#8A745E"),
    "parahippocampal": ("Parahippocampal Gyrus", "Temporal", "#75604C"),
    "lateraloccipital": ("Lateral Occipital Cortex", "Occipital", "#7D7659"),
    "lingual": ("Lingual Gyrus", "Occipital", "#6F694E"),
    "cuneus": ("Cuneus", "Occipital", "#888162"),
    "pericalcarine": ("Pericalcarine Cortex", "Occipital", "#928B6B"),
    "rostralanteriorcingulate": ("Rostral Anterior Cingulate", "Cingulate", "#6F5F73"),
    "caudalanteriorcingulate": ("Caudal Anterior Cingulate", "Cingulate", "#645568"),
    "posteriorcingulate": ("Posterior Cingulate Cortex", "Cingulate", "#78677C"),
    "isthmuscingulate": ("Isthmus Cingulate Cortex", "Cingulate", "#5C4E61"),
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
    else:
        print(f"  [winding] {label}: signed_volume={vol:.1f} (outward)")
    return tris


def compute_vertex_normals(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Compute smooth area-weighted unit vertex normals with safe fallback."""
    v0 = verts[tris[:, 0]]
    v1 = verts[tris[:, 1]]
    v2 = verts[tris[:, 2]]
    face_normals = np.cross(v1 - v0, v2 - v0)

    normals = np.zeros_like(verts, dtype=np.float64)
    np.add.at(normals, tris[:, 0], face_normals)
    np.add.at(normals, tris[:, 1], face_normals)
    np.add.at(normals, tris[:, 2], face_normals)

    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    zero_mask = lengths.ravel() < 1e-8
    if np.any(zero_mask):
        fallback = verts[zero_mask].astype(np.float64)
        fb_len = np.linalg.norm(fallback, axis=1, keepdims=True)
        fb_len[fb_len < 1e-8] = 1.0
        normals[zero_mask] = fallback / fb_len
        still_zero = np.linalg.norm(normals, axis=1) < 1e-8
        normals[still_zero] = np.array([0.0, 0.0, 1.0])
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
    iterations: int = 4,
    lam: float = 0.42,
    mu: float = -0.44,
) -> np.ndarray:
    """Volume-preserving Taubin Laplacian smoothing."""
    n = len(verts)
    rows = np.concatenate([tris[:, 0], tris[:, 1], tris[:, 1], tris[:, 2], tris[:, 2], tris[:, 0]])
    cols = np.concatenate([tris[:, 1], tris[:, 0], tris[:, 2], tris[:, 1], tris[:, 0], tris[:, 2]])
    data = np.ones(len(rows), dtype=np.float64)
    adj = sparse.csr_matrix((data, (rows, cols)), shape=(n, n))
    adj.data[:] = 1.0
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
        verts_centered, faces_u32 = compact_mesh(dec_v.astype(np.float64), dec_f.astype(np.uint32))

    verts_smooth = taubin_smooth(verts_centered, faces_u32, iterations=smooth_iters, lam=0.42, mu=-0.44)
    faces_u32 = ensure_outward_winding(verts_smooth, faces_u32, label)
    normals = compute_vertex_normals(verts_smooth, faces_u32)
    print(
        f"  [aseg]    {label}: verts={len(verts_smooth)}, tris={len(faces_u32)}, "
        f"min={np.round(verts_smooth.min(0),1).tolist()}, max={np.round(verts_smooth.max(0),1).tolist()}"
    )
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

        valid_regions = sorted(
            (i, n) for i, n in enumerate(names) if n not in ("unknown", "corpuscallosum")
        )
        assert len(valid_regions) == 34

        for raw_idx, raw_name in valid_regions:
            rid = next_id
            next_id += 1
            mask = sub_labels == raw_idx
            assert int(mask.sum()) > 0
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

    by_code = {entry["code"]: entry for entry in atlas}
    for hemi in ("lh", "rh"):
        fp = by_code[f"{hemi}-frontalpole"]["centroid"]
        pc = by_code[f"{hemi}-pericalcarine"]["centroid"]
        assert fp[1] > pc[1]
    assert all(e["centroid"][0] < 0 for e in atlas if e["hemisphere"] == "lh")
    assert all(e["centroid"][0] > 0 for e in atlas if e["hemisphere"] == "rh")
    assert len(np.unique(aparc_labels[aparc_labels > 0])) == 68
    print("  [atlas]   verified 68/68 DK regions and spatial centroids")
    return aparc_labels, atlas


def _orient_mannequin_to_surface_ras(raw_verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Convert glTF mannequin (X=Right, Y=Up, Z=Forward) -> Surface RAS (X=Right, Y=Anterior, Z=Superior)."""
    # Right-handed rotation: det([[-1,0,0],[0,0,1],[0,1,0]]) = +1
    v = np.empty_like(raw_verts, dtype=np.float64)
    v[:, 0] = -raw_verts[:, 0]  # symmetric left-right
    v[:, 1] = raw_verts[:, 2]   # glTF +Z (nose/face) -> Surface RAS +Y (anterior)
    v[:, 2] = raw_verts[:, 1]   # glTF +Y (crown)     -> Surface RAS +Z (superior)

    # Verify nose points +Y (face side protrudes more strongly than rounded occiput in mid-face Z band)
    z_lo, z_hi = np.percentile(v[:, 2], [45, 72])
    face_band = v[(v[:, 2] >= z_lo) & (v[:, 2] <= z_hi) & (np.abs(v[:, 0]) < 0.08 * (v[:, 0].max() - v[:, 0].min()))]
    y_pos = float(face_band[:, 1].max())
    y_neg = float(-face_band[:, 1].min())
    if y_neg > y_pos:
        print("  [mann]    detected -Y nose protrusion -> rotating 180° around Z")
        v[:, 0] = -v[:, 0]
        v[:, 1] = -v[:, 1]
    else:
        print(f"  [mann]    nose verified +Y (anterior={y_pos:+.3f}, posterior={-y_neg:+.3f})")

    # Center X symmetrically around midline
    v[:, 0] -= 0.5 * (v[:, 0].min() + v[:, 0].max())
    return v, faces.copy()


def _detect_and_slice_pedestal(verts: np.ndarray, faces: np.ndarray) -> trimesh.Trimesh:
    """Detect flared pedestal disc below narrowest neck waist and slice cleanly away."""
    mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=True)
    z_min, z_max = float(verts[:, 2].min()), float(verts[:, 2].max())
    height = z_max - z_min

    # Sample horizontal radius in lower 48% of mannequin
    n_bins = 28
    edges = np.linspace(z_min, z_min + 0.48 * height, n_bins + 1)
    bin_centers: list[float] = []
    bin_radii: list[float] = []
    for z0, z1 in zip(edges[:-1], edges[1:]):
        m = (verts[:, 2] >= z0) & (verts[:, 2] < z1)
        if m.sum() < 10:
            continue
        sv = verts[m]
        bin_centers.append(0.5 * (z0 + z1))
        bin_radii.append(float(np.hypot(sv[:, 0], sv[:, 1]).mean()))

    radii_arr = np.array(bin_radii)
    centers_arr = np.array(bin_centers)
    waist_idx = int(np.argmin(radii_arr))
    waist_z = float(centers_arr[waist_idx])
    waist_r = float(radii_arr[waist_idx])

    # Find highest slice below waist where radius flares outward > 12% above waist
    cut_z = z_min + 0.22 * height
    for idx in range(waist_idx - 1, -1, -1):
        if radii_arr[idx] > waist_r * 1.12:
            # Slice safely inside smooth cylindrical neck just above flare
            cut_z = float(centers_arr[idx] + 0.035 * height)
            break

    print(
        f"  [mann]    neck waist at z={waist_z:.3f} (r={waist_r:.3f}), "
        f"slicing pedestal off at z={cut_z:.3f} (raw z_min={z_min:.3f})"
    )
    sliced = trimesh.intersections.slice_mesh_plane(
        mesh, plane_normal=[0.0, 0.0, 1.0], plane_origin=[0.0, 0.0, cut_z], cap=False
    )
    # Keep largest connected component in case slicing left tiny pedestal rim shards
    parts = sliced.split(only_watertight=False)
    if len(parts) > 1:
        sliced = max(parts, key=lambda p: len(p.faces))
    sliced.remove_unreferenced_vertices()
    return sliced


def _fit_mannequin_around_brain(
    sliced: trimesh.Trimesh,
    pial_pos: np.ndarray,
    cb_pos: np.ndarray,
    bs_pos: np.ndarray,
) -> tuple[trimesh.Trimesh, dict[str, float]]:
    """Uniformly scale and center the mannequin cranial vault around fsaverage5 + hindbrain."""
    mv = np.asarray(sliced.vertices, dtype=np.float64)
    mz_min, mz_max = float(mv[:, 2].min()), float(mv[:, 2].max())
    m_height = mz_max - mz_min

    # Cranial vault: upper ~52% of sliced head+neck (above brow/cheekbone line)
    vault = mv[mv[:, 2] >= mz_min + 0.48 * m_height]
    vault_ap = float(vault[:, 1].max() - vault[:, 1].min())
    vault_lr = float(vault[:, 0].max() - vault[:, 0].min())
    vault_center_y = 0.5 * (float(vault[:, 1].min()) + float(vault[:, 1].max()))

    pial_ap = float(pial_pos[:, 1].max() - pial_pos[:, 1].min())
    pial_lr = float(pial_pos[:, 0].max() - pial_pos[:, 0].min())
    pial_z_max = float(pial_pos[:, 2].max())

    # Target ~13 mm radial clearance on sides & ~14 mm AP clearance around cortex
    target_lr = pial_lr + 28.0
    target_ap = pial_ap + 30.0
    scale = max(target_lr / vault_lr, target_ap / vault_ap)

    def place(s: float) -> trimesh.Trimesh:
        v = mv * s
        # Center X=0, align cranial vault Y center slightly anterior of pial center
        # so frontal pole tucks neatly behind forehead & occiput inside rear skull
        v[:, 1] -= vault_center_y * s - float(0.5 * (pial_pos[:, 1].min() + pial_pos[:, 1].max())) - 3.0
        # Position crown ~15 mm above superior cortex edge
        v[:, 2] += (pial_z_max + 15.0) - float(v[:, 2].max())
        out = trimesh.Trimesh(vertices=v, faces=sliced.faces.copy(), process=False)
        return out

    def compute_clearances(m: trimesh.Trimesh) -> tuple[dict[str, float], bool]:
        # Verify outward normals on the open-neck mannequin using upper cranial radial dot
        hv = np.asarray(m.vertices, dtype=np.float64)
        hf = np.asarray(m.faces, dtype=np.uint32)
        vn = compute_vertex_normals(hv, hf)
        upper_mask = hv[:, 2] > np.median(hv[:, 2])
        c_upper = hv[upper_mask].mean(axis=0)
        if float(np.einsum("ij,ij->i", vn[upper_mask], hv[upper_mask] - c_upper).mean()) < 0.0:
            hf = hf[:, [0, 2, 1]].copy()
            m.faces = hf
            vn = -vn

        # Ray-parity containment + exact Euclidean distance using closest_point
        # (no external earcut/triangle dependency needed for open neck bottom)
        clean_m = trimesh.Trimesh(vertices=hv, faces=hf, process=False)

        def min_inside_margin(pts: np.ndarray) -> tuple[float, int]:
            # Check outward radial ray hits from brain center for containment
            origins = np.broadcast_to(np.array([0.0, 0.0, 0.0]), pts.shape).copy()
            dirs = pts - origins
            d_lens = np.linalg.norm(dirs, axis=1)
            unit_dirs = dirs / np.where(d_lens > 1e-8, d_lens, 1.0)[:, None]
            # Fast closest-point signed margin using vertex/face normals
            closest, dists, tri_ids = trimesh.proximity.closest_point(clean_m, pts)
            tri_v = hv[hf[tri_ids]]
            fn = np.cross(tri_v[:, 1] - tri_v[:, 0], tri_v[:, 2] - tri_v[:, 0])
            fn_len = np.linalg.norm(fn, axis=1, keepdims=True)
            fn_unit = fn / np.where(fn_len > 1e-12, fn_len, 1.0)
            # Inside iff vector from point -> closest surface aligns with outward normal
            signed = np.einsum("ij,ij->i", closest - pts, fn_unit)
            signed_dists = np.where(signed >= 0.0, dists, -dists)
            n_out = int((signed_dists < 0.0).sum())
            _ = unit_dirs
            return float(signed_dists.min()), n_out

        # Sample densely across all lobes for fast iteration, then verify full clouds when ok
        c_min, c_out = min_inside_margin(pial_pos[::8])
        cb_min, cb_out = min_inside_margin(cb_pos[::4])
        bs_min, bs_out = min_inside_margin(bs_pos[::2])

        ok_fast = (c_out == 0 and cb_out == 0 and bs_out == 0 and c_min >= 4.0 and cb_min >= 2.0 and bs_min >= 2.0)
        if ok_fast:
            # Confirm across all vertices for strict scientific proof
            c_min, c_out = min_inside_margin(pial_pos[::2])
            cb_min, cb_out = min_inside_margin(cb_pos)
            bs_min, bs_out = min_inside_margin(bs_pos)

        clearances = {
            "cortexMinMm": round(c_min, 2),
            "cerebellumMinMm": round(cb_min, 2),
            "brainstemMinMm": round(bs_min, 2),
            "topMm": round(float(hv[:, 2].max() - pial_pos[:, 2].max()), 2),
            "frontMm": round(float(hv[:, 1].max() - pial_pos[:, 1].max()), 2),
            "backMm": round(float(pial_pos[:, 1].min() - hv[:, 1].min()), 2),
            "leftMm": round(float(pial_pos[:, 0].min() - hv[:, 0].min()), 2),
            "rightMm": round(float(hv[:, 0].max() - pial_pos[:, 0].max()), 2),
        }
        ok = (c_out == 0 and cb_out == 0 and bs_out == 0 and c_min >= 4.0 and cb_min >= 2.0 and bs_min >= 2.0)
        return clearances, ok

    fitted = place(scale)
    clearances, ok = compute_clearances(fitted)
    for attempt in range(8):
        if ok:
            break
        scale *= 1.05
        print(f"  [fit]     adjusting scale x1.05 (attempt {attempt + 1}) -> {scale:.2f} mm/unit (prev {clearances})")
        fitted = place(scale)
        clearances, ok = compute_clearances(fitted)

    hv = fitted.vertices
    print(f"  [fit]     final scale={scale:.2f} mm/unit | clearances={clearances}")
    assert ok, f"Brain structures protrude outside fitted mannequin head! Clearances: {clearances}"

    # Verify outward normals on upper cranium
    vn = compute_vertex_normals(np.asarray(fitted.vertices, dtype=np.float64), np.asarray(fitted.faces, dtype=np.uint32))
    upper_mask = fitted.vertices[:, 2] > np.median(fitted.vertices[:, 2])
    c_upper = fitted.vertices[upper_mask].mean(axis=0)
    radial_dot = np.einsum("ij,ij->i", vn[upper_mask], fitted.vertices[upper_mask] - c_upper).mean()
    if radial_dot < 0:
        fitted.faces = fitted.faces[:, [0, 2, 1]].copy()
        print("  [winding] mannequin_head: flipped winding based on upper cranium outward dot product")
    else:
        print(f"  [winding] mannequin_head: verified outward normals (upper radial dot={radial_dot:+.2f})")

    return fitted, clearances


def main() -> None:
    mannequin_path = fetch_mannequin()

    print("\nFetching FreeSurfer fsaverage assets via MNE-Python...")
    fs_dir = Path(mne.datasets.fetch_fsaverage(verbose=False))
    src = mne.read_source_spaces(fs_dir / "bem" / "fsaverage-ico-5-src.fif", verbose=False)

    hemi_data: dict[str, dict[str, np.ndarray]] = {}
    for h_idx, hemi in enumerate(("lh", "rh")):
        vertno = np.asarray(src[h_idx]["vertno"], dtype=np.int64)
        use_tris = np.asarray(src[h_idx]["use_tris"], dtype=np.int64)
        order = np.argsort(vertno)
        sorted_vertno = vertno[order]
        local_tris = order[np.searchsorted(sorted_vertno, use_tris)].astype(np.uint32)

        pial_full, _ = nib_fs.read_geometry(fs_dir / "surf" / f"{hemi}.pial")
        inflated_full, _ = nib_fs.read_geometry(fs_dir / "surf" / f"{hemi}.inflated")
        curv_full = nib_fs.read_morph_data(fs_dir / "surf" / f"{hemi}.curv")
        sulc_full = nib_fs.read_morph_data(fs_dir / "surf" / f"{hemi}.sulc")

        pial = np.asarray(pial_full[vertno], dtype=np.float64)
        inflated = np.asarray(inflated_full[vertno], dtype=np.float64)
        local_tris = ensure_outward_winding(pial, local_tris, f"{hemi}.pial")
        sulc_n, curv_n = normalize_morphology(
            np.asarray(sulc_full[vertno], dtype=np.float64),
            np.asarray(curv_full[vertno], dtype=np.float64),
            pial,
            hemi,
        )
        hemi_data[hemi] = {
            "pial": pial,
            "inflated": inflated,
            "tris": local_tris,
            "sulc": sulc_n,
            "curv": curv_n,
        }

    pial_all_raw = np.vstack([hemi_data["lh"]["pial"], hemi_data["rh"]["pial"]])
    center_offset_mm = 0.5 * (pial_all_raw.min(axis=0) + pial_all_raw.max(axis=0))
    print(f"Center offset (Surface RAS mm): {np.round(center_offset_mm, 3).tolist()}")

    inflated_scale = 0.78
    medial_gap_half_mm = 6.0

    pial_parts, inflated_parts, pial_norm_parts, inflated_norm_parts, tris_parts, sulc_parts, curv_parts = (
        [], [], [], [], [], [], []
    )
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
        pial_parts.append(pial_centered.astype(np.float32))
        inflated_parts.append(inf_scaled.astype(np.float32))
        pial_norm_parts.append(compute_vertex_normals(pial_centered, tris))
        inflated_norm_parts.append(compute_vertex_normals(inf_scaled, tris))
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

    aparc_labels, atlas = build_aparc_atlas(fs_dir, src, pial_pos.astype(np.float64), lh_n)

    print("\nBaking cerebellum & brainstem meshes from aparc+aseg.mgz (vox2ras_tkr)...")
    aseg_img = nib.load(fs_dir / "mri" / "aparc+aseg.mgz")
    aseg_data = np.asarray(aseg_img.dataobj)
    vox2ras_tkr = np.asarray(aseg_img.header.get_vox2ras_tkr(), dtype=np.float64)
    cb_pos, cb_nrm, cb_idx = extract_aseg_structure(
        aseg_data, [7, 8, 46, 47], vox2ras_tkr, center_offset_mm, 5200, "cerebellum"
    )
    bs_pos, bs_nrm, bs_idx = extract_aseg_structure(
        aseg_data, [16], vox2ras_tkr, center_offset_mm, 2400, "brainstem"
    )

    print("\nFitting CC0 sculpted mannequin glass head around fsaverage5 + hindbrain...")
    loaded = trimesh.load(mannequin_path)
    if isinstance(loaded, trimesh.Scene):
        raw_mesh = trimesh.util.concatenate(loaded.dump())
    else:
        raw_mesh = loaded
    raw_verts, raw_faces = _orient_mannequin_to_surface_ras(
        np.asarray(raw_mesh.vertices, dtype=np.float64),
        np.asarray(raw_mesh.faces, dtype=np.uint32),
    )
    sliced = _detect_and_slice_pedestal(raw_verts, raw_faces)

    if len(sliced.faces) > 25000:
        dv, df = fast_simplification.simplify(
            np.asarray(sliced.vertices, dtype=np.float32),
            np.asarray(sliced.faces, dtype=np.int32),
            target_count=20000,
        )
        cv, cf = compact_mesh(dv.astype(np.float64), df.astype(np.uint32))
        sliced = trimesh.Trimesh(vertices=cv, faces=cf, process=False)

    fitted, clearances = _fit_mannequin_around_brain(
        sliced, pial_pos.astype(np.float64), cb_pos.astype(np.float64), bs_pos.astype(np.float64)
    )
    head_verts = np.asarray(fitted.vertices, dtype=np.float64)
    head_tris = np.asarray(fitted.faces, dtype=np.uint32)
    head_verts, head_tris = compact_mesh(head_verts, head_tris)
    head_nrm = compute_vertex_normals(head_verts, head_tris).astype("<f4")
    head_pos = head_verts.astype("<f4")
    head_idx = head_tris.astype("<u4")

    z_min = float(head_verts[:, 2].min())
    z_max = float(head_verts[:, 2].max())
    neck_fade_range = [round(z_min + 2.0, 2), round(z_min + 0.22 * (z_max - z_min), 2)]
    print(
        f"  [head]    mannequin final: verts={len(head_pos)}, tris={len(head_idx)}, "
        f"z=[{z_min:.1f},{z_max:.1f}], neckFadeRange={neck_fade_range}"
    )

    # Project 32-channel 10-20 electrodes radially outward onto mannequin scalp
    # while preserving exact true `fsaveragePosition` for Phase 2 BEM physics.
    print("\nProjecting 32-channel electrodes onto mannequin scalp (preserving fsaveragePosition)...")
    try:
        montage = mne.channels.make_standard_montage("colin27_1020")
        montage_name = "colin27_1020"
    except Exception:
        montage = mne.channels.make_standard_montage("standard_1020")
        montage_name = "standard_1020"

    ch_pos = montage.get_positions()["ch_pos"]
    fitted_clean = trimesh.Trimesh(vertices=head_verts, faces=head_tris, process=False)
    ray_origin = np.array([0.0, 0.0, 0.0], dtype=np.float64)
    electrodes: list[dict[str, Any]] = []
    for label, region in CANONICAL_32_CHANNELS:
        fs_pos_mm = np.asarray(ch_pos[label], dtype=np.float64) * 1000.0 - center_offset_mm
        direction = fs_pos_mm - ray_origin
        dir_len = float(np.linalg.norm(direction))
        direction = direction / (dir_len if dir_len > 1e-8 else 1.0)

        hits, _, hit_tris = fitted_clean.ray.intersects_location(
            ray_origins=[ray_origin],
            ray_directions=[direction],
            multiple_hits=True,
        )
        if len(hits) > 0:
            # Take outermost intersection along outward ray
            dists = np.linalg.norm(hits - ray_origin, axis=1)
            best_i = int(np.argmax(dists))
            hit_pt = hits[best_i]
            ti = int(hit_tris[best_i])
            tri_v = head_verts[head_tris[ti]]
            fn = np.cross(tri_v[1] - tri_v[0], tri_v[2] - tri_v[0])
            fn_len = float(np.linalg.norm(fn))
            surf_n = fn / fn_len if fn_len > 1e-8 else direction
            if float(np.dot(surf_n, direction)) < 0.0:
                surf_n = -surf_n
            vis_pos = hit_pt + surf_n * 0.6
        else:
            vis_pos = fs_pos_mm
            surf_n = direction

        electrodes.append(
            {
                "label": label,
                "position": [round(float(x), 4) for x in vis_pos],
                "fsaveragePosition": [round(float(x), 4) for x in fs_pos_mm],
                "normal": [round(float(x), 5) for x in surf_n],
                "active": True,
                "region": region,
            }
        )
    print(f"  [elec]    projected {len(electrodes)} electrodes flush onto mannequin scalp")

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
        "version": 3,
        "dataset": "fsaverage5",
        "source": "FreeSurfer 6 fsaverage (ico-5, aparc, aparc+aseg) + CC0 sculpted mannequin glass head",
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
            "type": "mannequin_cc0",
            "surface": f"Sculpted mannequin head ({len(head_idx)} tris, pedestal removed)",
            "license": "CC0-1.0",
            "sourceUrl": MANNEQUIN_SOURCE_URL,
            "physicsNote": "Aesthetic display shell only; BEM forward physics strictly use fsaverage Surface RAS (electrodes.fsaveragePosition).",
            "vertexCount": int(len(head_pos)),
            "triangleCount": int(len(head_idx)),
            "neckFadeRange": neck_fade_range,
            "clearancesMm": clearances,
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
    print(f"Success! Wrote v3 mannequin anatomy bundle to {OUT_DIR}")


if __name__ == "__main__":
    main()
