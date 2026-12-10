from django.test import SimpleTestCase

from routing.services.recommend import rank_routes, summarize_route
from routing.services.risk import RiskLevel as L


def summary(segments, duration=3600, distance=100):
    return summarize_route(segments, distance, duration)


class SummarizeRouteTests(SimpleTestCase):
    def test_miles_and_weighted_average(self):
        s = summary([(50, L.LOW), (25, L.HIGH), (25, L.SEVERE)])
        self.assertEqual(s.miles(L.HIGH), 25)
        self.assertEqual(s.miles(L.SEVERE), 25)
        self.assertAlmostEqual(s.avg_risk, (25 * 2 + 25 * 3) / 100)
        self.assertEqual(s.max_level, L.SEVERE)

    def test_unknown_weather_excluded_from_average(self):
        s = summary([(50, L.MODERATE), (50, None)])
        self.assertEqual(s.unknown_miles, 50)
        self.assertEqual(s.avg_risk, 1.0)


class RankRoutesTests(SimpleTestCase):
    def test_fewest_severe_miles_wins_even_if_slower(self):
        fast_but_severe = summary([(90, L.LOW), (10, L.SEVERE)], duration=3600)
        slow_but_safe = summary([(70, L.LOW), (30, L.HIGH)], duration=7200)
        order, reason = rank_routes([fast_but_severe, slow_but_safe])
        self.assertEqual(order[0], 1)
        self.assertIn("Severe", reason)

    def test_high_miles_break_severe_tie(self):
        a = summary([(80, L.LOW), (20, L.HIGH)])
        b = summary([(90, L.LOW), (10, L.HIGH)])
        self.assertEqual(rank_routes([a, b])[0][0], 1)

    def test_average_risk_breaks_high_tie(self):
        a = summary([(50, L.MODERATE), (50, L.LOW)])
        b = summary([(100, L.LOW)])
        self.assertEqual(rank_routes([a, b])[0][0], 1)

    def test_travel_time_is_last_tiebreaker(self):
        slow = summary([(100, L.LOW)], duration=5000)
        fast = summary([(100, L.LOW)], duration=4000)
        order, reason = rank_routes([slow, fast])
        self.assertEqual(order[0], 1)
        self.assertIn("fastest", reason)

    def test_no_travel_route_goes_last(self):
        blocked = summary([(95, L.LOW), (5, L.NO_TRAVEL)], duration=1000)
        severe = summary([(50, L.SEVERE), (50, L.LOW)], duration=9000)
        self.assertEqual(rank_routes([blocked, severe])[0], [1, 0])

    def test_warning_when_every_route_has_no_travel(self):
        a = summary([(10, L.NO_TRAVEL), (90, L.LOW)])
        b = summary([(20, L.NO_TRAVEL), (80, L.LOW)])
        _, reason = rank_routes([a, b])
        self.assertIn("Warning", reason)

    def test_single_route(self):
        order, reason = rank_routes([summary([(100, L.LOW)])])
        self.assertEqual(order, [0])
        self.assertIn("Only one route", reason)
