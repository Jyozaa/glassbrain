#!/usr/bin/env python3
"""Fetch the CC0 1.0 sculpted Mannequin Head 3D model into `physics/assets/mannequin_head.glb`.

Source: https://mint.gg/free-3d-models/mannequin-head (CC0 1.0 Universal)
The raw `.glb` is gitignored; only the fitted baked binary buffers are committed
under `frontend/public/assets/anatomy/`.
"""

from __future__ import annotations

import re
import urllib.error
import urllib.request
from pathlib import Path

PAGE_URL = "https://mint.gg/free-3d-models/mannequin-head"
DIRECT_URL = "https://mint.gg/free-3d-models/download/mannequin-head.glb"
USER_AGENT = "GlassBrain-AnatomyBaker/0.2 (+https://github.com/Jyozaa/glassbrain)"

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TARGET = REPO_ROOT / "physics" / "assets" / "mannequin_head.glb"


def _is_valid_glb(path: Path) -> bool:
    if not path.is_file() or path.stat().st_size < 1024:
        return False
    with path.open("rb") as fh:
        return fh.read(4) == b"glTF"


def _download_bytes(url: str, timeout: float = 30.0) -> tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = resp.headers.get("Content-Type", "")
        return resp.read(), ctype


def _discover_glb_link(html: str) -> str | None:
    match = re.search(r'(https?://[^"\'<> ]+\.glb|/[^"\'<> ]+\.glb)', html, flags=re.IGNORECASE)
    if not match:
        return None
    link = match.group(1)
    if link.startswith("/"):
        return f"https://mint.gg{link}"
    return link


def fetch_mannequin(target: Path = DEFAULT_TARGET) -> Path:
    """Download and validate the CC0 mannequin head GLB if not already cached."""
    if _is_valid_glb(target):
        print(f"Using cached mannequin head: {target} ({target.stat().st_size / 1024:.1f} KB)")
        return target

    target.parent.mkdir(parents=True, exist_ok=True)
    candidates = [DIRECT_URL]

    for idx in range(2):
        url = candidates[idx] if idx < len(candidates) else None
        if not url:
            break
        print(f"Downloading mannequin head from {url} ...")
        try:
            payload, ctype = _download_bytes(url)
        except (urllib.error.URLError, TimeoutError) as exc:
            raise RuntimeError(f"Failed to download mannequin head from {url}: {exc}") from exc

        if payload[:4] == b"glTF":
            tmp = target.with_suffix(".glb.tmp")
            tmp.write_bytes(payload)
            tmp.replace(target)
            print(f"Saved valid GLB ({len(payload) / 1024:.1f} KB, Content-Type={ctype}) -> {target}")
            return target

        if idx == 0:
            print(f"Received non-GLB response (Content-Type={ctype}); scanning page HTML for direct link...")
            page_bytes, _ = _download_bytes(PAGE_URL)
            discovered = _discover_glb_link(page_bytes.decode("utf-8", errors="ignore"))
            if discovered and discovered != DIRECT_URL:
                candidates.append(discovered)
                continue

    raise RuntimeError(
        f"Could not obtain a valid binary glTF file from {PAGE_URL}. "
        f"Please download it manually to {target}."
    )


def main() -> None:
    path = fetch_mannequin()
    import trimesh

    loaded = trimesh.load(path, force="mesh")
    print(
        f"Verified trimesh load: verts={len(loaded.vertices)}, tris={len(loaded.faces)}, "
        f"watertight={loaded.is_watertight}, bounds={loaded.bounds.round(4).tolist()}"
    )


if __name__ == "__main__":
    main()
