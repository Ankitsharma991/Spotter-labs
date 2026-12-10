"""Places to stop along a route: fuel, truck stops, rest areas and EV chargers.

Uses TomTom's Search Along Route API: one search per kind of stop (4 calls, run in parallel),
limited to places within a 15-minute detour. Results are cached per route geometry, and if
one search fails the others are still returned.

TomTom's `dist` field is not the distance along the route, so each stop's mile is found by
snapping it to the nearest point of the route.
"""
import hashlib
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from django.core.cache import cache

from routing.exceptions import ExternalServiceError

from .geo import thin_polyline
from .http import post_json
from .route_line import RouteLine
from .tomtom import api_key

logger = logging.getLogger(__name__)

SEARCH_URL = "https://api.tomtom.com/search/2/searchAlongRoute/{query}.json"
MAX_DETOUR_SECONDS = 15 * 60
RESULTS_PER_KIND = 20  # TomTom's maximum
ROUTE_POINTS_FOR_SEARCH = 150  # evenly spaced points sent to TomTom
CACHE_SECONDS = 6 * 60 * 60
MAX_OFF_ROUTE_MILES = 15  # ignore anything that snaps implausibly far from the route

# kind -> (search text, TomTom category ids). The text matters: TomTom ranks by it, and
# these phrases gave the best coverage in testing.
STOP_KINDS = {
    "truck_stop": ("truck stop", "7358"),
    "fuel": ("petrol station", "7311"),
    "rest_area": ("rest area", "7395"),
    "ev": ("ev charging", "7309"),
}
# When the same place comes back for several kinds, keep the most useful one for a trucker.
KIND_PRIORITY = ["truck_stop", "fuel", "rest_area", "ev"]


def _search_points(line: RouteLine):
    spacing = max(line.total_miles / ROUTE_POINTS_FOR_SEARCH, 0.1)
    return [{"lat": round(lat, 5), "lon": round(lng, 5)} for lat, lng in thin_polyline(line.points, spacing)]


def _search(kind, points):
    query, categories = STOP_KINDS[kind]
    data = post_json(
        SEARCH_URL.format(query=query),
        params={
            "key": api_key(),
            "maxDetourTime": MAX_DETOUR_SECONDS,
            "limit": RESULTS_PER_KIND,
            "categorySet": categories,
        },
        body={"route": {"points": points}},
        service="Places search",
    )
    return data.get("results", [])


def _connectors(result):
    connectors = []
    for connector in (result.get("chargingPark") or {}).get("connectors", []):
        kind = connector.get("connectorType")
        if kind:
            connectors.append({"type": kind, "power_kw": connector.get("ratedPowerKW")})
    return connectors


def _parse(kind, result):
    poi = result.get("poi") or {}
    position = result.get("position") or {}
    if "lat" not in position or "lon" not in position:
        return None
    brands = [b["name"] for b in poi.get("brands", []) if b.get("name")]
    return {
        "id": result.get("id"),
        "kind": kind,
        "name": poi.get("name") or "Unnamed",
        "brand": brands[0] if brands else None,
        "address": (result.get("address") or {}).get("freeformAddress"),
        "phone": poi.get("phone"),
        "lat": round(position["lat"], 5),
        "lng": round(position["lon"], 5),
        "detour_minutes": round((result.get("detourTime") or 0) / 60),
        "detour_miles": round((result.get("detourDistance") or 0) / 1609.344, 1),
        "fuel_types": result.get("fuelTypes") or [],
        "connectors": _connectors(result),
    }


def _geometry_key(line: RouteLine):
    digest = hashlib.sha1()
    for lat, lng in line.points:
        digest.update(f"{lat:.3f},{lng:.3f};".encode())
    return f"stops:v1:{digest.hexdigest()}"


def _find_stops(line: RouteLine):
    points = _search_points(line)
    found, failed = {}, []
    with ThreadPoolExecutor(max_workers=len(STOP_KINDS)) as pool:
        futures = {kind: pool.submit(_search, kind, points) for kind in STOP_KINDS}
        for kind in KIND_PRIORITY:
            try:
                results = futures[kind].result()
            except ExternalServiceError as exc:
                logger.warning("Stop search for %s failed: %s", kind, exc)
                failed.append(kind)
                continue
            for result in results:
                stop = _parse(kind, result)
                if stop and stop["id"] and stop["id"] not in found:
                    found[stop["id"]] = stop
    return list(found.values()), failed


def stops_along_route(points, departure: datetime, duration_seconds):
    line = RouteLine(points, departure, duration_seconds)
    key = _geometry_key(line)
    cached = cache.get(key)
    if cached is None:
        stops, failed = _find_stops(line)
        if len(failed) == len(STOP_KINDS):
            raise ExternalServiceError("Places search is unavailable right now. Please try again.")
        cached = {"stops": stops, "failed": failed}
        if not failed:  # don't keep a partial answer around for hours
            cache.set(key, cached, CACHE_SECONDS)

    stops = []
    for stop in cached["stops"]:
        mile, off_route = line.nearest_mile((stop["lat"], stop["lng"]))
        if off_route > MAX_OFF_ROUTE_MILES:
            continue
        stops.append({**stop, "mile": round(mile, 1), "eta": line.eta_at(mile).isoformat()})
    stops.sort(key=lambda s: s["mile"])
    return {"stops": stops, "unavailable": cached["failed"]}
