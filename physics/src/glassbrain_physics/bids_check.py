"""OpenNeuro ds003768 BIDS metadata verification and MNE-Python readiness checks."""

from __future__ import annotations

import csv
import io
import json
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

DS003768_RAW_BASE = "https://raw.githubusercontent.com/OpenNeuroDatasets/ds003768/main"
MIN_MNE_VERSION = (1, 13, 2)


@dataclass(frozen=True)
class DatasetDescription:
    name: str
    bids_version: str
    license: str | None
    authors: tuple[str, ...]
    dataset_doi: str | None


@dataclass(frozen=True)
class ParticipantsSummary:
    columns: tuple[str, ...]
    participant_ids: tuple[str, ...]

    @property
    def count(self) -> int:
        return len(self.participant_ids)


def _parse_version_tuple(version_str: str) -> tuple[int, ...]:
    parts: list[int] = []
    for token in version_str.split("."):
        digits = ""
        for ch in token:
            if ch.isdigit():
                digits += ch
            else:
                break
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts)


def parse_dataset_description(raw: dict[str, Any] | str) -> DatasetDescription:
    """Parse BIDS `dataset_description.json` from a dict or JSON string."""
    data = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(data, dict):
        raise ValueError("dataset_description.json must be a JSON object")

    name = data.get("Name")
    bids_version = data.get("BIDSVersion")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("dataset_description.json missing non-empty 'Name'")
    if not isinstance(bids_version, str) or not bids_version.strip():
        raise ValueError("dataset_description.json missing non-empty 'BIDSVersion'")

    authors_raw = data.get("Authors") or []
    if not isinstance(authors_raw, list):
        raise ValueError("dataset_description.json 'Authors' must be a list")

    return DatasetDescription(
        name=name.strip(),
        bids_version=bids_version.strip(),
        license=str(data["License"]).strip() if data.get("License") else None,
        authors=tuple(str(a).strip() for a in authors_raw if str(a).strip()),
        dataset_doi=str(data["DatasetDOI"]).strip() if data.get("DatasetDOI") else None,
    )


def parse_participants_tsv(content: str) -> ParticipantsSummary:
    """Parse BIDS `participants.tsv` without loading raw imaging payloads."""
    reader = csv.DictReader(io.StringIO(content.strip()), delimiter="\t")
    if not reader.fieldnames or "participant_id" not in reader.fieldnames:
        raise ValueError("participants.tsv missing required 'participant_id' column")

    participant_ids: list[str] = []
    for row in reader:
        pid = (row.get("participant_id") or "").strip()
        if pid:
            participant_ids.append(pid)

    return ParticipantsSummary(
        columns=tuple(reader.fieldnames),
        participant_ids=tuple(participant_ids),
    )


def validate_ds003768_metadata(
    description: DatasetDescription,
    participants: ParticipantsSummary,
    *,
    expected_min_subjects: int = 1,
) -> list[str]:
    """Validate parsed metadata against OpenNeuro ds003768 expectations.

    Returns a list of human-readable warning/issue strings (empty when valid).
    """
    issues: list[str] = []
    if not description.bids_version:
        issues.append("Missing BIDSVersion in dataset_description.json")

    if participants.count < expected_min_subjects:
        issues.append(
            f"Expected at least {expected_min_subjects} participant(s), found {participants.count}"
        )

    non_sub = [pid for pid in participants.participant_ids if not pid.startswith("sub-")]
    if non_sub:
        issues.append(f"Invalid participant_id prefix(es): {non_sub[:5]}")

    return issues


def inspect_local_bids(bids_root: Path) -> dict[str, Any]:
    """Inspect a local BIDS directory layout without reading large binary files."""
    if not bids_root.exists() or not bids_root.is_dir():
        raise FileNotFoundError(f"BIDS directory not found: {bids_root}")

    desc_path = bids_root / "dataset_description.json"
    part_path = bids_root / "participants.tsv"

    if not desc_path.is_file():
        raise FileNotFoundError(f"Missing {desc_path}")
    if not part_path.is_file():
        raise FileNotFoundError(f"Missing {part_path}")

    desc = parse_dataset_description(desc_path.read_text(encoding="utf-8"))
    participants = parse_participants_tsv(part_path.read_text(encoding="utf-8"))
    subject_dirs = sorted(p.name for p in bids_root.iterdir() if p.is_dir() and p.name.startswith("sub-"))

    has_eeg = any(bids_root.glob("sub-*/**/eeg/*"))
    has_func = any(bids_root.glob("sub-*/**/func/*"))
    has_anat = any(bids_root.glob("sub-*/**/anat/*"))

    issues = validate_ds003768_metadata(desc, participants)
    return {
        "source": str(bids_root),
        "name": desc.name,
        "bids_version": desc.bids_version,
        "dataset_doi": desc.dataset_doi,
        "participant_count": participants.count,
        "subject_dirs_found": len(subject_dirs),
        "modalities_present": {"eeg": has_eeg, "func": has_func, "anat": has_anat},
        "issues": issues,
        "valid": len(issues) == 0,
    }


def fetch_remote_ds003768_metadata(timeout: float = 10.0) -> dict[str, Any]:
    """Fetch lightweight JSON/TSV metadata from OpenNeuro ds003768 mirror."""
    def _get(filename: str) -> str:
        url = f"{DS003768_RAW_BASE}/{filename}"
        req = urllib.request.Request(url, headers={"User-Agent": "GlassBrain-Verifier/0.1"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8")

    try:
        desc_raw = _get("dataset_description.json")
        part_raw = _get("participants.tsv")
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"Failed to reach OpenNeuro ds003768 metadata mirror: {exc}") from exc

    desc = parse_dataset_description(desc_raw)
    participants = parse_participants_tsv(part_raw)
    issues = validate_ds003768_metadata(desc, participants, expected_min_subjects=30)

    return {
        "source": DS003768_RAW_BASE,
        "name": desc.name,
        "bids_version": desc.bids_version,
        "dataset_doi": desc.dataset_doi,
        "participant_count": participants.count,
        "columns": list(participants.columns),
        "issues": issues,
        "valid": len(issues) == 0,
    }


def get_environment_diagnostics() -> dict[str, Any]:
    """Inspect installed Python neuroimaging packages for Phase 2 fsaverage BEM readiness."""
    packages: dict[str, str | None] = {}
    for pkg in ("mne", "numpy", "scipy", "nibabel"):
        try:
            mod = __import__(pkg)
            packages[pkg] = getattr(mod, "__version__", "installed")
        except ImportError:
            packages[pkg] = None

    mne_ver = packages.get("mne")
    mne_ready = False
    if mne_ver:
        parsed = _parse_version_tuple(mne_ver)
        mne_ready = parsed >= MIN_MNE_VERSION

    return {
        "python_version": sys.version.split()[0],
        "coordinate_frame_contract": "SurfaceRAS",
        "packages": packages,
        "mne_meets_minimum": mne_ready,
        "min_mne_required": ".".join(str(x) for x in MIN_MNE_VERSION),
        "phase2_fsaverage_bem_ready": mne_ready
        and all(packages.get(k) is not None for k in ("numpy", "scipy", "nibabel")),
    }
