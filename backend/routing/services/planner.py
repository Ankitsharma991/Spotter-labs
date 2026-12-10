"""Orchestrates a trip plan: geocode -> routes -> checkpoints -> weather -> risk -> recommendation."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from .geo import round_point, thin_polyline
from .geocoding import geocode
from .briefing import build_briefing
from .recommend import rank_routes, summarize_route
from .route_line import RouteLine
from .risk import assess_weather
from .routing_client import get_route_options
from .sampling import sample_checkpoints
from .traffic import describe_traffic
from .weather_client import get_forecasts

MAX_GEOMETRY_POINTS = 2000  # per route, enough for a smooth line on the map


def _simplified_geometry(points, distance_miles):
    spacing = max(0.1, distance_miles / MAX_GEOMETRY_POINTS)
    return [round_point(p) for p in thin_polyline(points, spacing)]


def _checkpoint_payload(index, checkpoint, sample, load_lbs):
    data = {
        "index": index,
        "lat": round(checkpoint.lat, 5),
        "lng": round(checkpoint.lng, 5),
        "mile": round(checkpoint.mile, 1),
        "segment_miles": round(checkpoint.segment_miles, 2),
        "eta": checkpoint.eta.isoformat(),
        "weather": None,
        "level": None,
        "score": None,
        "reasons": ["No forecast available for this arrival time"],
    }
    if sample is None:
        return data, None

    assessment = assess_weather(sample.wind_mph, sample.rain_in_hr, sample.snow_in_hr, load_lbs)
    data.update(
        {
            "weather": {
                "forecast_time": sample.time.isoformat(),
                "wind_mph": sample.wind_mph,
                "gust_mph": sample.gust_mph,
                "rain_in_hr": sample.rain_in_hr,
                "snow_in_hr": sample.snow_in_hr,
            },
            "level": assessment.level.label,
            "score": assessment.score,
            "reasons": assessment.reasons,
        }
    )
    return data, assessment.level


def plan_trip(origin_query, destination_query, departure: datetime, load_lbs, interval_miles):
    # Origin and destination are independent lookups, so run them in parallel.
    with ThreadPoolExecutor(max_workers=2) as pool:
        origin_future = pool.submit(geocode, origin_query)
        destination_future = pool.submit(geocode, destination_query)
        origin, destination = origin_future.result(), destination_future.result()
    options = get_route_options(origin.as_point(), destination.as_point(), departure, load_lbs)

    checkpoints_per_route = [
        sample_checkpoints(option.points, interval_miles, departure, option.duration_seconds)
        for option in options
    ]

    # One batched weather lookup for every checkpoint of every route.
    all_points = [(c.lat, c.lng) for checkpoints in checkpoints_per_route for c in checkpoints]
    forecasts = iter(get_forecasts(all_points))

    routes, summaries = [], []
    for route_index, (option, checkpoints) in enumerate(zip(options, checkpoints_per_route)):
        checkpoint_data, segments = [], []
        for i, checkpoint in enumerate(checkpoints):
            sample = next(forecasts).sample_at(checkpoint.eta)
            payload, level = _checkpoint_payload(i, checkpoint, sample, load_lbs)
            checkpoint_data.append(payload)
            segments.append((checkpoint.segment_miles, level))

        summary = summarize_route(segments, option.distance_miles, option.duration_seconds)
        summaries.append(summary)
        summary_data = summary.to_dict()
        line = RouteLine(option.points, departure, option.duration_seconds)
        traffic = describe_traffic(option.traffic_sections, line, option.traffic_delay_seconds)
        routes.append(
            {
                "id": route_index,
                "source": option.source,
                "arrival_time": checkpoints[-1].eta.isoformat(),
                "summary": summary_data,
                "geometry": _simplified_geometry(option.points, option.distance_miles),
                "checkpoints": checkpoint_data,
                "traffic": traffic,
                "briefing": build_briefing(checkpoint_data, summary_data, line, traffic, load_lbs),
            }
        )

    order, reason = rank_routes(summaries)
    for rank, route_index in enumerate(order, start=1):
        routes[route_index]["rank"] = rank
        routes[route_index]["recommended"] = rank == 1

    return {
        "origin": origin.to_dict(),
        "destination": destination.to_dict(),
        "departure_time": departure.isoformat(),
        "load_lbs": load_lbs,
        "interval_miles": interval_miles,
        "recommended_route_id": order[0],
        "recommendation_reason": reason,
        "routes": routes,
    }
