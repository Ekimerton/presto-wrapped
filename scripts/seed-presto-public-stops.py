#!/usr/bin/env python3
"""Fetch public PRESTO GO Transit (sp:1) & UP Express (sp:14) stop catalogs.

Outputs compact JSON payloads matching api/prestoStopCatalog.ts serialization:
  stops:v1:sp:1   (SALES_STOPS_1 overlaid by STOPS_1)
  stops:v1:sp:14  (SALES_STOPS_14 overlaid by STOPS_14)

Usage:
  python3 scripts/seed-presto-public-stops.py --out-dir /tmp/presto-seed
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

DOMAIN_QUERY_PUBLIC_URL = (
    "https://api-prod.prestoprod.net/atsnewcustomer/v3/domain/queryDomainValues"
)
APIM_KEY = "4464e49440d644d2962d6796ec93571a"
MAX_ENTRIES_PER_BUCKET = 25_000

NON_STOP_ACTIVITY_RE = re.compile(
    r"^(?:load|reload|refund|top[- ]?up|fare inspection|block event|"
    r"card activation|purchase|adjustment|presto app|presto website|autoload)\b",
    re.I,
)
STOP_HASH_RE = re.compile(r"^Stop\s*#\s*\d+", re.I)
EMAIL_RE = re.compile(r"\S+@\S+\.\S+")
URL_RE = re.compile(r"https?://", re.I)
LONG_DIGITS_RE = re.compile(r"\d{9,}")

GENERIC_LOCATION_LABELS = {
    "presto",
    "presto load",
    "presto system",
    "usage",
    "load",
    "fare payment",
    "transit usage",
    "card load",
    "transfer",
    "free transfer",
    "tap on",
    "tap off",
    "tap",
    "unknown",
    "n/a",
    "none",
}


def sanitize_stop_label(raw_label: str, agency_name: str) -> str | None:
    clean = " ".join(raw_label.strip().split())
    if len(clean) < 2 or len(clean) > 120:
        return None
    if "→" in clean:
        return None
    if STOP_HASH_RE.search(clean):
        return None
    if NON_STOP_ACTIVITY_RE.search(clean):
        return None
    if EMAIL_RE.search(clean) or URL_RE.search(clean) or LONG_DIGITS_RE.search(clean):
        return None
    if clean.isdigit():
        return None
    lower = clean.lower()
    if lower == agency_name.strip().lower() or lower in GENERIC_LOCATION_LABELS:
        return None
    return clean


def fetch_query_domain_values(query_key: str) -> dict:
    payload = json.dumps({"queryKey": query_key}).encode("utf-8")
    req = urllib.request.Request(
        DOMAIN_QUERY_PUBLIC_URL,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Ocp-Apim-Subscription-Key": APIM_KEY,
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def parse_domain_stop_map(data: object, agency_name: str) -> dict[int, str]:
    if not isinstance(data, dict):
        return {}
    nested = data.get("data") if isinstance(data.get("data"), dict) else {}
    raw_list = (
        data.get("domainValues")
        if isinstance(data.get("domainValues"), list)
        else nested.get("domainValues")
        if isinstance(nested.get("domainValues"), list)
        else data.get("values")
        if isinstance(data.get("values"), list)
        else []
    )

    entries: list[tuple[int | None, int | None, str]] = []
    for item in raw_list:
        if not isinstance(item, dict):
            continue
        raw_label = None
        for key in ("enLabel", "label", "name", "description"):
            val = item.get(key)
            if isinstance(val, str) and val.strip():
                raw_label = val
                break
        if not raw_label:
            continue
        label = sanitize_stop_label(raw_label, agency_name)
        if not label:
            continue

        dvid = item.get("domainValueId")
        domain_value_id = (
            dvid if isinstance(dvid, int) and 0 < dvid < 10_000_000 else None
        )

        val_raw = item.get("value")
        num_val: int | None = None
        if isinstance(val_raw, int) and not isinstance(val_raw, bool):
            num_val = val_raw
        elif isinstance(val_raw, str) and val_raw.strip().isdigit():
            num_val = int(val_raw.strip())
        value_id = num_val if num_val is not None and 0 < num_val < 10_000_000 else None

        entries.append((domain_value_id, value_id, label))

    out: dict[int, str] = {}
    for domain_value_id, _value_id, label in entries:
        if domain_value_id is not None:
            out[domain_value_id] = label
    for _domain_value_id, value_id, label in entries:
        if value_id is not None:
            out[value_id] = label
    return out


def build_agency_catalog(agency_name: str, query_keys: list[str]) -> dict[int, str]:
    merged: dict[int, str] = {}
    for query_key in query_keys:
        data = fetch_query_domain_values(query_key)
        parsed = parse_domain_stop_map(data, agency_name)
        merged.update(parsed)
    return merged


def serialize_catalog(stops: dict[int, str]) -> str:
    sorted_items = {
        str(k): stops[k]
        for k in sorted(stops.keys())[:MAX_ENTRIES_PER_BUCKET]
    }
    return json.dumps(sorted_items, ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Directory where stops_v1_sp_1.json and stops_v1_sp_14.json are written.",
    )
    args = parser.parse_args()

    go_stops = build_agency_catalog("GO Transit", ["SALES_STOPS_1", "STOPS_1"])
    up_stops = build_agency_catalog("UP Express", ["SALES_STOPS_14", "STOPS_14"])

    payloads = {
        "stops:v1:sp:1": serialize_catalog(go_stops),
        "stops:v1:sp:14": serialize_catalog(up_stops),
    }

    if args.out_dir is not None:
        args.out_dir.mkdir(parents=True, exist_ok=True)
        (args.out_dir / "stops_v1_sp_1.json").write_text(
            payloads["stops:v1:sp:1"], encoding="utf-8"
        )
        (args.out_dir / "stops_v1_sp_14.json").write_text(
            payloads["stops:v1:sp:14"], encoding="utf-8"
        )

    print(
        json.dumps(
            {
                "sp:1": {"count": len(go_stops), "bytes": len(payloads["stops:v1:sp:1"])},
                "sp:14": {"count": len(up_stops), "bytes": len(payloads["stops:v1:sp:14"])},
                "samples": {
                    "sp:1:1": go_stops.get(1),
                    "sp:1:77": go_stops.get(77),
                    "sp:14:101": up_stops.get(101),
                },
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
