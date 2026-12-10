"""Weather heatmap along the trip corridor for the 0-48h forecast slider.

1. Lay a regular lat/lng grid over the routes' bounding box.
2. Keep only grid cells within CORRIDOR_MILES of any route.
3. Fetch hourly weather for every cell (batched + cached) and score each hour.

The response contains all 49 hours at once, plus the grid layout (origin, step,
cell indices), so the frontend can draw a smooth raster and moving the slider
never needs another request.
"""
import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import List, Sequence, Tuple

from .geo import cumulative_miles, haversine_miles, thin_polyline
from .risk import assess_weather
from .weather_client import get_forecasts

FORECAST_HOURS = 48
CORRIDOR_MILES = 30
# Open-Meteo counts every location as one API call (600/min on the free tier),
# so the grid is capped to keep one heatmap well inside that budget.
MAX_CELLS = 300
MIN_STEP_MILES = 5
MAX_STEP_MILES = 40
MILES_PER_DEGREE_LAT = 69.0


@dataclass
class CorridorGrid:
    origin_lat: float  # centre of cell (0, 0)
    origin_lng: float
    lat_step: float
    lng_step: float
    step_miles: float
    cells: List[Tuple[int, int]]  # (row i, column j): row grows north, column grows east

    def center(self, i, j):
        return (self.origin_lat + i * self.lat_step, self.origin_lng + j * self.lng_step)

    @property
    def points(self):
        return [self.center(i, j) for i, j in self.cells]


def _lng_step(step_miles, mid_lat):
    return step_miles / (MILES_PER_DEGREE_LAT * max(math.cos(math.radians(mid_lat)), 0.1))


def _grid_near_routes(routes, step_miles, corridor_miles) -> CorridorGrid:
    all_points = [p for route in routes for p in route]
    min_lat = min(p[0] for p in all_points)
    max_lat = max(p[0] for p in all_points)
    min_lng = min(p[1] for p in all_points)
    mid_lat = (min_lat + max_lat) / 2

    lat_step = step_miles / MILES_PER_DEGREE_LAT
    lng_step = _lng_step(step_miles, mid_lat)
    # Grid origin sits one corridor-width outside the bounding box.
    origin_lat = min_lat - corridor_miles / MILES_PER_DEGREE_LAT
    origin_lng = min_lng - _lng_step(corridor_miles, mid_lat)
    reach = int(math.ceil(corridor_miles / step_miles)) + 1

    cells = set()
    for route in routes:
        # Sample the route at half the grid spacing so no part of the corridor is missed.
        for lat, lng in thin_polyline(route, step_miles / 2):
            ci = round((lat - origin_lat) / lat_step)
            cj = round((lng - origin_lng) / lng_step)
            for i in range(ci - reach, ci + reach + 1):
                for j in range(cj - reach, cj + reach + 1):
                    if (i, j) in cells:
                        continue
                    center = (origin_lat + i * lat_step, origin_lng + j * lng_step)
                    if haversine_miles((lat, lng), center) <= corridor_miles:
                        cells.add((i, j))

    return CorridorGrid(origin_lat, origin_lng, lat_step, lng_step, step_miles, sorted(cells))


def corridor_grid(
    routes: Sequence[Sequence[Tuple[float, float]]], corridor_miles=CORRIDOR_MILES, max_cells=MAX_CELLS
) -> CorridorGrid:
    """Grid covering the corridor, with spacing adapted to the trip length so long
    trips don't explode into thousands of weather lookups."""
    longest = max(cumulative_miles(route)[-1] for route in routes)
    # Rough corridor area (routes overlap a lot, 1.5x allows for diverging alternatives).
    estimated_area = max(longest, 1) * 2 * corridor_miles * 1.5
    step = min(max(math.sqrt(estimated_area / max_cells), MIN_STEP_MILES), MAX_STEP_MILES)

    grid = _grid_near_routes(routes, step, corridor_miles)
    # The estimate can be off when routes diverge a lot; widen the spacing until it fits.
    while len(grid.cells) > max_cells and step < MAX_STEP_MILES:
        step = min(step * 1.2, MAX_STEP_MILES)
        grid = _grid_near_routes(routes, step, corridor_miles)
    return grid


def _round(value, digits):
    return None if value is None else round(value, digits)


def build_heatmap(routes, departure: datetime, load_lbs, hours=FORECAST_HOURS):
    grid = corridor_grid(routes)
    forecasts = get_forecasts(grid.points)

    start = departure.replace(minute=0, second=0, microsecond=0)
    times = [start + timedelta(hours=h) for h in range(hours + 1)]

    scores, wind, rain, snow = [], [], [], []
    for when in times:
        hour_scores, hour_wind, hour_rain, hour_snow = [], [], [], []
        for series in forecasts:
            sample = series.sample_at(when)
            if sample is None:
                for values in (hour_scores, hour_wind, hour_rain, hour_snow):
                    values.append(None)
                continue
            assessment = assess_weather(sample.wind_mph, sample.rain_in_hr, sample.snow_in_hr, load_lbs)
            hour_scores.append(assessment.score)
            hour_wind.append(_round(sample.wind_mph, 1))
            hour_rain.append(_round(sample.rain_in_hr, 2))
            hour_snow.append(_round(sample.snow_in_hr, 2))
        scores.append(hour_scores)
        wind.append(hour_wind)
        rain.append(hour_rain)
        snow.append(hour_snow)

    return {
        "start_time": start.isoformat(),
        "times": [t.isoformat() for t in times],
        "step_miles": round(grid.step_miles, 1),
        "corridor_miles": CORRIDOR_MILES,
        # Regular grid layout: cell (i, j) is centred at origin + (i * lat_step, j * lng_step).
        "grid": {
            "origin": [round(grid.origin_lat, 6), round(grid.origin_lng, 6)],
            "lat_step": round(grid.lat_step, 6),
            "lng_step": round(grid.lng_step, 6),
        },
        "cells": [[i, j] for i, j in grid.cells],
        "points": [[round(lat, 4), round(lng, 4)] for lat, lng in grid.points],
        # All per-hour arrays are [hour][cell]; None = no forecast for that hour.
        "scores": scores,  # 0..1 risk intensity (risk table + load rules)
        "wind": wind,  # mph
        "rain": rain,  # in/hr
        "snow": snow,  # in/hr
    }
