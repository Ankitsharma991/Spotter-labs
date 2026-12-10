"""Driver briefing for a route: weather warnings, required breaks and a pre-trip checklist.

Everything here is derived from data the planner already has (checkpoints, travel time, load,
traffic), so it costs no extra API calls.

- Weather warnings: consecutive checkpoints at Moderate or worse become one stretch
  ("mile 340-415, around 3 AM: strong crosswinds"), with the main hazard and driving advice.
- Breaks: US FMCSA hours-of-service rules for property-carrying drivers: a 30-minute break
  after 8 hours of driving, and at most 11 hours of driving before a 10-hour off-duty rest.
- Late night: hours driven between midnight and 6 AM local time (estimated from longitude),
  when fatigue-related crashes peak.
"""
from datetime import timedelta
from typing import List, Optional

from .risk import RiskLevel, apply_load_rules, classify_rain, classify_snow, classify_wind
from .route_line import RouteLine

BREAK_AFTER_DRIVE_HOURS = 8
BREAK_MINUTES = 30
MAX_DRIVE_HOURS = 11
OFF_DUTY_HOURS = 10
LATE_NIGHT_HOURS = (0, 6)  # local time
NIGHT_STEP_MINUTES = 15
HEAVY_LOAD_LBS = 60_000
SIGNIFICANT_TRAFFIC_DELAY_MINUTES = 10

SEVERITY_ORDER = {"critical": 0, "warning": 1, "info": 2}
LEVEL_SEVERITY = {
    RiskLevel.MODERATE: "info",
    RiskLevel.HIGH: "warning",
    RiskLevel.SEVERE: "critical",
    RiskLevel.NO_TRAVEL: "critical",
}

HAZARD_ADVICE = {
    "wind": {
        RiskLevel.MODERATE: "Gusty crosswinds. Keep a firm grip and give extra room on bridges, overpasses and open stretches.",
        RiskLevel.HIGH: "Strong crosswinds can push a high-sided truck out of its lane. Slow down and avoid passing other vehicles.",
        RiskLevel.SEVERE: "Dangerous winds for trucks. Park somewhere safe until they ease, or take another route.",
        RiskLevel.NO_TRAVEL: "Winds are too strong to drive safely with this load. Do not drive through this stretch at this time.",
    },
    "rain": {
        RiskLevel.MODERATE: "Wet roads. Double your following distance and turn your headlights on.",
        RiskLevel.HIGH: "Heavy rain: poor visibility and a risk of aquaplaning. Slow down well below the limit.",
        RiskLevel.SEVERE: "Torrential rain with flooding likely. Avoid this stretch if you can, and never drive into water on the road.",
        RiskLevel.NO_TRAVEL: "Extreme rain and flash-flood risk. Do not drive through this stretch at this time.",
    },
    "snow": {
        RiskLevel.MODERATE: "Snow on the road. Reduce speed, brake gently and have chains ready.",
        RiskLevel.HIGH: "Heavy snow. Chain laws may apply; expect slow traffic and possible closures.",
        RiskLevel.SEVERE: "Very heavy snow. Roads may close; plan to wait it out somewhere safe.",
        RiskLevel.NO_TRAVEL: "Extreme snowfall. Do not drive through this stretch at this time.",
    },
}
HAZARD_TITLE = {"wind": "Strong winds", "rain": "Heavy rain", "snow": "Snow"}


def _hazard_levels(checkpoint, load_lbs):
    """Level of each hazard (wind, rain, snow) at one checkpoint, using the same rules as the risk score."""
    weather = checkpoint.get("weather")
    if not weather:
        return {}
    wind = weather.get("wind_mph") or 0.0
    wind_level, _ = apply_load_rules(wind, classify_wind(wind), load_lbs)
    return {
        "wind": wind_level,
        "rain": classify_rain(weather.get("rain_in_hr") or 0.0),
        "snow": classify_snow(weather.get("snow_in_hr") or 0.0),
    }


def _level(checkpoint) -> Optional[RiskLevel]:
    label = checkpoint.get("level")
    return RiskLevel[label.upper()] if label else None


def weather_warnings(checkpoints, load_lbs) -> List[dict]:
    """Group consecutive checkpoints at Moderate or worse into stretches."""
    runs, current = [], []
    for checkpoint in checkpoints:
        level = _level(checkpoint)
        if level is not None and level >= RiskLevel.MODERATE:
            current.append(checkpoint)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)

    warnings = []
    for i, run in enumerate(runs):
        level = max(_level(c) for c in run)
        hazard_max = {}
        for checkpoint in run:
            for hazard, hazard_level in _hazard_levels(checkpoint, load_lbs).items():
                hazard_max[hazard] = max(hazard_max.get(hazard, RiskLevel.LOW), hazard_level)
        hazards = sorted(
            (h for h, lvl in hazard_max.items() if lvl >= RiskLevel.MODERATE),
            key=lambda h: hazard_max[h],
            reverse=True,
        )
        main = hazards[0] if hazards else "wind"
        first, last = run[0], run[-1]
        start_mile = max(first["mile"] - first["segment_miles"] / 2, 0.0)
        end_mile = last["mile"] + last["segment_miles"] / 2
        weathers = [c["weather"] for c in run if c.get("weather")]
        warnings.append(
            {
                "id": f"weather-{i}",
                "kind": "weather",
                "hazard": main,
                "hazards": hazards,
                "level": level.label,
                "severity": LEVEL_SEVERITY[level],
                "title": f"{HAZARD_TITLE[main]} · {level.display}",
                "advice": HAZARD_ADVICE[main][hazard_max.get(main, level)] if main in hazard_max else "",
                "start_mile": round(start_mile, 1),
                "end_mile": round(end_mile, 1),
                "length_miles": round(end_mile - start_mile, 1),
                "eta": first["eta"],
                "end_eta": last["eta"],
                "lat": first["lat"],
                "lng": first["lng"],
                "max_wind_mph": max((w["wind_mph"] or 0) for w in weathers) if weathers else None,
                "max_gust_mph": max((w["gust_mph"] or 0) for w in weathers) if weathers else None,
                "max_rain_in_hr": max((w["rain_in_hr"] or 0) for w in weathers) if weathers else None,
                "max_snow_in_hr": max((w["snow_in_hr"] or 0) for w in weathers) if weathers else None,
            }
        )
    return warnings


def rest_breaks(line: RouteLine) -> List[dict]:
    """Where hours-of-service rules require a stop, by driving time (as in the shown ETAs)."""
    drive_hours = line.duration_seconds / 3600
    breaks = []
    shift_start = 0.0
    while True:
        short_break_at = shift_start + BREAK_AFTER_DRIVE_HOURS
        rest_at = shift_start + MAX_DRIVE_HOURS
        if short_break_at < drive_hours:
            breaks.append(("break", short_break_at))
        if rest_at < drive_hours:
            breaks.append(("rest", rest_at))
            shift_start = rest_at
        else:
            break

    result = []
    for i, (kind, at_hours) in enumerate(breaks):
        mile = line.mile_at_drive_seconds(at_hours * 3600)
        point = line.point_at(mile)
        is_rest = kind == "rest"
        result.append(
            {
                "id": f"break-{i}",
                "kind": kind,
                "severity": "warning",
                "title": f"{OFF_DUTY_HOURS}-hour rest required" if is_rest else f"{BREAK_MINUTES}-minute break required",
                "advice": (
                    f"You reach the {MAX_DRIVE_HOURS}-hour driving limit here. Plan a {OFF_DUTY_HOURS}-hour off-duty rest at a truck stop or rest area."
                    if is_rest
                    else f"After {BREAK_AFTER_DRIVE_HOURS} hours of driving, take a {BREAK_MINUTES}-minute break before driving on."
                ),
                "after_drive_hours": round(at_hours, 1),
                "duration_minutes": OFF_DUTY_HOURS * 60 if is_rest else BREAK_MINUTES,
                "mile": round(mile, 1),
                "eta": line.eta_at(mile).isoformat(),
                "lat": round(point[0], 5),
                "lng": round(point[1], 5),
            }
        )
    return result


def late_night_driving(line: RouteLine):
    """Hours driven between midnight and 6 AM local solar time, and where that starts."""
    steps = int(line.duration_seconds // (NIGHT_STEP_MINUTES * 60))
    night_steps, first = 0, None
    for step in range(steps + 1):
        seconds = step * NIGHT_STEP_MINUTES * 60
        mile = line.mile_at_drive_seconds(seconds)
        _, lng = line.point_at(mile)
        utc = line.departure + timedelta(seconds=seconds)
        local_hour = (utc.hour + utc.minute / 60 + lng / 15) % 24
        if LATE_NIGHT_HOURS[0] <= local_hour < LATE_NIGHT_HOURS[1]:
            night_steps += 1
            if first is None:
                first = {"mile": round(mile, 1), "eta": utc.isoformat()}
    return {"hours": round(night_steps * NIGHT_STEP_MINUTES / 60, 1), "starts": first}


def _item(id_, severity, title, detail):
    return {"id": id_, "severity": severity, "title": title, "detail": detail}


def checklist(summary, warnings, breaks, night, traffic, load_lbs):
    items = []
    no_travel = [w for w in warnings if w["level"] == "no_travel"]
    severe = [w for w in warnings if w["level"] == "severe"]
    if no_travel:
        w = no_travel[0]
        items.append(_item(
            "no-travel", "critical", "No Travel conditions on this route",
            f"{HAZARD_TITLE[w['hazard']]} from mile {w['start_mile']:.0f}. "
            "Do not drive this route at this departure time: choose another route or leave later.",
        ))
    elif severe:
        miles = sum(w["length_miles"] for w in severe)
        items.append(_item(
            "severe", "critical", f"Severe weather for {miles:.0f} mi",
            f"Starting at mile {severe[0]['start_mile']:.0f}. Consider another route or departure time, "
            "and know where you can stop safely before that point.",
        ))

    hazards = {h for w in warnings for h in w["hazards"]}
    if "snow" in hazards:
        items.append(_item("chains", "warning", "Carry tire chains",
                           "Snow is forecast on this route. Check chain laws for each state and practise fitting chains before you leave."))
    if "wind" in hazards:
        items.append(_item("wind", "warning", "Secure the load for high winds",
                           "Check straps, tarps and doors. Strong crosswinds are forecast; take extra care on bridges and open plains."))
    if "rain" in hazards:
        items.append(_item("rain", "info", "Check wipers, tires and lights",
                           "Rain is forecast. Good tread and working wipers cut aquaplaning risk."))

    closures = [e for e in traffic["events"] if e["kind"] == "closure"]
    if closures:
        items.append(_item("closure", "critical", "Road closure on this route",
                           f"Closed at mile {closures[0]['start_mile']:.0f}. Confirm a legal truck diversion before you leave."))
    if traffic["delay_minutes"] >= SIGNIFICANT_TRAFFIC_DELAY_MINUTES:
        items.append(_item("traffic", "warning", f"Traffic adds about {traffic['delay_minutes']} min",
                           "Delays are included in the ETAs. They can change before you get there."))

    rests = [b for b in breaks if b["kind"] == "rest"]
    short = [b for b in breaks if b["kind"] == "break"]
    if rests:
        extra = len(rests) * OFF_DUTY_HOURS * 60 + len(short) * BREAK_MINUTES
        items.append(_item(
            "hos-rest", "warning", f"Trip exceeds the {MAX_DRIVE_HOURS}-hour driving limit",
            f"Plan {len(rests)} off-duty rest{'s' if len(rests) > 1 else ''} (first near mile {rests[0]['mile']:.0f}). "
            f"With required breaks the trip takes about {extra / 60:.1f} h longer than the drive time shown.",
        ))
    elif short:
        items.append(_item(
            "hos-break", "info", f"Plan a {BREAK_MINUTES}-minute break",
            f"Required after {BREAK_AFTER_DRIVE_HOURS} hours of driving, near mile {short[0]['mile']:.0f}.",
        ))

    if night["hours"] >= 1:
        items.append(_item(
            "night", "warning", f"{night['hours']:.1f} h of late-night driving",
            "Part of this trip is between midnight and 6 AM local time, when fatigue crashes peak. "
            "Rest before you leave and stop if you feel drowsy.",
        ))
    if load_lbs >= HEAVY_LOAD_LBS:
        items.append(_item(
            "heavy", "info", "Heavy load",
            f"At {load_lbs:,} lb, stopping distances are longer. Use lower gears on long downgrades and check brakes first.",
        ))
    if summary.get("unknown_miles", 0) > 0:
        items.append(_item(
            "forecast", "info", "Part of the trip is beyond the 48 h forecast",
            f"{summary['unknown_miles']:.0f} mi have no forecast yet. Check the weather again before that part of the trip.",
        ))
    items.append(_item(
        "inspection", "info", "Pre-trip inspection",
        "Brakes, tires and pressures, lights, coupling, mirrors and load securement. Carry water, warm clothes and a charged phone.",
    ))
    items.sort(key=lambda item: SEVERITY_ORDER[item["severity"]])
    return items


def build_briefing(checkpoints, summary, line: RouteLine, traffic, load_lbs):
    warnings = weather_warnings(checkpoints, load_lbs)
    breaks = rest_breaks(line)
    night = late_night_driving(line)
    return {
        "checklist": checklist(summary, warnings, breaks, night, traffic, load_lbs),
        "weather_warnings": warnings,
        "rest_breaks": breaks,
        "late_night": night,
    }
