from django.test import SimpleTestCase

from routing.services.risk import (
    RiskLevel,
    assess_weather,
    classify_rain,
    classify_snow,
    classify_wind,
)

L = RiskLevel


class WindThresholdTests(SimpleTestCase):
    def test_band_boundaries(self):
        cases = [
            (0, L.LOW), (24.9, L.LOW),
            (25, L.MODERATE), (34.9, L.MODERATE),
            (35, L.HIGH), (44.9, L.HIGH),
            (45, L.SEVERE), (54.9, L.SEVERE),
            (55, L.NO_TRAVEL), (80, L.NO_TRAVEL),
        ]
        for mph, expected in cases:
            with self.subTest(mph=mph):
                self.assertEqual(classify_wind(mph), expected)


class RainThresholdTests(SimpleTestCase):
    def test_band_boundaries(self):
        cases = [
            (0, L.LOW), (0.09, L.LOW),
            (0.10, L.MODERATE), (0.24, L.MODERATE),
            (0.25, L.HIGH), (0.49, L.HIGH),
            (0.50, L.SEVERE), (1.00, L.SEVERE),
            (1.01, L.NO_TRAVEL),
        ]
        for value, expected in cases:
            with self.subTest(rain=value):
                self.assertEqual(classify_rain(value), expected)


class SnowThresholdTests(SimpleTestCase):
    def test_band_boundaries(self):
        cases = [
            (0, L.LOW), (0.49, L.LOW),
            (0.5, L.MODERATE), (0.99, L.MODERATE),
            (1.0, L.HIGH), (1.99, L.HIGH),
            (2.0, L.SEVERE), (3.0, L.SEVERE),
            (3.01, L.NO_TRAVEL),
        ]
        for value, expected in cases:
            with self.subTest(snow=value):
                self.assertEqual(classify_snow(value), expected)


class LoadRuleTests(SimpleTestCase):
    def level(self, wind, load):
        return assess_weather(wind, 0, 0, load).level

    def test_55_mph_is_no_travel_for_any_load(self):
        self.assertEqual(self.level(55, 1_000), L.NO_TRAVEL)

    def test_45_to_54_mph_with_heavy_load_is_no_travel(self):
        self.assertEqual(self.level(45, 30_001), L.NO_TRAVEL)
        self.assertEqual(self.level(54, 45_000), L.NO_TRAVEL)

    def test_45_to_54_mph_with_light_load_stays_severe(self):
        self.assertEqual(self.level(50, 30_000), L.SEVERE)

    def test_35_to_44_mph_with_very_heavy_load_is_severe(self):
        self.assertEqual(self.level(35, 40_001), L.SEVERE)
        self.assertEqual(self.level(44, 80_000), L.SEVERE)

    def test_35_to_44_mph_with_medium_load_stays_high(self):
        self.assertEqual(self.level(40, 40_000), L.HIGH)

    def test_load_does_not_affect_low_wind(self):
        self.assertEqual(self.level(20, 80_000), L.LOW)


class AssessWeatherTests(SimpleTestCase):
    def test_worst_condition_wins(self):
        result = assess_weather(wind_mph=10, rain_in_hr=0.3, snow_in_hr=2.5, load_lbs=10_000)
        self.assertEqual(result.level, L.SEVERE)
        self.assertEqual(len(result.reasons), 2)  # rain + snow, wind is low

    def test_missing_values_are_treated_as_calm(self):
        result = assess_weather(None, None, None, 20_000)
        self.assertEqual(result.level, L.LOW)
        self.assertEqual(result.reasons, [])

    def test_reason_mentions_load_rule(self):
        result = assess_weather(48, 0, 0, 35_000)
        self.assertIn("load over 30,000 lb", result.reasons[0])

    def test_score_is_between_0_and_1_and_respects_level(self):
        calm = assess_weather(5, 0, 0, 10_000).score
        stormy = assess_weather(50, 0, 0, 10_000).score
        self.assertTrue(0 <= calm < stormy <= 1)
        # Load rule raises level to No Travel -> score maxes out
        self.assertEqual(assess_weather(46, 0, 0, 35_000).score, 1.0)
