from datetime import datetime, timedelta, timezone
from unittest import mock

from django.test import SimpleTestCase, override_settings

from routing.exceptions import NoRouteFound
from routing.services import routing_client
from routing.services.http import HttpErrorResponse

ORIGIN, DESTINATION = (35.0, -100.0), (36.0, -99.0)
DEPARTURE = datetime.now(timezone.utc) + timedelta(hours=2)


def raw_route(meters, seconds, legs=1):
    points = [{"latitude": 35 + i * 0.1, "longitude": -100 + i * 0.1} for i in range(11)]
    leg_list = [{"points": points[:6]}, {"points": points[5:]}] if legs == 2 else [{"points": points}]
    return {"summary": {"lengthInMeters": meters, "travelTimeInSeconds": seconds}, "legs": leg_list}


@override_settings(TOMTOM_API_KEY="test-key")
class RouteOptionsTests(SimpleTestCase):
    @mock.patch.object(routing_client, "_request_routes")
    def test_three_routes_from_tomtom(self, request_routes):
        request_routes.return_value = [raw_route(160_000, 6000), raw_route(170_000, 6500), raw_route(180_000, 7000)]
        options = routing_client.get_route_options(ORIGIN, DESTINATION, DEPARTURE, 40_000)
        self.assertEqual([o.source for o in options], ["primary", "alternative", "alternative"])
        self.assertEqual(request_routes.call_count, 1)

    @mock.patch.object(routing_client, "_request_routes")
    def test_tops_up_with_detours_and_skips_failures(self, request_routes):
        request_routes.side_effect = [
            [raw_route(160_000, 6000)],  # only 1 route from TomTom
            HttpErrorResponse("bad via", 400, {}),  # first detour unroutable
            [raw_route(190_000, 7600, legs=2)],
            [raw_route(190_500, 7610, legs=2)],  # duplicate of the previous detour, ignored
            [raw_route(210_000, 8000, legs=2)],
        ]
        options = routing_client.get_route_options(ORIGIN, DESTINATION, DEPARTURE, 40_000)
        self.assertEqual([o.source for o in options], ["primary", "detour", "detour"])
        self.assertEqual(len(options[1].points), 11)  # shared leg point not duplicated

    @mock.patch.object(routing_client, "_request_routes", side_effect=HttpErrorResponse("x", 400, {}))
    def test_no_route(self, _request_routes):
        with self.assertRaises(NoRouteFound):
            routing_client.get_route_options(ORIGIN, DESTINATION, DEPARTURE, 40_000)

    def test_departure_in_past_becomes_now(self):
        self.assertEqual(routing_client._format_depart_at(datetime.now(timezone.utc)), "now")
        self.assertTrue(routing_client._format_depart_at(DEPARTURE).endswith("Z"))
