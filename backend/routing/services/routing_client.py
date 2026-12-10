"""Truck routes from the TomTom Routing API.

We ask TomTom for the best truck route plus 2 alternatives. On some trips
(often short ones) TomTom returns fewer than 3, so we top up by routing through
a via-point offset to one side of the straight line between origin and
destination, which forces a different corridor.
"""
import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple

from routing.exceptions import ExternalServiceError, NoRouteFound

from .geo import METERS_PER_MILE, offset_point
from .http import HttpErrorResponse, get_json
from .tomtom import api_key

logger = logging.getLogger(__name__)

ROUTE_URL = "https://api.tomtom.com/routing/1/calculateRoute/{locations}/json"
LBS_PER_KG = 2.20462
ROUTE_COUNT = 3
# Sideways offsets (fraction of the straight-line distance) tried for detour routes.
VIA_OFFSETS = (0.15, -0.15, 0.3, -0.3)
# Two routes whose distance and duration are both within 1% are treated as the same.
DUPLICATE_TOLERANCE = 0.01


@dataclass
class TrafficSection:
    """A stretch of the route with a traffic event, as reported by TomTom (sectionType=traffic)."""

    start_index: int  # index into RouteOption.points
    end_index: int
    category: str  # TomTom simpleCategory: JAM, ROAD_WORK, ROAD_CLOSURE or OTHER
    magnitude: int  # 0 unknown, 1 minor, 2 moderate, 3 major, 4 undefined (closures, road works)
    delay_seconds: int
    speed_kmh: Optional[float]
    cause_codes: List[int] = field(default_factory=list)  # TPEG/TEC main cause codes


@dataclass
class RouteOption:
    points: List[Tuple[float, float]]
    distance_miles: float
    duration_seconds: int
    source: str  # "primary", "alternative" or "detour"
    traffic_delay_seconds: int = 0
    traffic_sections: List[TrafficSection] = field(default_factory=list)


def _format_depart_at(departure: datetime):
    """TomTom rejects departure times in the past, so anything that is (almost) now becomes 'now'."""
    now = datetime.now(timezone.utc)
    if departure <= now + timedelta(minutes=1):
        return "now"
    return departure.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_traffic_sections(route, index_map, point_count) -> List[TrafficSection]:
    sections = []
    for raw in route.get("sections", []):
        if raw.get("sectionType") != "TRAFFIC":
            continue
        try:
            start = index_map[raw["startPointIndex"]]
            end = index_map[min(raw["endPointIndex"], len(index_map) - 1)]
        except (KeyError, IndexError, TypeError):
            continue
        if not 0 <= start <= end < point_count:
            continue
        causes = (raw.get("tec") or {}).get("causes") or []
        sections.append(
            TrafficSection(
                start_index=start,
                end_index=end,
                category=raw.get("simpleCategory") or "OTHER",
                magnitude=int(raw.get("magnitudeOfDelay") or 0),
                delay_seconds=int(raw.get("delayInSeconds") or 0),
                speed_kmh=raw.get("effectiveSpeedInKmh"),
                cause_codes=[c["mainCauseCode"] for c in causes if isinstance(c.get("mainCauseCode"), int)],
            )
        )
    return sections


def _parse_route(route, source) -> RouteOption:
    points = []
    # TomTom's section indices count every point of every leg; we drop the point that two
    # consecutive legs share, so keep a map from TomTom's index to ours.
    index_map = []
    for leg in route.get("legs", []):
        leg_points = [(p["latitude"], p["longitude"]) for p in leg.get("points", [])]
        if points and leg_points and leg_points[0] == points[-1]:
            index_map.append(len(points) - 1)
            leg_points = leg_points[1:]
        for point in leg_points:
            index_map.append(len(points))
            points.append(point)
    summary = route["summary"]
    return RouteOption(
        points=points,
        distance_miles=summary["lengthInMeters"] / METERS_PER_MILE,
        duration_seconds=summary["travelTimeInSeconds"],
        source=source,
        traffic_delay_seconds=int(summary.get("trafficDelayInSeconds") or 0),
        traffic_sections=_parse_traffic_sections(route, index_map, len(points)),
    )


def _request_routes(locations, departure, load_lbs, max_alternatives):
    path = ":".join(f"{lat:.6f},{lng:.6f}" for lat, lng in locations)
    params = {
        "key": api_key(),
        "travelMode": "truck",
        "vehicleCommercial": "true",
        "vehicleWeight": int(round(load_lbs / LBS_PER_KG)),
        "departAt": _format_depart_at(departure),
        "routeType": "fastest",
        "traffic": "true",
        "sectionType": "traffic",  # jams, road works, closures and incidents on the route
        "maxAlternatives": max_alternatives,
    }
    data = get_json(ROUTE_URL.format(locations=path), params, service="Routing service")
    return data.get("routes", [])


def _is_duplicate(candidate: RouteOption, existing: List[RouteOption]):
    for route in existing:
        same_distance = abs(candidate.distance_miles - route.distance_miles) <= DUPLICATE_TOLERANCE * route.distance_miles
        same_time = abs(candidate.duration_seconds - route.duration_seconds) <= DUPLICATE_TOLERANCE * route.duration_seconds
        if same_distance and same_time:
            return True
    return False


def get_route_options(origin, destination, departure, load_lbs) -> List[RouteOption]:
    """Return up to 3 distinct truck routes, primary route first."""
    try:
        raw_routes = _request_routes([origin, destination], departure, load_lbs, ROUTE_COUNT - 1)
    except HttpErrorResponse as exc:
        if exc.status == 400:
            raise NoRouteFound("No truck route could be found between these locations.")
        raise

    options = []
    for i, raw in enumerate(raw_routes):
        option = _parse_route(raw, "primary" if i == 0 else "alternative")
        if len(option.points) >= 2 and not _is_duplicate(option, options):
            options.append(option)

    if not options:
        raise NoRouteFound("No truck route could be found between these locations.")

    for offset in VIA_OFFSETS:
        if len(options) >= ROUTE_COUNT:
            break
        via = offset_point(origin, destination, 0.5, offset)
        try:
            detours = _request_routes([origin, via, destination], departure, load_lbs, 0)
        except (HttpErrorResponse, ExternalServiceError):
            # The via-point may be somewhere unroutable (e.g. water); just try the next one.
            logger.info("Detour via offset %.2f failed, trying next", offset)
            continue
        if detours:
            option = _parse_route(detours[0], "detour")
            if not _is_duplicate(option, options):
                options.append(option)

    return options[:ROUTE_COUNT]
