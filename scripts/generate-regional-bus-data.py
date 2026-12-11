#!/usr/bin/env python3
"""
Generate src/regionalBusData.ts from official MiWay and GO Transit Open Data GTFS feeds.
"""

from __future__ import annotations

import collections
import csv
import gzip
import io
import json
import pathlib
import re
import urllib.request
import zipfile

MIWAY_GTFS_URL = "https://www.miapp.ca/GTFS/google_transit.zip"
GO_GTFS_URL = (
    "https://assets.metrolinx.com/raw/upload/Documents/Metrolinx/Open%20Data/GO-GTFS.zip"
)

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
OUTPUT_PATH = REPO_ROOT / "src" / "regionalBusData.ts"

CONNECTOR_SPLIT_RE = re.compile(
    r"\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+"
)


def normalize_stop_text(raw: str) -> str:
    """Keep normalized stop keys compatible with normalizeTtcStopText in src/ttcRouteLookup.ts."""
    s = raw.strip().upper()
    s = re.sub(r"\b[NEWS]/[NEWS]\b", " ", s)
    s = re.sub(r"\bSTOP\s*#?\s*\d+\b", " ", s)
    s = re.sub(r"\s+", " ", s).strip()

    has_connector = bool(re.search(r"[@&/]|\b(?:AT|OPP|OPPOSITE|NEAR)\b", s))
    if not has_connector:
        dash_pair = re.match(r"^(.+?)\s+[-–—]\s+(.+)$", s)
        if dash_pair:
            rhs = dash_pair.group(2).strip()
            is_facility_rhs = bool(
                re.search(
                    r"\b(?:STATION|STN|ENTRANCE|EXIT|CONCOURSE|PLATFORM|TERMINAL|BAY|LOOP)\b",
                    rhs,
                )
            )
            is_street_rhs = bool(
                re.search(
                    r"\b(?:ST|STREET|AVE|AVENUE|RD|ROAD|BLVD|BOULEVARD|DR|DRIVE|CRES|CRESCENT|CRT|COURT|PL|PLACE|PKWY|PKY|PARKWAY|TERR|TERRACE|GDNS|GARDENS|SQ|SQUARE|WAY|LANE|TRAIL|GATE|CIR|CIRCLE|LINE)(?:\s+(?:N|S|E|W|NORTH|SOUTH|EAST|WEST))?\.?$",
                    rhs,
                )
            )
            if is_street_rhs and not is_facility_rhs:
                s = f"{dash_pair.group(1).strip()} AT {rhs}"

    s = re.sub(r"\s+[-–—]\s+.*$", "", s)
    s = re.sub(r"\bQUEEN['’]S\b", "QUEENS", s)
    s = re.sub(r"['’]", "", s)
    s = re.sub(r"\b(?:NORTH|SOUTH|EAST|WEST)\s+SIDE\b", " ", s)
    s = re.sub(r"\b(?:NEAR|FAR)\s+SIDE\b", " ", s)
    s = re.sub(
        r"\b(?:NORTHBOUND|SOUTHBOUND|EASTBOUND|WESTBOUND|NB|SB|EB|WB)\b",
        " ",
        s,
    )
    s = re.sub(r"\bBAY\s+\d+[A-Z]?\b", " ", s)
    s = re.sub(r"\bPLATFORM\s*\d*[A-Z]?\b", " ", s)
    s = re.sub(r"\bWEST\b", "W", s)
    s = re.sub(r"\bEAST\b", "E", s)
    s = re.sub(r"\bNORTH\b", "N", s)
    s = re.sub(r"\bSOUTH\b", "S", s)
    s = re.sub(r"\s*[@&/]\s*", " AT ", s)
    s = re.sub(r"([A-Z])\s+AND\s+(?=[A-Z])", r"\1 AT ", s)
    s = re.sub(r"\bN\s+OF\b", "NORTH OF", s)
    s = re.sub(r"\bS\s+OF\b", "SOUTH OF", s)
    s = re.sub(r"\bE\s+OF\b", "EAST OF", s)
    s = re.sub(r"\bW\s+OF\b", "WEST OF", s)
    s = re.sub(r"\bOPPOSITE\b", "OPP", s)
    s = re.sub(r"\bSTREET\b", "ST", s)
    s = re.sub(r"\bAVENUE\b", "AVE", s)
    s = re.sub(r"\bBOULEVARD\b", "BLVD", s)
    s = re.sub(r"\bROAD\b", "RD", s)
    s = re.sub(r"\bDRIVE\b", "DR", s)
    s = re.sub(r"\bCRESCENT\b", "CRES", s)
    s = re.sub(r"\bCOURT\b", "CRT", s)
    s = re.sub(r"\bPLACE\b", "PL", s)
    s = re.sub(r"\b(?:PARKWAY|PKY)\b", "PKWY", s)
    s = re.sub(r"\bTERRACE\b", "TERR", s)
    s = re.sub(r"\bGARDENS\b", "GDNS", s)
    s = re.sub(r"\bSQUARE\b", "SQ", s)
    s = re.sub(r"\bSAINT\b", "ST", s)
    s = re.sub(r"[^A-Z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_primary_street(normalized: str) -> str | None:
    parts = CONNECTOR_SPLIT_RE.split(normalized, maxsplit=1)
    if len(parts) == 2 and parts[0].strip():
        return parts[0].strip()
    return None


def route_sort_key(code: str) -> tuple[int, str]:
    digits = re.sub(r"\D", "", code)
    return (int(digits) if digits else 0, code)


def top_candidates(
    counter: collections.Counter[str], max_items: int, ratio_threshold: float = 0.25
) -> list[str]:
    if not counter:
        return []
    ranked = sorted(
        counter.items(),
        key=lambda kv: (-kv[1], route_sort_key(kv[0])),
    )
    top_count = ranked[0][1]
    result = [ranked[0][0]]
    for code, cnt in ranked[1:]:
        if len(result) >= max_items:
            break
        if cnt >= top_count * ratio_threshold:
            result.append(code)
    return result


def download_gtfs(url: str) -> zipfile.ZipFile:
    print(f"Downloading {url}...")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    raw = urllib.request.urlopen(req, timeout=60).read()
    return zipfile.ZipFile(io.BytesIO(raw))


def build_miway_tables() -> tuple[
    dict[str, str], dict[str, list[str]], dict[str, list[str]], dict[str, list[str]]
]:
    zf = download_gtfs(MIWAY_GTFS_URL)

    routes: dict[str, tuple[str, str, str]] = {}
    route_names: dict[str, str] = {}
    with zf.open("routes.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            short = row["route_short_name"].strip().upper()
            long_name = re.sub(r"\s+", " ", row["route_long_name"].strip()).upper()
            rtype = row["route_type"].strip()
            routes[row["route_id"]] = (short, long_name, rtype)
            if rtype == "3" and short:
                route_names[short] = long_name

    trip_route: dict[str, str] = {}
    with zf.open("trips.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            trip_route[row["trip_id"]] = row["route_id"]

    stop_meta: dict[str, tuple[str, str, str | None]] = {}
    with zf.open("stops.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            raw_stop = row["stop_name"].strip()
            norm_stop = normalize_stop_text(raw_stop)
            if not norm_stop:
                continue
            primary = extract_primary_street(norm_stop)
            stop_meta[row["stop_id"]] = (raw_stop, norm_stop, primary)

    stop_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    street_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    stop_raw_names: dict[str, str] = {}

    with zf.open("stop_times.txt") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
        header = next(reader)
        trip_idx = header.index("trip_id")
        stop_idx = header.index("stop_id")
        for row in reader:
            rid = trip_route.get(row[trip_idx])
            if not rid or rid not in routes:
                continue
            short, _, rtype = routes[rid]
            if rtype != "3" or not short:
                continue
            meta = stop_meta.get(row[stop_idx])
            if not meta:
                continue
            raw_stop, norm_stop, primary = meta
            stop_counts[norm_stop][short] += 1
            stop_raw_names.setdefault(norm_stop, raw_stop)
            if primary:
                street_counts[primary][short] += 1

    street_routes: dict[str, list[str]] = {}
    for street, cnt in sorted(street_counts.items()):
        cands = top_candidates(cnt, max_items=2, ratio_threshold=0.25)
        if cands:
            street_routes[street] = cands

    stop_routes: dict[str, list[str]] = {}
    hub_routes: dict[str, list[str]] = {}

    for norm_stop, cnt in sorted(stop_counts.items()):
        top_c = max(cnt.values())
        sig_routes = [
            k
            for k, v in sorted(
                cnt.items(), key=lambda kv: (-kv[1], route_sort_key(kv[0]))
            )
            if v >= max(5, top_c * 0.05)
        ]
        if not sig_routes:
            sig_routes = [k for k, _ in cnt.most_common(1)]

        is_hub = len(sig_routes) > 4 or (
            len(sig_routes) >= 4
            and bool(
                re.search(
                    r"\b(?:TERMINAL|STATION|GO|SQUARE ONE|UTM|CENTRE|MALL|HUB)\b",
                    norm_stop,
                )
            )
        )
        if is_hub:
            hub_routes[norm_stop] = sig_routes[:14]
            continue

        cands = top_candidates(cnt, max_items=3, ratio_threshold=0.25)
        if not cands:
            continue
        primary = extract_primary_street(norm_stop)
        if primary and street_routes.get(primary) == cands:
            continue
        stop_routes[norm_stop] = cands

    sorted_names = {
        k: route_names[k] for k in sorted(route_names.keys(), key=route_sort_key)
    }
    return sorted_names, street_routes, stop_routes, hub_routes


def build_go_bus_tables() -> tuple[dict[str, str], dict[str, list[str]]]:
    zf = download_gtfs(GO_GTFS_URL)

    routes: dict[str, tuple[str, str, str]] = {}
    route_names: dict[str, str] = {}
    with zf.open("routes.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            short = row["route_short_name"].strip().upper()
            long_name = re.sub(r"\s+", " ", row["route_long_name"].strip()).upper()
            rtype = row["route_type"].strip()
            routes[row["route_id"]] = (short, long_name, rtype)
            if rtype == "3" and short:
                route_names[short] = long_name

    trip_route: dict[str, str] = {}
    with zf.open("trips.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            trip_route[row["trip_id"]] = row["route_id"]

    stop_norm: dict[str, str] = {}
    with zf.open("stops.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            raw_stop = row["stop_name"].strip()
            norm = normalize_stop_text(raw_stop)
            if norm:
                stop_norm[row["stop_id"]] = norm

    stop_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    with zf.open("stop_times.txt") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
        header = next(reader)
        trip_idx = header.index("trip_id")
        stop_idx = header.index("stop_id")
        for row in reader:
            rid = trip_route.get(row[trip_idx])
            if not rid or rid not in routes:
                continue
            short, _, rtype = routes[rid]
            if rtype != "3" or not short:
                continue
            norm = stop_norm.get(row[stop_idx])
            if not norm:
                continue
            stop_counts[norm][short] += 1

    go_stop_routes: dict[str, list[str]] = {}
    for norm_stop, cnt in sorted(stop_counts.items()):
        top_c = max(cnt.values())
        codes = [
            k
            for k, v in sorted(
                cnt.items(), key=lambda kv: (-kv[1], route_sort_key(kv[0]))
            )
            if v >= max(3, top_c * 0.05)
        ]
        if not codes:
            codes = [k for k, _ in cnt.most_common(1)]
        go_stop_routes[norm_stop] = codes[:12]

    sorted_names = {
        k: route_names[k] for k in sorted(route_names.keys(), key=route_sort_key)
    }
    return sorted_names, go_stop_routes


def main() -> None:
    miway_names, miway_streets, miway_stops, miway_hubs = build_miway_tables()
    go_names, go_stops = build_go_bus_tables()

    def pack(mapping: dict[str, list[str]]) -> dict[str, str]:
        return {k: "|".join(v) for k, v in mapping.items()}

    def compact_json(obj: object) -> str:
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))

    ts_lines = [
        "/* eslint-disable */",
        "// Auto-generated by scripts/generate-regional-bus-data.py from MiWay & GO Transit Open Data GTFS.",
        "",
        "export const MIWAY_ROUTE_NAMES: Readonly<Record<string, string>> =",
        f"  {compact_json(miway_names)};",
        "",
        "export const MIWAY_STREET_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack(miway_streets))};",
        "",
        "export const MIWAY_STOP_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack(miway_stops))};",
        "",
        "export const MIWAY_HUB_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack(miway_hubs))};",
        "",
        "export const GO_BUS_ROUTE_NAMES: Readonly<Record<string, string>> =",
        f"  {compact_json(go_names)};",
        "",
        "export const GO_BUS_STOP_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack(go_stops))};",
        "",
    ]

    content = "\n".join(ts_lines)
    OUTPUT_PATH.write_text(content, encoding="utf-8")

    raw_bytes = len(content.encode("utf-8"))
    gz_bytes = len(gzip.compress(content.encode("utf-8")))
    print(
        f"Wrote {OUTPUT_PATH.relative_to(REPO_ROOT)}: {raw_bytes:,} bytes raw ({gz_bytes:,} bytes gzipped)"
    )
    print(
        f"Counts: miwayRoutes={len(miway_names)}, miwayStreets={len(miway_streets)}, "
        f"miwayStops={len(miway_stops)}, miwayHubs={len(miway_hubs)}, "
        f"goBusRoutes={len(go_names)}, goBusStops={len(go_stops)}"
    )


if __name__ == "__main__":
    main()
