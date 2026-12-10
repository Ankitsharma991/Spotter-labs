"""Traffic events on a route (from TomTom's traffic sections), in driver terms.

TomTom describes each event with a simple category and TPEG/TEC "cause" codes. We map them to a
small set of kinds the UI can draw (jam, road works, closure, accident, hazard), with a title,
a severity and a piece of advice. Traffic is what TomTom knows when the trip is planned (live
incidents plus its traffic prediction for the departure time), so it is most accurate for trips
starting soon.
"""
from typing import List

from .geo import round_point
from .routing_client import TrafficSection
from .route_line import RouteLine

KMH_TO_MPH = 0.621371

# TPEG/TEC main cause codes (the ones that matter to a truck driver).
CAUSE_TEXT = {
    1: "Congestion",
    2: "Accident",
    3: "Road works",
    4: "Lane restrictions",
    5: "Road impassable",
    6: "Slippery road",
    7: "Aquaplaning risk",
    8: "Fire",
    9: "Hazardous driving conditions",
    10: "Objects on the road",
    11: "Animals on the road",
    12: "People on the road",
    13: "Broken-down vehicle",
    14: "Wrong-way driver",
    15: "Rescue and recovery work",
    16: "Regulatory measure",
    17: "Extreme weather",
    18: "Reduced visibility",
    19: "Precipitation",
}
HAZARD_CAUSES = {4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19}
MAGNITUDE_TEXT = {1: "Minor", 2: "Moderate", 3: "Major"}

ADVICE = {
    "closure": "The road is closed here. Expect a diversion and check that it is legal for your truck.",
    "accident": "Accident reported. Slow down early, watch for stopped traffic and emergency vehicles.",
    "road_work": "Road works: lanes may be narrow and speed limits lower. Watch for workers and lane shifts.",
    "hazard": "Hazard reported on the road. Reduce speed and keep extra distance.",
    "jam": "Slow traffic. Keep a long gap and watch for a sudden end of queue.",
    "other": "Traffic event reported. Allow extra time.",
}

SIGNIFICANT_DELAY_SECONDS = 10 * 60


def _kind(section: TrafficSection):
    causes = set(section.cause_codes)
    if section.category == "ROAD_CLOSURE" or 5 in causes:
        return "closure"
    if 2 in causes:
        return "accident"
    if section.category == "ROAD_WORK" or 3 in causes:
        return "road_work"
    if causes & HAZARD_CAUSES:
        return "hazard"
    if section.category == "JAM" or 1 in causes:
        return "jam"
    return "other"


def _severity(kind, section: TrafficSection):
    if kind == "closure":
        return "critical"
    if kind in ("accident", "hazard") or section.magnitude == 3 or section.delay_seconds >= SIGNIFICANT_DELAY_SECONDS:
        return "warning"
    return "info"


def _title(kind, section: TrafficSection):
    if kind == "jam":
        magnitude = MAGNITUDE_TEXT.get(section.magnitude)
        return f"{magnitude} traffic jam" if magnitude else "Traffic jam"
    for code in section.cause_codes:
        if code in CAUSE_TEXT and code != 1:
            return CAUSE_TEXT[code]
    return {"closure": "Road closed", "road_work": "Road works", "other": "Traffic event"}.get(kind, "Traffic event")


def describe_traffic(sections: List[TrafficSection], line: RouteLine, total_delay_seconds: int):
    events = []
    for i, section in enumerate(sections):
        kind = _kind(section)
        start_mile = line.mile_at_index(section.start_index)
        end_mile = line.mile_at_index(section.end_index)
        start = line.point_at(start_mile)
        speed_mph = round(section.speed_kmh * KMH_TO_MPH) if section.speed_kmh is not None else None
        events.append(
            {
                "id": f"traffic-{i}",
                "kind": kind,
                "severity": _severity(kind, section),
                "title": _title(kind, section),
                "advice": ADVICE[kind],
                "causes": [CAUSE_TEXT[c] for c in section.cause_codes if c in CAUSE_TEXT],
                "start_mile": round(start_mile, 1),
                "end_mile": round(end_mile, 1),
                "length_miles": round(end_mile - start_mile, 1),
                "delay_minutes": round(section.delay_seconds / 60),
                "speed_mph": speed_mph,
                "eta": line.eta_at(start_mile).isoformat(),
                "lat": round(start[0], 5),
                "lng": round(start[1], 5),
                "path": [round_point(p) for p in line.slice(start_mile, end_mile)],
            }
        )
    return {
        "delay_minutes": round(total_delay_seconds / 60),
        "events": events,
    }
