from datetime import datetime, timedelta, timezone
from unittest import mock

from django.test import SimpleTestCase

from routing.services.geo import haversine_miles
from routing.services.heatmap import MAX_CELLS, build_heatmap, corridor_grid
from routing.services.weather_client import HourlySeries, parse_location

START = datetime(2026, 12, 7, 0, 0, tzinfo=timezone.utc)


def make_series(hours=168, wind=10.0):
    return HourlySeries(start=START, wind=[wind] * hours, gusts=[wind] * hours, rain=[0.0] * hours, snow=[0.0] * hours)


class ParseLocationTests(SimpleTestCase):
    def test_converts_units_and_sums_rain_and_showers(self):
        payload = {
            "hourly_units": {"rain": "mm", "showers": "mm", "snowfall": "cm"},
            "hourly": {
                "time": ["2026-12-07T00:00", "2026-12-07T01:00"],
                "wind_speed_10m": [10, 20],
                "wind_gusts_10m": [15, 30],
                "rain": [25.4, None],
                "showers": [0, None],
                "snowfall": [2.54, 0],
            },
        }
        series = parse_location(payload)
        self.assertEqual(series.start, START)
        self.assertEqual(series.rain, [1.0, None])
        self.assertEqual(series.snow, [1.0, 0.0])


class HourlySeriesTests(SimpleTestCase):
    def test_picks_nearest_hour(self):
        series = make_series()
        sample = series.sample_at(START + timedelta(hours=5, minutes=40))
        self.assertEqual(sample.time, START + timedelta(hours=6))

    def test_outside_forecast_returns_none(self):
        series = make_series(hours=24)
        self.assertIsNone(series.sample_at(START + timedelta(hours=30)))
        self.assertIsNone(series.sample_at(START - timedelta(hours=2)))


class CorridorGridTests(SimpleTestCase):
    def test_cells_stay_inside_corridor_and_under_limit(self):
        # ~700 mile diagonal route
        route = [(35 + i * 0.07, -100 + i * 0.07) for i in range(101)]
        grid = corridor_grid([route], corridor_miles=30)
        self.assertGreater(len(grid.cells), 20)
        self.assertLessEqual(len(grid.cells), MAX_CELLS)
        for point in grid.points:
            nearest = min(haversine_miles(point, p) for p in route)
            self.assertLessEqual(nearest, 30 + grid.step_miles)

    def test_cells_sit_on_a_regular_lattice(self):
        route = [(40 + i * 0.05, -95 + i * 0.05) for i in range(41)]
        grid = corridor_grid([route])
        for (i, j), (lat, lng) in zip(grid.cells, grid.points):
            self.assertAlmostEqual(lat, grid.origin_lat + i * grid.lat_step)
            self.assertAlmostEqual(lng, grid.origin_lng + j * grid.lng_step)


class BuildHeatmapTests(SimpleTestCase):
    @mock.patch("routing.services.heatmap.get_forecasts")
    def test_returns_49_hours_of_scores(self, get_forecasts):
        get_forecasts.side_effect = lambda points: [make_series(wind=50.0) for _ in points]
        route = [(35.0, -100.0), (35.5, -100.0)]
        result = build_heatmap([route], START + timedelta(hours=2, minutes=30), load_lbs=35_000)
        self.assertEqual(len(result["times"]), 49)
        self.assertEqual(len(result["scores"]), 49)
        self.assertEqual(len(result["scores"][0]), len(result["points"]))
        # 50 mph + 35,000 lb is No Travel -> max intensity
        self.assertEqual(result["scores"][0][0], 1.0)
        # Raw values and grid layout for the frontend raster
        self.assertEqual(result["wind"][0][0], 50.0)
        self.assertEqual(len(result["cells"]), len(result["points"]))
        self.assertEqual(set(result["grid"]), {"origin", "lat_step", "lng_step"})
