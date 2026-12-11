#!/usr/bin/env python3
"""
Generate src/ttcRouteData.ts from the official City of Toronto / TTC Open Data GTFS feed.
Contains information licensed under the Open Government Licence - Toronto.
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

GTFS_URL = (
    "https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/"
    "7795b45e-e65a-4465-81fc-c36b9dfff169/resource/"
    "cfb6b2b8-6191-41e3-bda1-b175c51148cb/download/"
    "TTC%20Routes%20and%20Schedules%20Data.zip"
)

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
OUTPUT_PATH = REPO_ROOT / "src" / "ttcRouteData.ts"

# Fold 9xx express routes into their base corridor (standalone express routes kept as themselves)
EXPRESS_BUS_FOLD: dict[str, str] = {
    "902": "102",
    "924": "24",
    "925": "25",
    "929": "29",
    "935": "35",
    "937": "37",
    "938": "38",
    "939": "39",
    "941": "41",
    "943": "43",
    "944": "44",
    "945": "45",
    "952": "52",
    "953": "53",
    "954": "54",
    "960": "60",
    "968": "68",
    "984": "84",
    "985": "85",
    "986": "86",
    "989": "89",
    "995": "95",
    "996": "96",
}

# Fold 3xx Blue Night bus routes into their base daytime route (standalone 300/316 kept)
NIGHT_BUS_FOLD: dict[str, str] = {
    "307": "7",
    "315": "15",
    "320": "97",
    "322": "22",
    "324": "24",
    "325": "25",
    "329": "29",
    "334": "34",
    "335": "35",
    "336": "36",
    "337": "37",
    "339": "39",
    "340": "40",
    "341": "41",
    "343": "43",
    "345": "45",
    "352": "52",
    "353": "53",
    "354": "54",
    "363": "63",
    "365": "65",
    "373": "73",
    "384": "84",
    "385": "85",
    "386": "86",
    "395": "95",
    "396": "96",
}

# Fold 3xx night streetcar routes into their daytime 5xx route
NIGHT_STREETCAR_FOLD: dict[str, str] = {
    "301": "501",
    "303": "503",
    "304": "504",
    "305": "505",
    "306": "506",
    "310": "510",
    "312": "512",
}

CLASSIC_ROUTE_NAME_ALIASES: dict[str, str] = {
    "32": "EGLINTON WEST",
    "502": "DOWNTOWNER",
    "508": "LAKE SHORE",
    "514": "CHERRY",
}

CONNECTOR_SPLIT_RE = re.compile(
    r"\s+(?:AT|OPP|NEAR|NORTH OF|SOUTH OF|EAST OF|WEST OF)\s+"
)


def normalize_ttc_stop_text(raw: str) -> str:
    """Keep 100% in sync with normalizeTtcStopText in src/ttcRouteLookup.ts."""
    s = raw.strip().upper()
    # Strip quadrant side tokens like N/S, E/S, W/S and stop numbers before splitting slashes
    s = re.sub(r"\b[NEWS]/[NEWS]\b", " ", s)
    s = re.sub(r"\bSTOP\s*#?\s*\d+\b", " ", s)
    s = re.sub(r"\s+", " ", s).strip()

    # Convert "STREET A - STREET B" into "STREET A AT STREET B" when no connector is present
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

    # Strip trailing " - <Station/Landmark>" suffixes
    s = re.sub(r"\s+[-–—]\s+.*$", "", s)
    # Normalize Queen's and apostrophes before punctuation stripping
    s = re.sub(r"\bQUEEN['’]S\b", "QUEENS", s)
    s = re.sub(r"['’]", "", s)
    # Strip side/direction/bay/platform noise
    s = re.sub(r"\b(?:NORTH|SOUTH|EAST|WEST)\s+SIDE\b", " ", s)
    s = re.sub(r"\b(?:NEAR|FAR)\s+SIDE\b", " ", s)
    s = re.sub(
        r"\b(?:NORTHBOUND|SOUTHBOUND|EASTBOUND|WESTBOUND|NB|SB|EB|WB)\b",
        " ",
        s,
    )
    s = re.sub(r"\bBAY\s+\d+[A-Z]?\b", " ", s)
    s = re.sub(r"\bPLATFORM\s*\d*[A-Z]?\b", " ", s)
    # Normalize compass directions first, then connector phrasing and street types
    s = re.sub(r"\bWEST\b", "W", s)
    s = re.sub(r"\bEAST\b", "E", s)
    s = re.sub(r"\bNORTH\b", "N", s)
    s = re.sub(r"\bSOUTH\b", "S", s)
    # Normalize connectors between street names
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
    # Strip remaining punctuation and collapse whitespace
    s = re.sub(r"[^A-Z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_primary_street(normalized: str) -> str | None:
    parts = CONNECTOR_SPLIT_RE.split(normalized, maxsplit=1)
    if len(parts) == 2 and parts[0].strip():
        return parts[0].strip()
    return None


def normalize_station_key(raw_station: str) -> str:
    s = raw_station.strip().upper()
    s = re.sub(r"\bQUEEN['’]S\b", "QUEENS", s)
    s = re.sub(r"['’`.]", "", s)
    s = re.sub(r"\bSAINT\b", "ST", s)
    s = re.sub(r"\b(?:STATION|STN)\s*[-–—]\s*.*$", " ", s)
    s = re.sub(
        r"\s+[-–—]\s+.*\b(?:ENTRANCE|EXIT|CONCOURSE|PLATFORM|MEZZANINE|LOBBY|GATE|LEVEL|SIDE|TERMINAL|BAY)\b.*$",
        " ",
        s,
    )
    s = re.sub(r"\bBUS\s+BAY\b", " ", s)
    s = re.sub(r"\bBAY\s+\d+[A-Z]?\b", " ", s)
    s = re.sub(
        r"\b(?:SUBWAY|STATION|STN|BUS|TERMINAL|PLATFORM|LOOP|ENTRANCE|SIDE)\b",
        " ",
        s,
    )
    s = re.sub(r"[-–—/]", " ", s)
    s = re.sub(r"[^A-Z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def canonical_bus_code(num: str) -> str:
    if num in EXPRESS_BUS_FOLD:
        return EXPRESS_BUS_FOLD[num]
    if num in NIGHT_BUS_FOLD:
        return NIGHT_BUS_FOLD[num]
    return num


def canonical_streetcar_code(num: str) -> str:
    return NIGHT_STREETCAR_FOLD.get(num, num)


def top_candidates(
    counter: collections.Counter[str], max_items: int, ratio_threshold: float = 0.25
) -> list[str]:
    if not counter:
        return []
    ranked = sorted(
        counter.items(),
        key=lambda kv: (-kv[1], int(re.sub(r"\D", "", kv[0]) or "0"), kv[0]),
    )
    top_count = ranked[0][1]
    result = [ranked[0][0]]
    for code, cnt in ranked[1:]:
        if len(result) >= max_items:
            break
        if cnt >= top_count * ratio_threshold:
            result.append(code)
    return result


def is_community_bus(code: str) -> bool:
    return len(code) == 3 and code.startswith("4")


def filter_community_bus(counter: collections.Counter[str]) -> collections.Counter[str]:
    non_community = collections.Counter(
        {k: v for k, v in counter.items() if not is_community_bus(k)}
    )
    return non_community if non_community else counter


def is_station_bay_only(raw_stop: str, norm_stop: str) -> bool:
    if extract_primary_street(norm_stop) is not None:
        return False
    return bool(
        re.search(
            r"\b(?:STATION|BUS BAY|BUS TERMINAL|TERMINAL|PLATFORM)\b",
            raw_stop,
            re.I,
        )
    )


def extract_gtfs_station_key(raw_stop: str) -> str | None:
    if re.search(r"\bGO\s+STATION\b", raw_stop, re.I):
        return None
    m_suffix = re.search(
        r"\s[-–—]\s+([A-Za-z0-9\s.'’/-]+?)\s+Station\b", raw_stop, re.I
    )
    if m_suffix:
        key = normalize_station_key(m_suffix.group(1))
        return key or None
    if extract_primary_street(normalize_ttc_stop_text(raw_stop)) is None:
        m_prefix = re.match(
            r"^([A-Za-z0-9\s.'’/-]+?)\s+Station\b", raw_stop.strip(), re.I
        )
        if m_prefix:
            key = normalize_station_key(m_prefix.group(1))
            return key or None
    return None


DOWNTOWN_POLY: list[tuple[float, float]] = [
    (43.625, -79.433),
    (43.662, -79.433),
    (43.675, -79.410),
    (43.674, -79.365),
    (43.652, -79.349),
    (43.625, -79.355),
]


def point_in_polygon(
    lat: float, lon: float, poly: list[tuple[float, float]]
) -> bool:
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        yi, xi = poly[i]
        yj, xj = poly[j]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / (yj - yi) + xi
        ):
            inside = not inside
        j = i
    return inside


def classify_ttc_coords(lat: float, lon: float) -> str:
    steeles_lat = 43.798 + (lon - (-79.420)) * 0.228
    if lat > steeles_lat + 0.003:
        return "y"
    if lon < -79.608:
        return "i"
    if point_in_polygon(lat, lon, DOWNTOWN_POLY):
        return "d"
    if lon >= -79.281 - (lat - 43.670) * 0.418:
        return "s"
    if lon <= -79.485 - (lat - 43.645) * 0.56:
        return "k"
    lawrence_lat = 43.719 + (lon - (-79.402)) * 0.228
    if lat >= lawrence_lat:
        return "n"
    if lon >= -79.365 - (lat - 43.673) * 0.25:
        return "e"
    if lon <= -79.433 - (lat - 43.662) * 0.30:
        return "w"
    return "m"


def modal_zone(counter: collections.Counter[str]) -> str | None:
    if not counter:
        return None
    return sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]


def main() -> None:
    print(f"Downloading TTC GTFS from {GTFS_URL}...")
    raw_zip = urllib.request.urlopen(GTFS_URL, timeout=60).read()
    zf = zipfile.ZipFile(io.BytesIO(raw_zip))

    routes: dict[str, tuple[str, str, str]] = {}
    route_names: dict[str, str] = {}
    with zf.open("routes.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            short = row["route_short_name"].strip().upper()
            long_name = re.sub(r"\s+", " ", row["route_long_name"].strip()).upper()
            rtype = row["route_type"].strip()
            routes[row["route_id"]] = (short, long_name, rtype)
            if rtype in ("0", "3") and short not in ("5", "6"):
                route_names[short] = long_name

    for code, name in CLASSIC_ROUTE_NAME_ALIASES.items():
        route_names.setdefault(code, name)

    trip_route: dict[str, str] = {}
    with zf.open("trips.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            trip_route[row["trip_id"]] = row["route_id"]

    stop_meta: dict[str, tuple[str, str, str | None, str | None, str | None]] = {}
    stop_zone_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    street_zone_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    with zf.open("stops.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            sid = row["stop_id"]
            raw_stop = row["stop_name"].strip()
            norm_stop = normalize_ttc_stop_text(raw_stop)
            if not norm_stop:
                continue
            primary = extract_primary_street(norm_stop)
            station_key = extract_gtfs_station_key(raw_stop)
            zone: str | None = None
            try:
                lat = float(row.get("stop_lat") or "")
                lon = float(row.get("stop_lon") or "")
                if lat != 0.0 and lon != 0.0:
                    zone = classify_ttc_coords(lat, lon)
            except ValueError:
                zone = None
            stop_meta[sid] = (raw_stop, norm_stop, primary, station_key, zone)
            if zone and not is_station_bay_only(raw_stop, norm_stop):
                stop_zone_counts[norm_stop][zone] += 1
                if primary:
                    street_zone_counts[primary][zone] += 1

    bus_stop_raw_names: dict[str, str] = {}
    bus_stop_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    bus_street_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    bus_station_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    streetcar_stop_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    route_zone_counts: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    day_bus_norm_stops: set[str] = set()
    all_streetcar_norm_stops: set[str] = set()
    subway_norm_stops: set[str] = set()

    with zf.open("stop_times.txt") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
        header = next(reader)
        trip_idx = header.index("trip_id")
        stop_idx = header.index("stop_id")
        for row in reader:
            rid = trip_route.get(row[trip_idx])
            if not rid:
                continue
            short, _, rtype = routes[rid]
            meta = stop_meta.get(row[stop_idx])
            if not meta:
                continue
            raw_stop, norm_stop, primary, station_key, zone = meta

            if rtype == "1" or short in ("1", "2", "4", "5", "6"):
                subway_norm_stops.add(norm_stop)
                continue
            if rtype not in ("0", "3"):
                continue

            if rtype == "0":
                canon_sc = canonical_streetcar_code(short)
                streetcar_stop_counts[norm_stop][canon_sc] += 1
                all_streetcar_norm_stops.add(norm_stop)
                if zone:
                    route_zone_counts[canon_sc][zone] += 1
                    if short != canon_sc:
                        route_zone_counts[short][zone] += 1
            else:
                canon_bus = canonical_bus_code(short)
                bus_stop_counts[norm_stop][canon_bus] += 1
                bus_stop_raw_names.setdefault(norm_stop, raw_stop)
                if primary:
                    bus_street_counts[primary][canon_bus] += 1
                if not (len(short) == 3 and short[0] in ("3", "4")):
                    day_bus_norm_stops.add(norm_stop)
                if station_key:
                    bus_station_counts[station_key][canon_bus] += 1
                if zone:
                    route_zone_counts[canon_bus][zone] += 1
                    if short != canon_bus:
                        route_zone_counts[short][zone] += 1

    # 1. Street-level primary bus route map
    bus_street_routes: dict[str, list[str]] = {}
    for street, raw_cnt in sorted(bus_street_counts.items()):
        filtered = filter_community_bus(raw_cnt)
        cands = top_candidates(filtered, max_items=2, ratio_threshold=0.25)
        if cands:
            bus_street_routes[street] = cands

    # 2. Stop-level bus overrides (only when stop differs from primary street or lacks connector, excluding pure station bays)
    bus_stop_routes: dict[str, list[str]] = {}
    for norm_stop, raw_cnt in sorted(bus_stop_counts.items()):
        raw_stop = bus_stop_raw_names.get(norm_stop, norm_stop)
        if is_station_bay_only(raw_stop, norm_stop):
            continue
        filtered = filter_community_bus(raw_cnt)
        cands = top_candidates(filtered, max_items=3, ratio_threshold=0.25)
        if not cands:
            continue
        primary = extract_primary_street(norm_stop)
        if primary and bus_street_routes.get(primary) == cands:
            continue
        bus_stop_routes[norm_stop] = cands

    # 3. Station-level bus routes
    bus_station_routes: dict[str, list[str]] = {}
    for st_key, raw_cnt in sorted(bus_station_counts.items()):
        filtered = filter_community_bus(raw_cnt)
        # Keep routes with meaningful presence (>= 10% of top or all routes >= 50 trips) sorted cleanly
        top_c = max(filtered.values()) if filtered else 0
        codes = [
            k
            for k, v in sorted(
                filtered.items(),
                key=lambda kv: (-kv[1], int(re.sub(r"\D", "", kv[0]) or "0"), kv[0]),
            )
            if v >= top_c * 0.1 or v >= 50
        ]
        if codes:
            bus_station_routes[st_key] = codes

    # Also ensure mainline abbreviated aliases (e.g. EGLINTON W alongside EGLINTON WEST) if any exist
    for alias_long, alias_short in [
        ("EGLINTON WEST", "EGLINTON W"),
        ("LAWRENCE WEST", "LAWRENCE W"),
        ("SHEPPARD WEST", "SHEPPARD W"),
        ("FINCH WEST", "FINCH W"),
        ("ST CLAIR WEST", "ST CLAIR W"),
        ("DUNDAS WEST", "DUNDAS W"),
        ("MAIN STREET", "MAIN ST"),
    ]:
        if alias_long in bus_station_routes and alias_short not in bus_station_routes:
            bus_station_routes[alias_short] = bus_station_routes[alias_long]
        elif alias_short in bus_station_routes and alias_long not in bus_station_routes:
            bus_station_routes[alias_long] = bus_station_routes[alias_short]

    # 4. Streetcar stop routes & streetcar-only stops
    streetcar_stop_routes: dict[str, list[str]] = {}
    for norm_stop, cnt in sorted(streetcar_stop_counts.items()):
        cands = top_candidates(cnt, max_items=2, ratio_threshold=0.25)
        if cands:
            streetcar_stop_routes[norm_stop] = cands

    streetcar_only_stops = sorted(
        s
        for s in (
            all_streetcar_norm_stops - day_bus_norm_stops - subway_norm_stops
        )
        if sum(streetcar_stop_counts[s].values())
        > sum(bus_stop_counts[s].values())
    )

    # 5. Geographic zone maps (routes, streets, and per-stop overrides when differing from street modal zone)
    route_zones: dict[str, str] = {}
    for code in sorted(
        route_zone_counts.keys(),
        key=lambda x: (int(re.sub(r"\D", "", x) or "0"), x),
    ):
        mz = modal_zone(route_zone_counts[code])
        if mz:
            route_zones[code] = mz

    street_zones: dict[str, str] = {}
    for street in sorted(street_zone_counts.keys()):
        mz = modal_zone(street_zone_counts[street])
        if mz:
            street_zones[street] = mz

    stop_zone_overrides: dict[str, str] = {}
    for norm_stop in sorted(stop_zone_counts.keys()):
        mz = modal_zone(stop_zone_counts[norm_stop])
        if not mz:
            continue
        primary = extract_primary_street(norm_stop)
        if primary and street_zones.get(primary) == mz:
            continue
        stop_zone_overrides[norm_stop] = mz

    sorted_route_names = {
        k: route_names[k]
        for k in sorted(
            route_names.keys(),
            key=lambda x: (int(re.sub(r"\D", "", x) or "0"), x),
        )
    }

    def pack_route_map(mapping: dict[str, list[str]]) -> dict[str, str]:
        return {k: "|".join(v) for k, v in mapping.items()}

    def compact_json(obj: object) -> str:
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))

    sorted_bus_station_routes = dict(sorted(bus_station_routes.items()))

    ts_lines = [
        "/* eslint-disable */",
        "// Auto-generated by scripts/generate-ttc-route-data.py from TTC Open Data GTFS.",
        "// Contains information licensed under the Open Government Licence - Toronto.",
        "",
        "export const TTC_ROUTE_NAMES: Readonly<Record<string, string>> =",
        f"  {compact_json(sorted_route_names)};",
        "",
        "export const TTC_BUS_STREET_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack_route_map(bus_street_routes))};",
        "",
        "export const TTC_BUS_STOP_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack_route_map(bus_stop_routes))};",
        "",
        "export const TTC_BUS_STATION_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack_route_map(sorted_bus_station_routes))};",
        "",
        "export const TTC_STREETCAR_STOP_ROUTES: Readonly<Record<string, string>> =",
        f"  {compact_json(pack_route_map(streetcar_stop_routes))};",
        "",
        "export const TTC_STREETCAR_ONLY_STOPS: readonly string[] =",
        f"  {compact_json(streetcar_only_stops)};",
        "",
        "export const TTC_ROUTE_ZONES: Readonly<Record<string, string>> =",
        f"  {compact_json(route_zones)};",
        "",
        "export const TTC_STREET_ZONES: Readonly<Record<string, string>> =",
        f"  {compact_json(street_zones)};",
        "",
        "export const TTC_STOP_ZONE_OVERRIDES: Readonly<Record<string, string>> =",
        f"  {compact_json(stop_zone_overrides)};",
        "",
    ]

    content = "\n".join(ts_lines)
    OUTPUT_PATH.write_text(content, encoding="utf-8")

    raw_bytes = len(content.encode("utf-8"))
    gz_bytes = len(gzip.compress(content.encode("utf-8")))
    print(f"Wrote {OUTPUT_PATH.relative_to(REPO_ROOT)}: {raw_bytes:,} bytes raw ({gz_bytes:,} bytes gzipped)")
    print(
        f"Counts: routeNames={len(sorted_route_names)}, "
        f"busStreets={len(bus_street_routes)}, "
        f"busStopOverrides={len(bus_stop_routes)}, "
        f"busStations={len(sorted_bus_station_routes)}, "
        f"streetcarStops={len(streetcar_stop_routes)}, "
        f"streetcarOnlyStops={len(streetcar_only_stops)}, "
        f"routeZones={len(route_zones)}, "
        f"streetZones={len(street_zones)}, "
        f"stopZoneOverrides={len(stop_zone_overrides)}"
    )

    # Verification prints
    for test_stop in [
        "DUFFERIN ST AT QUEEN ST W",
        "DUFFERIN ST AT FINCH AVE W",
        "KING ST W AT SPADINA AVE",
        "EASTDALE AVE AT GOODWOOD PARK CRES",
        "STEELES AVE E AT YONGE ST",
        "MEADOWVALE RD AT SHEPPARD AVE E",
        "QUEEN ST E AT WOODBINE AVE",
        "BLOOR ST W AT KIPLING AVE",
    ]:
        n = normalize_ttc_stop_text(test_stop)
        p = extract_primary_street(n)
        bus_match = bus_stop_routes.get(n) or (bus_street_routes.get(p) if p else None)
        sc_match = streetcar_stop_routes.get(n)
        zone_match = stop_zone_overrides.get(n) or (street_zones.get(p) if p else None)
        print(f"  Sample {test_stop}: bus={bus_match}, sc={sc_match}, zone={zone_match}")

    for st in ["DUFFERIN", "BATHURST", "FINCH", "OSSINGTON"]:
        print(f"  Station {st}: {sorted_bus_station_routes.get(st)}")


if __name__ == "__main__":
    main()
