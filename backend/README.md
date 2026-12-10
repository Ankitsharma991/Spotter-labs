# Backend: Weather-Aware Truck Routing API (Django + DRF)

## Quick start
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # then set TOMTOM_API_KEY
python manage.py runserver    # http://localhost:8000/api/health/
python manage.py test routing # unit + API tests (no network needed)
```

## External services
| Purpose | Provider | Key |
|---|---|---|
| Geocoding + truck routing (3 alternatives) | TomTom Search / Routing API | `TOMTOM_API_KEY` (free tier) |
| Hourly forecast (wind, rain, showers, snowfall) | Open-Meteo | none |

## Pipeline (`routing/services/`)
```
geocoding.py      place text / "lat,lng"  -> coordinates
routing_client.py TomTom truck routes (vehicleWeight, departAt, 2 alternatives);
                  tops up to 3 with via-point detours when TomTom returns fewer
sampling.py       checkpoints every 10/25/50 mi + ETA (even pace along the route)
weather_client.py batched Open-Meteo requests (100 locations/request, parallel), cached 30 min
risk.py           risk table + load rules -> level (low..no_travel) and 0-1 score
recommend.py      route summary + ranking
heatmap.py        corridor grid (cells within 30 mi of any route) x 49 hours of risk scores
planner.py        orchestrates the steps above for /api/plan-route/
```

## API
### `POST /api/plan-route/`
```json
{ "origin": "Chicago, IL", "destination": "Denver, CO",
  "departure_time": "2026-12-07T08:00:00-06:00", "load_lbs": 42000, "interval_miles": 25 }
```
Returns `routes[]` (geometry, summary, checkpoints with ETA/weather/level/reasons, rank,
`recommended`), `recommended_route_id` and `recommendation_reason`.

### `POST /api/heatmap/`
```json
{ "routes": [[[41.88, -87.63], ...], ...], "departure_time": "...", "load_lbs": 42000 }
```
Returns `points[]` (grid cells), `times[]` (49 hourly steps from departure) and
`scores[hour][point]` (0-1). All hours come back at once, so the slider never refetches.

### `GET /api/geocode/?q=chica` (autocomplete) · `GET /api/health/`

Errors use `{"error": "<code>", "detail": "<message>"}` (400 location not found,
422 no route, 502 upstream failure, 503 missing config); validation errors use DRF's field format.

## Rules & assumptions
- **Band boundaries:** each band's lower bound is inclusive (35 mph is High; 0.25 in/hr rain is High).
  Rain/snow No Travel is strictly `> 1.00` / `> 3.0` in/hr, so exactly 1.00 in/hr is Severe.
- **Load rules:** ≥55 mph is No Travel; 45-54 mph with >30,000 lb is No Travel; 35-44 mph with >40,000 lb is Severe.
- **Rain rate** = Open-Meteo `rain + showers` for the hour; **snow** = `snowfall` (in/hr).
  Wind uses sustained 10 m wind speed (gusts are returned for display only).
- **ETA** at a checkpoint = departure + total travel time × (miles covered / route miles).
  The forecast hour nearest to the ETA is used.
- **Checkpoint miles:** each checkpoint represents half the distance to its neighbours, so
  segment miles add up to the route length (used for Severe/High miles and the weighted average risk).
- **Ranking:** No Travel miles → Severe miles → High miles → avg risk → travel time.
  If every route has No Travel miles, the recommendation includes a warning.
- **Departure** must be within the next 48 hours (the forecast window). The heatmap's hour 0 is the departure hour.
- Load is limited to 1-80,000 lb (US federal gross weight limit).
