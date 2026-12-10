from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from routing.exceptions import LocationNotFound
from routing.services.geocoding import Place
from routing.services.routing_client import RouteOption
from routing.tests.test_heatmap_and_weather import make_series


def fake_routes(*args, **kwargs):
    straight = [(35 + i * 0.01, -100.0) for i in range(146)]  # ~100 mi
    bent = [(35 + i * 0.01, -100.0 + i * 0.002) for i in range(146)]
    return [
        RouteOption(points=straight, distance_miles=100, duration_seconds=6000, source="primary"),
        RouteOption(points=bent, distance_miles=102, duration_seconds=6300, source="alternative"),
    ]


@override_settings(TOMTOM_API_KEY="test-key")
class PlanRouteApiTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.payload = {
            "origin": "Amarillo, TX",
            "destination": "Wichita, KS",
            "departure_time": (timezone.now() + timedelta(hours=1)).isoformat(),
            "load_lbs": 42_000,
            "interval_miles": 25,
        }

    @mock.patch("routing.services.planner.get_forecasts")
    @mock.patch("routing.services.planner.get_route_options", side_effect=fake_routes)
    @mock.patch("routing.services.planner.geocode")
    def test_plan_route_success(self, geocode, _routes, get_forecasts):
        geocode.side_effect = lambda q: Place(name=q, lat=35.0, lng=-100.0)
        # Start the series a day early so every ETA falls inside it; 40 mph -> Severe for 42k lb.
        series = make_series(wind=40.0)
        series.start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=24)
        get_forecasts.side_effect = lambda points: [series for _ in points]

        response = self.client.post("/api/plan-route/", self.payload, format="json")

        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertEqual(len(body["routes"]), 2)
        recommended = [r for r in body["routes"] if r["recommended"]]
        self.assertEqual(len(recommended), 1)
        self.assertEqual(body["recommended_route_id"], recommended[0]["id"])
        checkpoint = body["routes"][0]["checkpoints"][1]
        self.assertEqual(checkpoint["level"], "severe")
        self.assertIn("eta", checkpoint)

    def test_validation_errors(self):
        bad = dict(self.payload, load_lbs=0, interval_miles=15)
        bad["departure_time"] = (timezone.now() + timedelta(hours=72)).isoformat()
        response = self.client.post("/api/plan-route/", bad, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {"load_lbs", "interval_miles", "departure_time"})

    def test_same_origin_and_destination_rejected(self):
        response = self.client.post(
            "/api/plan-route/", dict(self.payload, destination="amarillo, tx"), format="json"
        )
        self.assertEqual(response.status_code, 400)

    @mock.patch("routing.services.planner.geocode", side_effect=LocationNotFound('Could not find "xyz".'))
    def test_unknown_location_returns_clean_error(self, _geocode):
        response = self.client.post("/api/plan-route/", self.payload, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "location_not_found")


class HealthApiTests(SimpleTestCase):
    def test_health(self):
        self.assertEqual(APIClient().get("/api/health/").json(), {"status": "ok"})
