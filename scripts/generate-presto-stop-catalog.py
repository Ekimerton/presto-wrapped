#!/usr/bin/env python3
"""Generate api/prestoStopCatalog.json from public PRESTO GO Transit & UP Express catalogs.

Fetches SALES_STOPS_1 / STOPS_1 ("1": GO Transit) and SALES_STOPS_14 / STOPS_14
("14": UP Express), preserves any other agency stop buckets already present in
api/prestoStopCatalog.json, and writes sorted compact JSON.

Usage:
  python3 scripts/generate-presto-stop-catalog.py
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys
import urllib.request

DOMAIN_QUERY_PUBLIC_URL = (
    "https://api-prod.prestoprod.net/atsnewcustomer/v3/domain/queryDomainValues"
)
APIM_KEY = "4464e49440d644d2962d6796ec93571a"
MAX_ENTRIES_PER_BUCKET = 25_000
ALLOWED_PROVIDER_IDS = {1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14}

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_PATH = REPO_ROOT / "api" / "prestoStopCatalog.json"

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


def sanitize_stop_label(raw_label: str, agency_name: str = "") -> str | None:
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
    if (
        agency_name.strip() and lower == agency_name.strip().lower()
    ) or lower in GENERIC_LOCATION_LABELS:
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
        value_id = (
            num_val if num_val is not None and 0 < num_val < 10_000_000 else None
        )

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


def load_existing_other_buckets(output_path: pathlib.Path) -> dict[int, dict[int, str]]:
    if not output_path.exists():
        return {}
    try:
        raw = json.loads(output_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    if not isinstance(raw, dict):
        return {}

    preserved: dict[int, dict[int, str]] = {}
    for sp_key, raw_stops in raw.items():
        if not str(sp_key).isdigit():
            continue
        sp_id = int(sp_key)
        if sp_id not in ALLOWED_PROVIDER_IDS or not isinstance(raw_stops, dict):
            continue
        bucket: dict[int, str] = {}
        for stop_key, raw_label in raw_stops.items():
            if not str(stop_key).isdigit() or not isinstance(raw_label, str):
                continue
            stop_id = int(stop_key)
            if not (0 < stop_id < 10_000_000):
                continue
            clean = sanitize_stop_label(raw_label)
            if clean:
                bucket[stop_id] = clean
        if bucket:
            preserved[sp_id] = bucket
    return preserved


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=pathlib.Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Path to write api/prestoStopCatalog.json",
    )
    args = parser.parse_args()

    catalog = load_existing_other_buckets(args.output)
    catalog[1] = build_agency_catalog("GO Transit", ["SALES_STOPS_1", "STOPS_1"])
    catalog[14] = build_agency_catalog("UP Express", ["SALES_STOPS_14", "STOPS_14"])

    sorted_catalog = {
        str(sp_id): {
            str(stop_id): catalog[sp_id][stop_id]
            for stop_id in sorted(catalog[sp_id].keys())[:MAX_ENTRIES_PER_BUCKET]
        }
        for sp_id in sorted(catalog.keys())
        if catalog[sp_id]
    }

    encoded = json.dumps(sorted_catalog, ensure_ascii=False, separators=(",", ":"))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(encoded + "\n", encoding="utf-8")

    print(
        json.dumps(
            {
                "output": str(args.output),
                "bytes": len(encoded),
                "agencies": {k: len(v) for k, v in sorted_catalog.items()},
                "samples": {
                    "sp:1:1": sorted_catalog.get("1", {}).get("1"),
                    "sp:1:10": sorted_catalog.get("1", {}).get("10"),
                    "sp:14:101": sorted_catalog.get("14", {}).get("101"),
                    "sp:14:104": sorted_catalog.get("14", {}).get("104"),
                },
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
