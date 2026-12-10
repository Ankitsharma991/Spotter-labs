"""Hourly forecasts from Open-Meteo (free, no API key).

Many locations are fetched in one request (Open-Meteo accepts comma-separated
coordinates) and each location's hourly series is cached, so checkpoints and
heatmap cells that share a location are fetched only once.
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Sequence, Tuple

from django.conf import settings
from django.core.cache import cache

from routing.exceptions import ExternalServiceError

from .http import get_json

logger = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_VARIABLES = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"
FORECAST_DAYS = 7  # covers a departure up to 48h ahead plus a multi-day trip
LOCATIONS_PER_REQUEST = 100
MAX_PARALLEL_REQUESTS = 4
COORD_DIGITS = 2  # ~1 km; forecast models are coarser than this anyway


@dataclass
class WeatherSample:
    time: datetime
    wind_mph: Optional[float]
    gust_mph: Optional[float]
    rain_in_hr: Optional[float]  # rain + showers over the hour
    snow_in_hr: Optional[float]


@dataclass
class HourlySeries:
    """Hourly forecast for one location. `start` is the UTC time of index 0."""

    start: datetime
    wind: List[Optional[float]]
    gusts: List[Optional[float]]
    rain: List[Optional[float]]
    snow: List[Optional[float]]

    def index_for(self, when: datetime) -> Optional[int]:
        """Index of the forecast hour nearest to `when`, or None if outside the forecast."""
        index = round((when - self.start).total_seconds() / 3600)
        if 0 <= index < len(self.wind):
            return index
        return None

    def sample_at(self, when: datetime) -> Optional[WeatherSample]:
        i = self.index_for(when)
        if i is None:
            return None
        return WeatherSample(
            time=self.start + timedelta(hours=i),
            wind_mph=self.wind[i],
            gust_mph=self.gusts[i],
            rain_in_hr=self.rain[i],
            snow_in_hr=self.snow[i],
        )


def _round_point(point) -> Tuple[float, float]:
    return (round(point[0], COORD_DIGITS), round(point[1], COORD_DIGITS))


def _cache_key(point):
    return f"wx:v1:{point[0]:.{COORD_DIGITS}f}:{point[1]:.{COORD_DIGITS}f}"


def _to_inches(values, unit):
    """Open-Meteo honours precipitation_unit=inch, but convert defensively if it doesn't."""
    factor = {"mm": 1 / 25.4, "cm": 1 / 2.54}.get(unit, 1.0)
    return [None if v is None else round(v * factor, 3) for v in values]


def parse_location(payload) -> HourlySeries:
    hourly = payload["hourly"]
    units = payload.get("hourly_units", {})
    start = datetime.fromisoformat(hourly["time"][0]).replace(tzinfo=timezone.utc)

    rain = _to_inches(hourly.get("rain", []), units.get("rain"))
    showers = _to_inches(hourly.get("showers", []), units.get("showers"))
    total_rain = []
    for r, s in zip(rain, showers):
        total_rain.append(None if r is None and s is None else round((r or 0) + (s or 0), 3))

    return HourlySeries(
        start=start,
        wind=hourly.get("wind_speed_10m", []),
        gusts=hourly.get("wind_gusts_10m", []),
        rain=total_rain,
        snow=_to_inches(hourly.get("snowfall", []), units.get("snowfall")),
    )


def _fetch_batch(points: List[Tuple[float, float]]) -> List[HourlySeries]:
    params = {
        "latitude": ",".join(f"{p[0]:.{COORD_DIGITS}f}" for p in points),
        "longitude": ",".join(f"{p[1]:.{COORD_DIGITS}f}" for p in points),
        "hourly": HOURLY_VARIABLES,
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "forecast_days": FORECAST_DAYS,
    }
    data = get_json(OPEN_METEO_URL, params=params, service="Weather service (Open-Meteo)")
    # A single location returns an object, several return a list.
    locations = data if isinstance(data, list) else [data]
    if len(locations) != len(points):
        raise ExternalServiceError("Weather service returned an unexpected number of locations.")
    try:
        return [parse_location(item) for item in locations]
    except (KeyError, IndexError, ValueError):
        raise ExternalServiceError("Weather service returned data in an unexpected format.")


def get_forecasts(points: Sequence[Tuple[float, float]]) -> List[HourlySeries]:
    """Hourly series for each point, in the same order as `points`."""
    rounded = [_round_point(p) for p in points]
    unique = list(dict.fromkeys(rounded))

    found: Dict[Tuple[float, float], HourlySeries] = {}
    cached = cache.get_many([_cache_key(p) for p in unique])
    missing = []
    for point in unique:
        series = cached.get(_cache_key(point))
        if series is None:
            missing.append(point)
        else:
            found[point] = series

    if missing:
        batches = [
            missing[i : i + LOCATIONS_PER_REQUEST] for i in range(0, len(missing), LOCATIONS_PER_REQUEST)
        ]
        logger.info("Fetching weather for %d locations in %d request(s)", len(missing), len(batches))
        with ThreadPoolExecutor(max_workers=MAX_PARALLEL_REQUESTS) as pool:
            results = list(pool.map(_fetch_batch, batches))

        to_cache = {}
        for batch, series_list in zip(batches, results):
            for point, series in zip(batch, series_list):
                found[point] = series
                to_cache[_cache_key(point)] = series
        cache.set_many(to_cache, timeout=settings.WEATHER_CACHE_SECONDS)

    return [found[p] for p in rounded]
