from datetime import datetime, timedelta, timezone

from django.test import SimpleTestCase

from routing.services.geo import haversine_miles
from routing.services.sampling import checkpoint_distances, sample_checkpoints, segment_lengths

DEPARTURE = datetime(2026, 12, 7, 8, 0, tzinfo=timezone.utc)


def straight_route(total_miles, steps=200):
    """A north-bound line starting at (35, -100) roughly `total_miles` long."""
    degrees = total_miles / 69.0
    return [(35 + degrees * i / steps, -100.0) for i in range(steps + 1)]


class CheckpointDistanceTests(SimpleTestCase):
    def test_marks_every_interval_plus_destination(self):
        self.assertEqual(checkpoint_distances(60, 25), [0, 25, 50, 60])

    def test_last_mark_merged_when_too_close_to_destination(self):
        self.assertEqual(checkpoint_distances(50.5, 25), [0, 25, 50.5])

    def test_segments_add_up_to_total(self):
        marks = checkpoint_distances(137, 10)
        self.assertAlmostEqual(sum(segment_lengths(marks)), 137)


class SampleCheckpointsTests(SimpleTestCase):
    def test_spacing_and_positions(self):
        route = straight_route(100)
        checkpoints = sample_checkpoints(route, 25, DEPARTURE, duration_seconds=7200)
        self.assertEqual(len(checkpoints), 5)  # 0, 25, 50, 75, ~100
        for prev, curr in zip(checkpoints, checkpoints[1:-1]):
            gap = haversine_miles((prev.lat, prev.lng), (curr.lat, curr.lng))
            self.assertAlmostEqual(gap, 25, delta=0.1)
        self.assertEqual((checkpoints[-1].lat, checkpoints[-1].lng), route[-1])

    def test_eta_is_proportional_to_distance(self):
        route = straight_route(100)
        checkpoints = sample_checkpoints(route, 50, DEPARTURE, duration_seconds=4 * 3600)
        self.assertEqual(checkpoints[0].eta, DEPARTURE)
        self.assertAlmostEqual(
            (checkpoints[1].eta - DEPARTURE).total_seconds(), 2 * 3600, delta=60
        )
        self.assertEqual(checkpoints[-1].eta, DEPARTURE + timedelta(hours=4))

    def test_short_route_has_origin_and_destination(self):
        checkpoints = sample_checkpoints(straight_route(5), 10, DEPARTURE, 600)
        self.assertEqual(len(checkpoints), 2)

    def test_rejects_single_point(self):
        with self.assertRaises(ValueError):
            sample_checkpoints([(35, -100)], 10, DEPARTURE, 600)
