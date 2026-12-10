"""Turn a place name (or "lat,lng" text) into coordinates using TomTom Search."""
import re
from dataclasses import dataclass
from typing import List
from urllib.parse import quote

from django.core.cache import cache

from routing.exceptions import LocationNotFound

from .http import get_json
from .tomtom import api_key

GEOCODE_URL = "https://api.tomtom.com/search/2/geocode/{query}.json"
GEOCODE_CACHE_SECONDS = 24 * 3600  # place coordinates rarely change
LAT_LNG_PATTERN = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$")


@dataclass
class Place:
    name: str
    lat: float
    lng: float

    def as_point(self):
        return (self.lat, self.lng)

    def to_dict(self):
        return {"name": self.name, "lat": self.lat, "lng": self.lng}


def parse_lat_lng(text):
    """Return a Place if `text` is a "lat,lng" pair, else None."""
    match = LAT_LNG_PATTERN.match(text or "")
    if not match:
        return None
    lat, lng = float(match.group(1)), float(match.group(2))
    if -90 <= lat <= 90 and -180 <= lng <= 180:
        return Place(name=f"{lat:.5f}, {lng:.5f}", lat=lat, lng=lng)
    return None


def search_places(query, limit=5, typeahead=False) -> List[Place]:
    params = {"key": api_key(), "limit": limit, "typeahead": str(typeahead).lower()}
    data = get_json(GEOCODE_URL.format(query=quote(query.strip(), safe="")), params, service="Geocoding service")
    places = []
    for result in data.get("results", []):
        position = result.get("position") or {}
        if "lat" not in position or "lon" not in position:
            continue
        name = (result.get("address") or {}).get("freeformAddress") or query
        places.append(Place(name=name, lat=position["lat"], lng=position["lon"]))
    return places


def geocode(query) -> Place:
    place = parse_lat_lng(query)
    if place:
        return place
    cache_key = f"geo:v1:{query.strip().lower()}"
    cached = cache.get(cache_key)
    if cached:
        return cached
    places = search_places(query, limit=1)
    if not places:
        raise LocationNotFound(f'Could not find a location for "{query}".')
    cache.set(cache_key, places[0], GEOCODE_CACHE_SECONDS)
    return places[0]
