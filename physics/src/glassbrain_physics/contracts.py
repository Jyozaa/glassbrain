"""Shared Surface RAS cortical mesh contract validator (Python <-> WebGL2 parity)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

VALID_HEMISPHERES = frozenset({"lh", "rh", "combined"})
REQUIRED_FRAME = "SurfaceRAS"


@dataclass(frozen=True)
class CorticalMeshContract:
    """Validated metadata contract matching frontend `CorticalMeshData`."""

    coordinate_frame: str
    hemisphere: str
    vertex_count: int
    triangle_count: int
    positions_len: int
    normals_len: int
    indices_len: int
    source_tag: str = "unknown"


def validate_surface_ras_contract(payload: dict[str, Any]) -> CorticalMeshContract:
    """Validate a serialized cortical mesh contract dict.

    Raises ValueError if the coordinate frame, hemisphere, or array lengths diverge
    from the frontend `CorticalMeshData` TypeScript interface.
    """
    frame = payload.get("coordinate_frame")
    if frame != REQUIRED_FRAME:
        raise ValueError(f"coordinate_frame must be {REQUIRED_FRAME!r}, got {frame!r}")

    hemisphere = payload.get("hemisphere")
    if hemisphere not in VALID_HEMISPHERES:
        raise ValueError(f"hemisphere must be one of {sorted(VALID_HEMISPHERES)}, got {hemisphere!r}")

    vertex_count = payload.get("vertex_count")
    triangle_count = payload.get("triangle_count")
    if not isinstance(vertex_count, int) or vertex_count <= 0:
        raise ValueError(f"vertex_count must be a positive int, got {vertex_count!r}")
    if not isinstance(triangle_count, int) or triangle_count <= 0:
        raise ValueError(f"triangle_count must be a positive int, got {triangle_count!r}")

    positions_len = payload.get("positions_len")
    normals_len = payload.get("normals_len")
    indices_len = payload.get("indices_len")

    if positions_len != vertex_count * 3:
        raise ValueError(
            f"positions_len ({positions_len}) must equal vertex_count * 3 ({vertex_count * 3})"
        )
    if normals_len != vertex_count * 3:
        raise ValueError(
            f"normals_len ({normals_len}) must equal vertex_count * 3 ({vertex_count * 3})"
        )
    if indices_len != triangle_count * 3:
        raise ValueError(
            f"indices_len ({indices_len}) must equal triangle_count * 3 ({triangle_count * 3})"
        )

    return CorticalMeshContract(
        coordinate_frame=frame,
        hemisphere=hemisphere,
        vertex_count=vertex_count,
        triangle_count=triangle_count,
        positions_len=positions_len,
        normals_len=normals_len,
        indices_len=indices_len,
        source_tag=str(payload.get("source_tag", "unknown")),
    )
