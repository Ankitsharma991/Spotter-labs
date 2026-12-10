"""Traffic sections, driver briefing and stops along the route."""
from datetime import datetime, timedelta, timezone
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

from routing.exceptions import ExternalServiceError
from routing.services import routing_client, stops
from routing.services.briefing import build_briefing, late_night_driving, rest_breaks, weather_warnings
from routing.services.route_line import RouteLine
from routing.services.routing_client import TrafficSection
from routing.services.traffic import describe_traffic

DEPARTURE = datetime(2026, 12, 10, 18, 0, tzinfo=timezone.utc)
# A straight west-east line along the equator: 1 degree of longitude ~ 69.1 miles.
STRAIGHT = [(0.0, lng / 10) for lng in range(0, 101)]  # ~691 miles


def checkpoint(mile, level, wind=10.0, rain=0.0, snow=0.0, segment=50.0):
    return {
        "mile": mile,
        "segment_miles": segment,
        "lat": 0.0,
        "lng": mile / 69.1,
        "eta": (DEPARTURE + timedelta(hours=mile / 60)).isoformat(),
        "level": level,
        "weather": {"wind_mph": wind, "gust_mph": wind + 10, "rain_in_hr": rain, "snow_in_hr": snow},
    }


class RouteLineTests(SimpleTestCase):
    def test_mile_eta_and_nearest_point(self):
        line = RouteLine(STRAIGHT, DEPARTURE, 10 * 3600)
        self.assertAlmostEqual(line.total_miles, 691, delta=2)
        self.assertEqual(line.eta_at(line.total_miles / 2), DEPARTURE + timedelta(hours=5))
        mile, off = line.nearest_mile((0.05, 5.0))  # ~3.5 mi north of mile ~345
        self.assertAlmostEqual(mile, line.total_miles / 2, delta=1)
        self.assertAlmostEqual(off, 3.5, delta=0.2)
        path = line.slice(100, 200)
        self.assertGreater(len(path), 2)


class TrafficParsingTests(SimpleTestCase):
    def test_section_indices_survive_leg_deduplication(self):
        points = [{"latitude": 0, "longitude": i / 10} for i in range(11)]
        route = {
            "summary": {"lengthInMeters": 120_000, "travelTimeInSeconds": 4000, "trafficDelayInSeconds": 600},
            # two legs sharing point 5 -> TomTom counts 12 points, we keep 11
            "legs": [{"points": points[:6]}, {"points": points[5:]}],
            "sections": [
                {"sectionType": "TRAVEL_MODE", "startPointIndex": 0, "endPointIndex": 11},
                {
                    "sectionType": "TRAFFIC", "startPointIndex": 7, "endPointIndex": 9, "simpleCategory": "JAM",
                    "magnitudeOfDelay": 3, "delayInSeconds": 600, "effectiveSpeedInKmh": 20,
                    "tec": {"causes": [{"mainCauseCode": 2}]},
                },
            ],
        }
        option = routing_client._parse_route(route, "primary")
        self.assertEqual(len(option.points), 11)
        self.assertEqual(option.traffic_delay_seconds, 600)
        [section] = option.traffic_sections
        self.assertEqual((section.start_index, section.end_index), (6, 8))  # shifted by the dropped point
        self.assertEqual(section.cause_codes, [2])

    def test_kinds_and_severity(self):
        line = RouteLine(STRAIGHT, DEPARTURE, 10 * 3600)
        sections = [
            TrafficSection(10, 20, "ROAD_CLOSURE", 4, 0, None),
            TrafficSection(30, 32, "JAM", 3, 900, 15, [2]),
            TrafficSection(40, 45, "ROAD_WORK", 4, 0, 90, [3]),
            TrafficSection(50, 52, "JAM", 1, 120, 40, [1]),
        ]
        result = describe_traffic(sections, line, 1020)
        kinds = [(e["kind"], e["severity"]) for e in result["events"]]
        self.assertEqual(kinds, [("closure", "critical"), ("accident", "warning"), ("road_work", "info"), ("jam", "info")])
        self.assertEqual(result["delay_minutes"], 17)
        self.assertEqual(result["events"][1]["title"], "Accident")
        self.assertEqual(result["events"][3]["title"], "Minor traffic jam")
        self.assertEqual(result["events"][1]["speed_mph"], 9)


class WeatherWarningTests(SimpleTestCase):
    def test_consecutive_risky_checkpoints_form_one_stretch(self):
        checkpoints = [
            checkpoint(0, "low"),
            checkpoint(50, "moderate", wind=28),
            checkpoint(100, "high", wind=38),
            checkpoint(150, "low"),
            checkpoint(200, "severe", snow=2.5),
        ]
        warnings = weather_warnings(checkpoints, 20_000)
        self.assertEqual(len(warnings), 2)
        first, second = warnings
        self.assertEqual((first["level"], first["hazard"], first["severity"]), ("high", "wind", "warning"))
        self.assertEqual((first["start_mile"], first["end_mile"]), (25.0, 125.0))
        self.assertEqual(first["max_wind_mph"], 38)
        self.assertEqual((second["hazard"], second["severity"]), ("snow", "critical"))

    def test_load_rule_raises_wind_hazard(self):
        # 40 mph with more than 40,000 lb is Severe under the load rules.
        [warning] = weather_warnings([checkpoint(50, "severe", wind=40)], 45_000)
        self.assertEqual(warning["hazard"], "wind")
        self.assertIn("Dangerous winds", warning["advice"])

    def test_unknown_forecast_is_not_a_warning(self):
        unknown = {**checkpoint(50, None), "weather": None}
        self.assertEqual(weather_warnings([unknown], 40_000), [])


class HoursOfServiceTests(SimpleTestCase):
    def test_short_trip_needs_no_break(self):
        self.assertEqual(rest_breaks(RouteLine(STRAIGHT, DEPARTURE, 7 * 3600)), [])

    def test_break_after_8_hours_and_rest_after_11(self):
        breaks = rest_breaks(RouteLine(STRAIGHT, DEPARTURE, 20 * 3600))
        self.assertEqual([(b["kind"], b["after_drive_hours"]) for b in breaks], [("break", 8), ("rest", 11), ("break", 19)])
        self.assertAlmostEqual(breaks[0]["mile"], 691 * 8 / 20, delta=2)

    def test_late_night_uses_local_time(self):
        # Longitude ~0-10 E: local time ~= UTC. Departing 22:00 UTC for 6 h -> about 4 h after midnight.
        night = late_night_driving(RouteLine(STRAIGHT, datetime(2026, 12, 10, 22, tzinfo=timezone.utc), 6 * 3600))
        self.assertAlmostEqual(night["hours"], 3.75, delta=0.5)
        self.assertIsNotNone(night["starts"])


class ChecklistTests(SimpleTestCase):
    def test_critical_items_first(self):
        line = RouteLine(STRAIGHT, DEPARTURE, 13 * 3600)
        checkpoints = [checkpoint(0, "low"), checkpoint(50, "no_travel", wind=60), checkpoint(100, "moderate", snow=0.6)]
        traffic = {"delay_minutes": 25, "events": []}
        summary = {"unknown_miles": 0}
        briefing = build_briefing(checkpoints, summary, line, traffic, 70_000)
        ids = [item["id"] for item in briefing["checklist"]]
        self.assertEqual(ids[0], "no-travel")
        for expected in ("chains", "wind", "traffic", "hos-rest", "heavy", "inspection"):
            self.assertIn(expected, ids)
        severities = [item["severity"] for item in briefing["checklist"]]
        self.assertEqual(severities, sorted(severities, key={"critical": 0, "warning": 1, "info": 2}.get))


def tomtom_result(id_, lat, lng, kind_name="truck stop"):
    return {
        "id": id_,
        "position": {"lat": lat, "lon": lng},
        "poi": {"name": f"{kind_name} {id_}", "brands": [{"name": "Brand"}]},
        "address": {"freeformAddress": "1 Road"},
        "detourTime": 300,
        "detourDistance": 1609.344,
    }


@override_settings(TOMTOM_API_KEY="test-key")
class StopsTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    @mock.patch.object(stops, "post_json")
    def test_stops_get_mile_eta_and_are_deduplicated(self, post_json):
        def fake(url, params, body, service):
            if "truck%20stop" in url or "truck stop" in url:
                return {"results": [tomtom_result("a", 0.01, 5.0), tomtom_result("far", 2.0, 5.0)]}
            if "petrol" in url:
                return {"results": [tomtom_result("a", 0.01, 5.0), tomtom_result("b", 0.0, 1.0, "fuel")]}
            return {"results": []}

        post_json.side_effect = fake
        result = stops.stops_along_route(STRAIGHT, DEPARTURE, 10 * 3600)
        self.assertEqual(post_json.call_count, 4)
        self.assertEqual(result["unavailable"], [])
        self.assertEqual([(s["id"], s["kind"]) for s in result["stops"]], [("b", "fuel"), ("a", "truck_stop")])
        a = result["stops"][1]
        self.assertAlmostEqual(a["mile"], 345, delta=2)
        self.assertEqual(a["detour_minutes"], 5)
        # Halfway along a 10 h route -> about 5 h after departure.
        eta = datetime.fromisoformat(a["eta"])
        self.assertLess(abs(eta - (DEPARTURE + timedelta(hours=5))), timedelta(minutes=2))

        stops.stops_along_route(STRAIGHT, DEPARTURE, 10 * 3600)
        self.assertEqual(post_json.call_count, 4)  # second call served from cache

    @mock.patch.object(stops, "post_json")
    def test_partial_failure_returns_the_rest(self, post_json):
        def fake(url, params, body, service):
            if "ev" in url:
                raise ExternalServiceError("down")
            return {"results": []}

        post_json.side_effect = fake
        result = stops.stops_along_route(STRAIGHT, DEPARTURE, 3600)
        self.assertEqual(result["unavailable"], ["ev"])

    @mock.patch.object(stops, "post_json", side_effect=ExternalServiceError("down"))
    def test_all_failed_is_an_error(self, _post_json):
        with self.assertRaises(ExternalServiceError):
            stops.stops_along_route(STRAIGHT, DEPARTURE, 3600)


@override_settings(TOMTOM_API_KEY="test-key")
class RouteStopsApiTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    def test_validation(self):
        response = self.client.post("/api/route-stops/", {"geometry": [[0, 0]], "departure_time": DEPARTURE.isoformat(), "duration_seconds": 10}, format="json")
        self.assertEqual(response.status_code, 400)

    @mock.patch("routing.views.stops_along_route", return_value={"stops": [], "unavailable": []})
    def test_ok(self, _stops):
        body = {"geometry": [[0, 0], [0, 1]], "departure_time": DEPARTURE.isoformat(), "duration_seconds": 3600}
        response = self.client.post("/api/route-stops/", body, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"stops": [], "unavailable": []})
