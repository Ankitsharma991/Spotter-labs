"""Small geometry helpers. Points are (lat, lng) tuples in degrees."""
import math

EARTH_RADIUS_MILES = 3958.8
METERS_PER_MILE = 1609.344


def haversine_miles(a, b):
    lat1, lng1 = math.radians(a[0]), math.radians(a[1])
    lat2, lng2 = math.radians(b[0]), math.radians(b[1])
    dlat = lat2 - lat1
    dlng = lng2 - lng1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(h))


def cumulative_miles(points):
    """Distance from the start of the polyline to each vertex."""
    totals = [0.0]
    for prev, curr in zip(points, points[1:]):
        totals.append(totals[-1] + haversine_miles(prev, curr))
    return totals


def interpolate(a, b, fraction):
    """Linear interpolation between two points (fine for short polyline segments)."""
    return (a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction)


def thin_polyline(points, min_spacing_miles):
    """Drop vertices closer than `min_spacing_miles` to the last kept one. Keeps both ends."""
    if len(points) <= 2:
        return list(points)
    kept = [points[0]]
    for point in points[1:-1]:
        if haversine_miles(kept[-1], point) >= min_spacing_miles:
            kept.append(point)
    kept.append(points[-1])
    return kept


def offset_point(origin, destination, fraction_along, offset_fraction):
    """A point `fraction_along` the straight line origin->destination, pushed sideways
    (perpendicular) by `offset_fraction` of the line's length. Used to request detour routes."""
    mid = interpolate(origin, destination, fraction_along)
    cos_lat = math.cos(math.radians(mid[0]))
    # Work in a locally "flat" frame where 1 unit of x == 1 unit of y in distance.
    dx = (destination[1] - origin[1]) * cos_lat
    dy = destination[0] - origin[0]
    # Perpendicular vector (-dy, dx), scaled.
    lat = mid[0] + dx * offset_fraction
    lng = mid[1] + (-dy * offset_fraction) / max(cos_lat, 0.01)
    return (lat, lng)


def round_point(point, digits=5):
    return [round(point[0], digits), round(point[1], digits)]
