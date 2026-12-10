"""Measuring along a route: mile <-> position <-> time.

ETAs follow the same even-pace assumption as the checkpoints (time = travel time x share of
distance), so a traffic event or a fuel stop at mile 300 gets the same ETA as a checkpoint there.
"""
import math
from datetime import datetime, timedelta
from typing import Sequence, Tuple

from .geo import cumulative_miles, haversine_miles
from .sampling import points_at_distances


class RouteLine:
    def __init__(self, points: Sequence[Tuple[float, float]], departure: datetime, duration_seconds: float):
        if len(points) < 2:
            raise ValueError("A route needs at least two points")
        self.points = list(points)
        self.cumulative = cumulative_miles(self.points)
        self.total_miles = self.cumulative[-1]
        self.departure = departure
        self.duration_seconds = duration_seconds

    def mile_at_index(self, index):
        return self.cumulative[index]

    def point_at(self, mile):
        return points_at_distances(self.points, self.cumulative, [min(max(mile, 0.0), self.total_miles)])[0]

    def eta_at(self, mile) -> datetime:
        share = mile / self.total_miles if self.total_miles > 0 else 0.0
        share = min(max(share, 0.0), 1.0)
        return self.departure + timedelta(seconds=self.duration_seconds * share)

    def mile_at_drive_seconds(self, seconds):
        if self.duration_seconds <= 0:
            return 0.0
        return self.total_miles * min(max(seconds / self.duration_seconds, 0.0), 1.0)

    def nearest_mile(self, point):
        """Mile of the route vertex closest to `point`, and how far off the route it is (miles).

        A cheap flat-earth search picks the candidate vertex, then the real distance is measured;
        route geometries are dense enough that the nearest vertex is within a fraction of a mile."""
        lat, lng = point
        cos_lat = math.cos(math.radians(lat))
        best_index, best = 0, float("inf")
        for i, (p_lat, p_lng) in enumerate(self.points):
            d = (p_lat - lat) ** 2 + ((p_lng - lng) * cos_lat) ** 2
            if d < best:
                best_index, best = i, d
        return self.cumulative[best_index], haversine_miles(self.points[best_index], point)

    def slice(self, start_mile, end_mile, max_points=200):
        """Coordinates of the route between two miles (both ends included), thinned to max_points."""
        start_mile, end_mile = sorted((start_mile, end_mile))
        inner = [p for p, m in zip(self.points, self.cumulative) if start_mile < m < end_mile]
        if len(inner) > max_points:
            step = math.ceil(len(inner) / max_points)
            inner = inner[::step]
        return [self.point_at(start_mile), *inner, self.point_at(end_mile)]
