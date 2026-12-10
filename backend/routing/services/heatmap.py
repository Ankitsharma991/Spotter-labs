"""Weather heatmap along the trip corridor for the 0-48h forecast slider.

1. Lay a regular grid over the routes' bounding box.
2. Keep only grid cells within CORRIDOR_MILES of any route.
3. Fetch hourly weather for every cell (batched + cached) and score each hour.

The response contains all 49 hours at once, so moving the slider on the
frontend never needs another request.
"""
import math
from datetime import datetime, timedelta
from typing import List, Sequence, Tuple

from .geo import cumulative_miles, haversine_miles, thin_polyline
from .risk import assess_weather
from .weather_client import get_forecasts

FORECAST_HOURS = 48
CORRIDOR_MILES = 30
MAX_CELLS = 400
MIN_STEP_MILES = 5
MAX_STEP_MILES = 40
MILES_PER_DEGREE_LAT = 69.0


def _cells_near_routes(routes, step_miles, corridor_miles):
    all_points = [p for route in routes for p in route]
    min_lat = min(p[0] for p in all_points)
    min_lng = min(p[1] for p in all_points)
    max_lat = max(p[0] for p in all_points)
    mid_lat = (min_lat + max_lat) / 2

    lat_step = step_miles / MILES_PER_DEGREE_LAT
    lng_step = step_miles / (MILES_PER_DEGREE_LAT * max(math.cos(math.radians(mid_lat)), 0.1))
    # Grid origin sits one corridor-width outside the bounding box.
    origin_lat = min_lat - corridor_miles / MILES_PER_DEGREE_LAT
    origin_lng = min_lng - corridor_miles / (MILES_PER_DEGREE_LAT * max(math.cos(math.radians(mid_lat)), 0.1))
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

    return sorted(
        (round(origin_lat + i * lat_step, 4), round(origin_lng + j * lng_step, 4)) for i, j in cells
    )


def corridor_grid(routes: Sequence[Sequence[Tuple[float, float]]], corridor_miles=CORRIDOR_MILES, max_cells=MAX_CELLS):
    """Grid cell centres covering the corridor, with spacing adapted to the trip length
    so long trips don't explode into thousands of weather lookups."""
    longest = max(cumulative_miles(route)[-1] for route in routes)
    # Rough corridor area (routes overlap a lot, 1.5x allows for diverging alternatives).
    estimated_area = max(longest, 1) * 2 * corridor_miles * 1.5
    step = min(max(math.sqrt(estimated_area / max_cells), MIN_STEP_MILES), MAX_STEP_MILES)

    cells = _cells_near_routes(routes, step, corridor_miles)
    # The estimate can be off when routes diverge a lot; widen the spacing until it fits.
    while len(cells) > max_cells and step < MAX_STEP_MILES:
        step = min(step * 1.25, MAX_STEP_MILES)
        cells = _cells_near_routes(routes, step, corridor_miles)
    return cells, step


def build_heatmap(routes, departure: datetime, load_lbs, hours=FORECAST_HOURS):
    cells, step_miles = corridor_grid(routes)
    forecasts = get_forecasts(cells)

    start = departure.replace(minute=0, second=0, microsecond=0)
    times = [start + timedelta(hours=h) for h in range(hours + 1)]

    scores: List[List[float]] = []
    for when in times:
        hour_scores = []
        for series in forecasts:
            sample = series.sample_at(when)
            if sample is None:
                hour_scores.append(None)
                continue
            hour_scores.append(
                assess_weather(sample.wind_mph, sample.rain_in_hr, sample.snow_in_hr, load_lbs).score
            )
        scores.append(hour_scores)

    return {
        "start_time": start.isoformat(),
        "times": [t.isoformat() for t in times],
        "step_miles": round(step_miles, 1),
        "corridor_miles": CORRIDOR_MILES,
        "points": [[lat, lng] for lat, lng in cells],
        # scores[hour][point] -> 0..1 risk intensity (None = no forecast for that hour)
        "scores": scores,
    }
