from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health, name="health"),
    path("plan-route/", views.PlanRouteView.as_view(), name="plan-route"),
    path("heatmap/", views.HeatmapView.as_view(), name="heatmap"),
    path("route-stops/", views.RouteStopsView.as_view(), name="route-stops"),
    path("geocode/", views.GeocodeView.as_view(), name="geocode"),
]
