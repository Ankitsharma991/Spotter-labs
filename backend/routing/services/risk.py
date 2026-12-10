"""Weather risk classification, following the assessment's risk & load rules.

Band boundaries: the lower bound of each band is inclusive, e.g. wind of exactly
35 mph is "High" and rain of exactly 0.25 in/hr is "High". The rain/snow
"No Travel" bands are defined as strictly greater than (> 1.00 in/hr, > 3.0 in/hr),
so exactly 1.00 in/hr rain is still "Severe".
"""
from dataclasses import dataclass, field
from enum import IntEnum
from typing import List


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self):
        return self.name.lower()

    @property
    def display(self):
        return self.name.replace("_", " ").title()


# Load rule thresholds (lb)
NO_TRAVEL_LOAD_LBS = 30_000  # 45-54 mph wind + load above this -> No Travel
SEVERE_LOAD_LBS = 40_000  # 35-44 mph wind + load above this -> Severe


def classify_wind(mph):
    if mph >= 55:
        return RiskLevel.NO_TRAVEL
    if mph >= 45:
        return RiskLevel.SEVERE
    if mph >= 35:
        return RiskLevel.HIGH
    if mph >= 25:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_rain(inches_per_hour):
    if inches_per_hour > 1.00:
        return RiskLevel.NO_TRAVEL
    if inches_per_hour >= 0.50:
        return RiskLevel.SEVERE
    if inches_per_hour >= 0.25:
        return RiskLevel.HIGH
    if inches_per_hour >= 0.10:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_snow(inches_per_hour):
    if inches_per_hour > 3.0:
        return RiskLevel.NO_TRAVEL
    if inches_per_hour >= 2.0:
        return RiskLevel.SEVERE
    if inches_per_hour >= 1.0:
        return RiskLevel.HIGH
    if inches_per_hour >= 0.5:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def apply_load_rules(wind_mph, wind_level, load_lbs):
    """Heavier loads are more exposed to high wind. Returns (level, reason or None)."""
    if wind_mph >= 55:
        return RiskLevel.NO_TRAVEL, None  # already No Travel for any load
    if 45 <= wind_mph < 55 and load_lbs > NO_TRAVEL_LOAD_LBS:
        return RiskLevel.NO_TRAVEL, f"load over {NO_TRAVEL_LOAD_LBS:,} lb in 45-54 mph wind"
    if 35 <= wind_mph < 45 and load_lbs > SEVERE_LOAD_LBS:
        return max(wind_level, RiskLevel.SEVERE), f"load over {SEVERE_LOAD_LBS:,} lb in 35-44 mph wind"
    return wind_level, None


# Band edges used for the continuous 0-1 score (heatmap intensity).
_WIND_EDGES = (0, 25, 35, 45, 55)
_RAIN_EDGES = (0, 0.10, 0.25, 0.50, 1.00)
_SNOW_EDGES = (0, 0.5, 1.0, 2.0, 3.0)


def _continuous_level(value, edges):
    """Map a value onto a smooth 0..4 scale using the band edges (0 = calm, 4 = No Travel)."""
    if value >= edges[-1]:
        return 4.0
    for i in range(1, len(edges)):
        if value < edges[i]:
            low, high = edges[i - 1], edges[i]
            return (i - 1) + (value - low) / (high - low)
    return 4.0


@dataclass
class RiskAssessment:
    level: RiskLevel
    score: float  # 0..1, smooth version of the level (used for the heatmap)
    reasons: List[str] = field(default_factory=list)


def assess_weather(wind_mph, rain_in_hr, snow_in_hr, load_lbs):
    """Classify one weather sample. Missing values (None) are treated as 0."""
    wind = wind_mph or 0.0
    rain = rain_in_hr or 0.0
    snow = snow_in_hr or 0.0

    wind_level, load_reason = apply_load_rules(wind, classify_wind(wind), load_lbs)
    rain_level = classify_rain(rain)
    snow_level = classify_snow(snow)
    level = max(wind_level, rain_level, snow_level)

    reasons = []
    if wind_level > RiskLevel.LOW:
        text = f"Wind {wind:.0f} mph"
        if load_reason:
            text += f" ({load_reason})"
        reasons.append(f"{text} -> {wind_level.display}")
    if rain_level > RiskLevel.LOW:
        reasons.append(f"Rain {rain:.2f} in/hr -> {rain_level.display}")
    if snow_level > RiskLevel.LOW:
        reasons.append(f"Snow {snow:.2f} in/hr -> {snow_level.display}")

    continuous = max(
        _continuous_level(wind, _WIND_EDGES),
        _continuous_level(rain, _RAIN_EDGES),
        _continuous_level(snow, _SNOW_EDGES),
        float(level),  # load rules can raise the level above the raw wind band
    )
    return RiskAssessment(level=level, score=round(min(continuous / 4.0, 1.0), 3), reasons=reasons)
