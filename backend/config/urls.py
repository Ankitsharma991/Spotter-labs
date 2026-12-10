from django.http import JsonResponse
from django.urls import include, path


def api_root(request):
    """Friendly response for the bare domain instead of a 404."""
    return JsonResponse(
        {
            "service": "Weather-Aware Truck Routing API",
            "endpoints": {
                "health": "/api/health/",
                "plan_route": "POST /api/plan-route/",
                "heatmap": "POST /api/heatmap/",
                "route_stops": "POST /api/route-stops/",
                "geocode": "/api/geocode/?q=",
            },
        }
    )


urlpatterns = [
    path("", api_root),
    path("api/", include("routing.urls")),
]
