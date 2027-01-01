"""Unit tests for GlassBrain physics environment, Surface RAS contract, and BIDS metadata."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from glassbrain_physics import (
    get_environment_diagnostics,
    inspect_local_bids,
    parse_dataset_description,
    parse_participants_tsv,
    validate_ds003768_metadata,
    validate_surface_ras_contract,
)


def test_parse_dataset_description_valid() -> None:
    desc = parse_dataset_description(
        json.dumps(
            {
                "Name": "Simultaneous EEG-fMRI Sleep and Resting State",
                "BIDSVersion": "1.6.0",
                "License": "CC0",
                "Authors": ["Author A", "Author B"],
                "DatasetDOI": "10.18112/openneuro.ds003768.v1.0.10",
            }
        )
    )
    assert desc.name == "Simultaneous EEG-fMRI Sleep and Resting State"
    assert desc.bids_version == "1.6.0"
    assert len(desc.authors) == 2


def test_parse_dataset_description_invalid() -> None:
    with pytest.raises(ValueError, match="Name"):
        parse_dataset_description({"BIDSVersion": "1.6.0"})
    with pytest.raises(ValueError, match="BIDSVersion"):
        parse_dataset_description({"Name": "Missing Version"})


def test_parse_participants_tsv_and_validate() -> None:
    tsv = "participant_id\tage\tsex\nsub-01\t25\tF\nsub-02\t28\tM\n"
    participants = parse_participants_tsv(tsv)
    assert participants.count == 2
    assert participants.participant_ids == ("sub-01", "sub-02")

    desc = parse_dataset_description({"Name": "ds003768", "BIDSVersion": "1.6.0"})
    issues = validate_ds003768_metadata(desc, participants, expected_min_subjects=2)
    assert issues == []


def test_parse_participants_missing_column() -> None:
    with pytest.raises(ValueError, match="participant_id"):
        parse_participants_tsv("subject\tage\nsub-01\t20\n")


def test_inspect_local_bids_layout(tmp_path: Path) -> None:
    (tmp_path / "dataset_description.json").write_text(
        json.dumps({"Name": "Synthetic BIDS", "BIDSVersion": "1.9.0"}),
        encoding="utf-8",
    )
    (tmp_path / "participants.tsv").write_text(
        "participant_id\tage\nsub-01\t24\nsub-02\t26\n",
        encoding="utf-8",
    )
    eeg_dir = tmp_path / "sub-01" / "eeg"
    eeg_dir.mkdir(parents=True)
    (eeg_dir / "sub-01_task-rest_eeg.json").write_text("{}", encoding="utf-8")

    result = inspect_local_bids(tmp_path)
    assert result["valid"] is True
    assert result["participant_count"] == 2
    assert result["subject_dirs_found"] == 1
    assert result["modalities_present"]["eeg"] is True


def test_validate_surface_ras_contract() -> None:
    valid = validate_surface_ras_contract(
        {
            "coordinate_frame": "SurfaceRAS",
            "hemisphere": "combined",
            "vertex_count": 4,
            "triangle_count": 2,
            "positions_len": 12,
            "normals_len": 12,
            "indices_len": 6,
            "source_tag": "procedural-preview-v1",
        }
    )
    assert valid.vertex_count == 4
    assert valid.coordinate_frame == "SurfaceRAS"

    with pytest.raises(ValueError, match="SurfaceRAS"):
        validate_surface_ras_contract(
            {
                "coordinate_frame": "MNI152",
                "hemisphere": "lh",
                "vertex_count": 4,
                "triangle_count": 2,
                "positions_len": 12,
                "normals_len": 12,
                "indices_len": 6,
            }
        )

    with pytest.raises(ValueError, match="positions_len"):
        validate_surface_ras_contract(
            {
                "coordinate_frame": "SurfaceRAS",
                "hemisphere": "lh",
                "vertex_count": 4,
                "triangle_count": 2,
                "positions_len": 9,
                "normals_len": 12,
                "indices_len": 6,
            }
        )


def test_environment_diagnostics_mne_ready() -> None:
    diag = get_environment_diagnostics()
    assert diag["coordinate_frame_contract"] == "SurfaceRAS"
    assert diag["packages"]["mne"] is not None
    assert diag["mne_meets_minimum"] is True
    assert diag["phase2_fsaverage_bem_ready"] is True
