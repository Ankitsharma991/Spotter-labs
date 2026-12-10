from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import HeatmapRequestSerializer, RouteStopsRequestSerializer, TripRequestSerializer
from .services.geocoding import search_places
from .services.heatmap import build_heatmap
from .services.planner import plan_trip
from .services.stops import stops_along_route


class PlanRouteView(APIView):
    """POST trip details -> 3 route options with checkpoints, risk and a recommendation."""

    def post(self, request):
        serializer = TripRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        plan = plan_trip(
            origin_query=data["origin"],
            destination_query=data["destination"],
            departure=data["departure_time"],
            load_lbs=data["load_lbs"],
            interval_miles=int(data["interval_miles"]),
        )
        return Response(plan)


class HeatmapView(APIView):
    """POST route geometries -> corridor grid with risk scores for each hour 0..48."""

    def post(self, request):
        serializer = HeatmapRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        return Response(build_heatmap(data["routes"], data["departure_time"], data["load_lbs"]))


class RouteStopsView(APIView):
    """POST one route geometry -> fuel, truck stops, rest areas and EV chargers along it, by mile and ETA."""

    def post(self, request):
        serializer = RouteStopsRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        return Response(stops_along_route(data["geometry"], data["departure_time"], data["duration_seconds"]))


class GeocodeView(APIView):
    """GET ?q=... -> up to 5 matching places (for input autocomplete)."""

    def get(self, request):
        query = (request.query_params.get("q") or "").strip()
        if len(query) < 3:
            return Response({"results": []})
        places = search_places(query[:200], limit=5, typeahead=True)
        return Response({"results": [p.to_dict() for p in places]})


@api_view(["GET"])
@throttle_classes([])
def health(request):
    return Response({"status": "ok"})
