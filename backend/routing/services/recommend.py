"""Summarise each route's weather exposure and pick the recommended one.

Ranking (from the assessment), applied in order:
  0. Avoid No Travel miles (any route with No Travel conditions goes last)
  1. Fewest Severe miles
  2. Fewest High miles
  3. Lowest average risk (mile-weighted)
  4. Shortest travel time
"""
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

from .risk import RiskLevel

MILES_PRECISION = 1  # compare miles to 0.1 mi so float noise doesn't decide the ranking
AVG_RISK_PRECISION = 2


@dataclass
class RouteSummary:
    distance_miles: float
    duration_seconds: int
    miles_by_level: Dict[str, float] = field(default_factory=dict)
    unknown_miles: float = 0.0  # checkpoints beyond the forecast window
    avg_risk: float = 0.0  # 0 (Low) .. 4 (No Travel)
    max_level: Optional[RiskLevel] = None

    def miles(self, level: RiskLevel):
        return self.miles_by_level.get(level.label, 0.0)

    def to_dict(self):
        return {
            "distance_miles": round(self.distance_miles, 1),
            "duration_minutes": round(self.duration_seconds / 60),
            "miles_by_level": {k: round(v, 1) for k, v in self.miles_by_level.items()},
            "no_travel_miles": round(self.miles(RiskLevel.NO_TRAVEL), 1),
            "severe_miles": round(self.miles(RiskLevel.SEVERE), 1),
            "high_miles": round(self.miles(RiskLevel.HIGH), 1),
            "unknown_miles": round(self.unknown_miles, 1),
            "avg_risk": round(self.avg_risk, AVG_RISK_PRECISION),
            "max_level": self.max_level.label if self.max_level is not None else None,
        }


def summarize_route(segments: Sequence[Tuple[float, Optional[RiskLevel]]], distance_miles, duration_seconds):
    """`segments` is a list of (miles, level) per checkpoint; level is None when weather is unknown."""
    miles_by_level = {level.label: 0.0 for level in RiskLevel}
    unknown = 0.0
    weighted_sum = 0.0
    known_miles = 0.0
    max_level = None

    for miles, level in segments:
        if level is None:
            unknown += miles
            continue
        miles_by_level[level.label] += miles
        weighted_sum += miles * int(level)
        known_miles += miles
        max_level = level if max_level is None else max(max_level, level)

    return RouteSummary(
        distance_miles=distance_miles,
        duration_seconds=duration_seconds,
        miles_by_level=miles_by_level,
        unknown_miles=unknown,
        avg_risk=weighted_sum / known_miles if known_miles else 0.0,
        max_level=max_level,
    )


def ranking_key(summary: RouteSummary):
    return (
        round(summary.miles(RiskLevel.NO_TRAVEL), MILES_PRECISION),
        round(summary.miles(RiskLevel.SEVERE), MILES_PRECISION),
        round(summary.miles(RiskLevel.HIGH), MILES_PRECISION),
        round(summary.avg_risk, AVG_RISK_PRECISION),
        summary.duration_seconds,
    )


def _format_duration(seconds):
    minutes = round(seconds / 60)
    return f"{minutes // 60}h {minutes % 60:02d}m"


def explain_choice(best: RouteSummary, runner_up: Optional[RouteSummary]):
    """One sentence on why `best` beat the next-best route."""
    if runner_up is None:
        reason = "Only one route was available."
    else:
        b, r = ranking_key(best), ranking_key(runner_up)
        if b[0] != r[0]:
            reason = f"Avoids No Travel conditions ({b[0]:g} mi vs {r[0]:g} mi on the next best route)."
        elif b[1] != r[1]:
            reason = f"Fewest Severe-risk miles ({b[1]:g} mi vs {r[1]:g} mi)."
        elif b[2] != r[2]:
            reason = f"Same Severe exposure, fewest High-risk miles ({b[2]:g} mi vs {r[2]:g} mi)."
        elif b[3] != r[3]:
            reason = f"Same Severe/High exposure, lowest average risk ({b[3]:.2f} vs {r[3]:.2f})."
        elif b[4] != r[4]:
            reason = (
                f"Weather risk is equal, so the fastest route wins "
                f"({_format_duration(b[4])} vs {_format_duration(r[4])})."
            )
        else:
            reason = "Routes are equivalent on weather risk and travel time."

    if best.miles(RiskLevel.NO_TRAVEL) > 0:
        reason += " Warning: every route crosses No Travel conditions, consider delaying departure."
    return reason


def rank_routes(summaries: List[RouteSummary]):
    """Return (indices ordered best-first, explanation for the top choice)."""
    if not summaries:
        return [], ""
    order = sorted(range(len(summaries)), key=lambda i: ranking_key(summaries[i]))
    best = summaries[order[0]]
    runner_up = summaries[order[1]] if len(order) > 1 else None
    return order, explain_choice(best, runner_up)
