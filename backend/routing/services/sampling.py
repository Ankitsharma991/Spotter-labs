"""Place weather checkpoints every N miles along a route and estimate when the truck gets there."""
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import List, Sequence, Tuple

from .geo import cumulative_miles, interpolate

# If the last regular checkpoint is closer than this to the destination,
# we merge it with the destination instead of keeping two almost identical points.
MIN_GAP_TO_DESTINATION_MILES = 1.0


@dataclass
class Checkpoint:
    lat: float
    lng: float
    mile: float  # distance from origin along the route
    segment_miles: float  # miles of road this checkpoint "represents"
    eta: datetime


def checkpoint_distances(total_miles, interval_miles):
    """Mile markers: 0, N, 2N, ... and always the destination."""
    if total_miles <= 0:
        return [0.0]
    marks = []
    mile = 0.0
    while mile < total_miles:
        marks.append(mile)
        mile += interval_miles
    if len(marks) > 1 and total_miles - marks[-1] < MIN_GAP_TO_DESTINATION_MILES:
        marks.pop()
    marks.append(total_miles)
    return marks


def segment_lengths(marks):
    """Each checkpoint covers half the gap to its previous and next neighbour,
    so the segments add up exactly to the route length."""
    lengths = []
    for i, mark in enumerate(marks):
        start = (marks[i - 1] + mark) / 2 if i > 0 else mark
        end = (mark + marks[i + 1]) / 2 if i < len(marks) - 1 else mark
        lengths.append(end - start)
    return lengths


def points_at_distances(points, cumulative, marks):
    """Find the (lat, lng) at each mile marker by walking the polyline once."""
    result = []
    j = 0
    last = len(points) - 1
    for mark in marks:
        while j < last - 1 and cumulative[j + 1] < mark:
            j += 1
        seg_len = cumulative[j + 1] - cumulative[j]
        if seg_len <= 0:  # duplicate vertices
            result.append(points[j])
            continue
        fraction = min(max((mark - cumulative[j]) / seg_len, 0.0), 1.0)
        result.append(interpolate(points[j], points[j + 1], fraction))
    return result


def sample_checkpoints(
    points: Sequence[Tuple[float, float]],
    interval_miles: float,
    departure: datetime,
    duration_seconds: float,
) -> List[Checkpoint]:
    """Checkpoints every `interval_miles`, with ETA assuming an even pace along the route
    (time at a checkpoint = total travel time x share of distance covered)."""
    if len(points) < 2:
        raise ValueError("A route needs at least two points")

    cumulative = cumulative_miles(points)
    total = cumulative[-1]
    marks = checkpoint_distances(total, interval_miles)
    coords = points_at_distances(points, cumulative, marks)
    lengths = segment_lengths(marks)

    checkpoints = []
    for mark, (lat, lng), seg in zip(marks, coords, lengths):
        share = mark / total if total > 0 else 0
        checkpoints.append(
            Checkpoint(
                lat=lat,
                lng=lng,
                mile=mark,
                segment_miles=seg,
                eta=departure + timedelta(seconds=duration_seconds * share),
            )
        )
    return checkpoints
