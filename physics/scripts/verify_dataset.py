#!/usr/bin/env python3
"""CLI utility to check MNE-Python readiness and OpenNeuro ds003768 BIDS metadata."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from glassbrain_physics.bids_check import (
    fetch_remote_ds003768_metadata,
    get_environment_diagnostics,
    inspect_local_bids,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify GlassBrain Python physics environment and OpenNeuro ds003768 BIDS metadata."
    )
    parser.add_argument(
        "--local-dir",
        type=Path,
        default=None,
        help="Path to a local BIDS dataset root (reads metadata only, never raw binaries).",
    )
    parser.add_argument(
        "--remote",
        action="store_true",
        help="Fetch lightweight dataset_description.json and participants.tsv from OpenNeuro ds003768.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print diagnostics as formatted JSON.",
    )
    args = parser.parse_args(argv)

    diagnostics = get_environment_diagnostics()
    report: dict[str, object] = {"environment": diagnostics}
    exit_code = 0

    if not diagnostics["phase2_fsaverage_bem_ready"]:
        exit_code = 1

    if args.local_dir is not None:
        bids_result = inspect_local_bids(args.local_dir)
        report["bids_local"] = bids_result
        if not bids_result["valid"]:
            exit_code = 1

    if args.remote:
        try:
            remote_result = fetch_remote_ds003768_metadata()
            report["bids_remote"] = remote_result
            if not remote_result["valid"]:
                exit_code = 1
        except RuntimeError as exc:
            report["bids_remote_error"] = str(exc)
            exit_code = 1

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"GlassBrain Physics Diagnostics (Python {diagnostics['python_version']})")
        print(f"  Coordinate frame contract : {diagnostics['coordinate_frame_contract']}")
        for pkg, ver in diagnostics["packages"].items():
            print(f"  {pkg:<26}: {ver or 'MISSING'}")
        print(
            f"  Phase 2 fsaverage BEM     : {'READY' if diagnostics['phase2_fsaverage_bem_ready'] else 'NOT READY'}"
        )
        if "bids_local" in report:
            local = report["bids_local"]
            print(f"\nLocal BIDS ({local['source']}):")  # type: ignore[index]
            print(f"  Name={local['name']} | BIDS={local['bids_version']} | Subjects={local['participant_count']}")  # type: ignore[index]
            print(f"  Valid={local['valid']}")  # type: ignore[index]
        if "bids_remote" in report:
            rem = report["bids_remote"]
            print(f"\nRemote OpenNeuro ds003768 ({rem['source']}):")  # type: ignore[index]
            print(f"  Name={rem['name']} | BIDS={rem['bids_version']} | Subjects={rem['participant_count']}")  # type: ignore[index]
            print(f"  Valid={rem['valid']}")  # type: ignore[index]
        if "bids_remote_error" in report:
            print(f"\nRemote check error: {report['bids_remote_error']}", file=sys.stderr)

    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
