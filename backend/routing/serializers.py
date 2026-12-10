from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

ALLOWED_INTERVALS = (10, 25, 50)
MAX_LOAD_LBS = 80_000  # US federal gross weight limit for interstates
MAX_DEPARTURE_AHEAD = timedelta(hours=48)  # matches the 0-48h forecast window
PAST_DEPARTURE_GRACE = timedelta(minutes=15)  # tolerate "now" sent a little late
MAX_ROUTE_POINTS = 5000


class TripRequestSerializer(serializers.Serializer):
    origin = serializers.CharField(max_length=200, trim_whitespace=True)
    destination = serializers.CharField(max_length=200, trim_whitespace=True)
    departure_time = serializers.DateTimeField(
        help_text="ISO 8601 with timezone offset, e.g. 2026-12-07T08:00:00-06:00"
    )
    load_lbs = serializers.IntegerField(min_value=1, max_value=MAX_LOAD_LBS)
    interval_miles = serializers.ChoiceField(choices=ALLOWED_INTERVALS, default=25)

    def validate_departure_time(self, value):
        now = timezone.now()
        if value < now - PAST_DEPARTURE_GRACE:
            raise serializers.ValidationError("Departure time cannot be in the past.")
        if value > now + MAX_DEPARTURE_AHEAD:
            raise serializers.ValidationError("Departure must be within the next 48 hours (forecast window).")
        return value

    def validate(self, attrs):
        if attrs["origin"].lower() == attrs["destination"].lower():
            raise serializers.ValidationError("Origin and destination must be different.")
        return attrs


class LatLngField(serializers.ListField):
    child = serializers.FloatField()

    def __init__(self, **kwargs):
        super().__init__(min_length=2, max_length=2, **kwargs)

    def to_internal_value(self, data):
        lat, lng = super().to_internal_value(data)
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise serializers.ValidationError("Invalid latitude/longitude.")
        return (lat, lng)


class HeatmapRequestSerializer(serializers.Serializer):
    routes = serializers.ListField(
        child=serializers.ListField(child=LatLngField(), min_length=2, max_length=MAX_ROUTE_POINTS),
        min_length=1,
        max_length=3,
        help_text="Route geometries as returned by /api/plan-route/ ([[lat, lng], ...] per route).",
    )
    departure_time = serializers.DateTimeField()
    load_lbs = serializers.IntegerField(min_value=1, max_value=MAX_LOAD_LBS)


class RouteStopsRequestSerializer(serializers.Serializer):
    geometry = serializers.ListField(
        child=LatLngField(),
        min_length=2,
        max_length=MAX_ROUTE_POINTS,
        help_text="One route geometry as returned by /api/plan-route/ ([[lat, lng], ...]).",
    )
    departure_time = serializers.DateTimeField()
    duration_seconds = serializers.IntegerField(min_value=1, max_value=7 * 24 * 3600)
