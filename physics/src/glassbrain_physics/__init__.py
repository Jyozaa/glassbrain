"""GlassBrain physics verification and OpenNeuro BIDS metadata utilities."""

from .bids_check import (
    DatasetDescription,
    ParticipantsSummary,
    get_environment_diagnostics,
    inspect_local_bids,
    parse_dataset_description,
    parse_participants_tsv,
    validate_ds003768_metadata,
)
from .contracts import CorticalMeshContract, validate_surface_ras_contract

__all__ = [
    "CorticalMeshContract",
    "DatasetDescription",
    "ParticipantsSummary",
    "get_environment_diagnostics",
    "inspect_local_bids",
    "parse_dataset_description",
    "parse_participants_tsv",
    "validate_ds003768_metadata",
    "validate_surface_ras_contract",
]
