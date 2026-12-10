# Weather-Aware Truck Routing

A React + Django web app that helps a truck driver choose the **safest route** based on
**forecast weather along the way, load weight and travel time**.

Enter an origin, a destination, a departure time and a load weight. The app then:

1. Gets **3 truck route options**.
2. Places **weather checkpoints every 10, 25 or 50 miles**, and works out when the truck will reach each one.
3. Looks up the **forecast for that exact hour** at each checkpoint, and rates the risk using the wind, rain and snow thresholds and the load rules.
4. **Recommends the best route** and explains why.
5. Shows everything on a map: routes, checkpoints, risk levels, ETAs, route summaries, and a **weather heatmap along the trip corridor** with a **0-48 hour forecast slider**.

| | |
|---|---|
| **Live app** | _TODO: add frontend URL_ |
| **Live API** | https://backend-chi-topaz-29.vercel.app/api/health/ |
| **Walkthrough video** | _TODO: add Loom link_ |
| **Backend docs** | [backend/README.md](backend/README.md) |
| **Frontend docs** | [frontend/README.md](frontend/README.md) |

---

## Contents
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [How it works](#how-it-works)
- [Risk rules](#risk-rules)
- [Route recommendation](#route-recommendation)
- [Weather heatmap and forecast slider](#weather-heatmap-and-forecast-slider)
- [Running locally](#running-locally)
- [API overview](#api-overview)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Assumptions and limitations](#assumptions-and-limitations)

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, Leaflet + react-leaflet, leaflet.heat |
| Backend | Python, Django 4.2 LTS, Django REST Framework |
| Routing and geocoding | [TomTom Routing and Search APIs](https://developer.tomtom.com): truck travel mode, vehicle weight, alternative routes |
| Weather | [Open-Meteo](https://open-meteo.com): hourly forecast, no API key needed |
| Map tiles | OpenStreetMap |

---

## Architecture

```
 ┌──────────────────────────── React (Vite) ─────────────────────────────┐
 │  TripForm ─► useTripPlanner ─► RouteList / RouteCard                  │
 │                    │           MapView (routes, checkpoints, truck)   │
 │                    │           HeatmapLayer + ForecastSlider          │
 └────────────────────┼──────────────────────────────────────────────────┘
                      │ 1. POST /api/plan-route/    2. POST /api/heatmap/
 ┌────────────────────▼──────────── Django + DRF ─────────────────────────┐
 │  views.py ─► serializers.py (validation)                              │
 │       │                                                               │
 │       ▼  services/                                                    │
 │  planner.py ─► geocoding.py ──────────────► TomTom Search             │
 │           ├──► routing_client.py ─────────► TomTom Routing (truck)    │
 │           ├──► sampling.py      (checkpoints + ETA)                   │
 │           ├──► weather_client.py ─(cache)─► Open-Meteo                │
 │           ├──► risk.py          (risk table + load rules)             │
 │           └──► recommend.py     (summary + ranking)                   │
 │  heatmap.py ─► corridor grid ─► weather_client ─► risk                │
 └───────────────────────────────────────────────────────────────────────┘
```

- The backend doesn't store anything, so there are no database models. Each request runs geocoding → routes → checkpoints → weather → risk → recommendation.
- The business rules (`risk.py`, `sampling.py`, `recommend.py`) are plain Python functions with no I/O, so they are easy to test.
- The frontend asks for the **routes first** and the **heatmap second**, so the route results never wait for the heatmap.

---

## How it works

### 1. Routes
The origin and destination are geocoded in parallel with TomTom Search. Typing `"lat,lng"` directly also works.

TomTom Routing is then called with:
- `travelMode=truck`
- the load as `vehicleWeight`
- the departure time
- `maxAlternatives=2`

If TomTom returns fewer than 3 distinct routes, the backend asks for extra **detour routes** through a point off to one side of the trip. Unroutable via-points and repeat routes are skipped.

### 2. Checkpoints and ETAs
Each route's polyline is walked, and a checkpoint is placed at **mile 0, N, 2N, … and the destination**, where N is 10, 25 or 50 as the user chooses.

The **ETA** at a checkpoint is the departure time plus the route's travel time multiplied by the share of the distance covered so far.

Each checkpoint stands for **half the distance to the checkpoint before it and half the distance to the one after it**, so the segment miles add up exactly to the route length.

### 3. Weather at the ETA
The backend fetches all checkpoints of all routes in **batched Open-Meteo requests**: 100 locations per request, sent in parallel and cached for 30 minutes. For each checkpoint it uses the forecast hour **nearest to the truck's ETA**:
- **Wind:** sustained wind speed at 10 m (mph). Gusts are shown in the UI for information only.
- **Rain:** rain plus showers (in/hr).
- **Snow:** snowfall (in/hr).

### 4. Risk, summary and recommendation
Each checkpoint gets a risk level and a list of reasons, as described under [Risk rules](#risk-rules). Each route is summarised as:
- miles at each risk level
- Severe, High and No Travel miles
- mile-weighted average risk
- worst level

The routes are then ranked as described under [Route recommendation](#route-recommendation).

---

## Risk rules

Each condition is classified separately. The checkpoint's level is the **worst of the three**.

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind | < 25 mph | 25-34 | 35-44 | 45-54 | ≥ 55 mph |
| Rain | < 0.10 in/hr | 0.10-0.25 | 0.25-0.50 | 0.50-1.00 | > 1.00 |
| Snow | < 0.5 in/hr | 0.5-1.0 | 1.0-2.0 | 2.0-3.0 | > 3.0 |

**Load rules**, applied to wind:
- ≥ 55 mph → **No Travel** for any load
- 45-54 mph with a load over 30,000 lb → **No Travel**
- 35-44 mph with a load over 40,000 lb → **Severe**

**Boundaries:** the table bands touch, for example "0.10-0.25" and "0.25-0.50", so a rule is needed for values exactly on an edge.
- Each band's **lower bound is inclusive**: 35 mph is High, and 0.25 in/hr of rain is High.
- The rain and snow No Travel bands are written as strictly greater (`> 1.00`, `> 3.0`), so exactly 1.00 in/hr of rain is still **Severe**.

Every checkpoint carries a readable reason, for example `Wind 38 mph (load over 40,000 lb in 35-44 mph wind) -> Severe`. The UI shows it in the checkpoint popup.

---

## Route recommendation

Routes are sorted by these keys, in order:

| # | Criterion | Note |
|---|---|---|
| 0 | Fewest **No Travel** miles | Any route with No Travel conditions drops below the others |
| 1 | Fewest **Severe** miles | From the brief |
| 2 | Fewest **High** miles | From the brief |
| 3 | Lowest **average risk** | Weighted by miles; Low = 0 … No Travel = 4 |
| 4 | Shortest **travel time** | From the brief |

- Miles are compared to 0.1 mi and average risk to 0.01, so floating-point noise can't decide the ranking.
- The recommendation includes a **one-line reason** naming the first criterion where the best route beat the runner-up, for example *"Fewest Severe-risk miles (0 mi vs 25 mi)"* or *"Weather risk is equal, so the fastest route wins (13h 46m vs 16h 17m)"*.
- If **every** route crosses No Travel conditions, the reason adds a warning to consider delaying departure.

---

## Weather heatmap and forecast slider

**Backend** (`heatmap.py`):
1. Lay a grid over the routes, and keep only cells **within 30 miles of any route** (the trip corridor).
2. Choose the grid spacing (5-40 mi) from the trip length, so a long trip stays at about 400 cells or fewer.
3. Fetch hourly weather for every cell, using the same batched and cached client as the checkpoints.
4. Return a risk score from 0 to 1 for **each of the 49 hours** (departure hour +0 … +48 h) in a single response.

**Frontend:**
- The 49 per-hour point arrays are built **once**. Moving the slider only swaps the data in the existing `leaflet.heat` canvas layer, and the layer redraws on the next animation frame. There are no network calls and no re-rendering of map layers while you drag.
- The size of each heat point is calculated from the grid spacing at the current zoom, so the corridor looks continuous at every zoom level.
- Heatmap colours use the same bands as the risk table.
- A 🚚 marker shows **where the truck will be on the selected route** at the slider time, so the driver can see the weather they will actually drive into.
- The slider has play/pause and a toggle to hide the heatmap.

**Measured** (Chicago → Denver, about 1,000 mi, 3 routes):
- Routes appear in about 7 s; TomTom's routing call alone takes about 4 s.
- The heatmap appears about 2 s later.
- Each slider step draws within one frame (60 fps).

---

## Running locally

**Prerequisites:** Python 3.9+, Node 20.19+ (or 22.12+), and a free [TomTom API key](https://developer.tomtom.com).

```bash
# 1. Backend  (http://localhost:8000)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # set TOMTOM_API_KEY
python manage.py runserver

# 2. Frontend (http://localhost:5173), in a second terminal
cd frontend
npm install
cp .env.example .env.local      # VITE_API_URL=http://localhost:8000/api
npm run dev
```

Open http://localhost:5173, click **"Fill example trip"**, then **"Find safest route"**.

> If port 8000 is already in use, run `python manage.py runserver 8001` and set
> `VITE_API_URL=http://localhost:8001/api` in `frontend/.env.local`.

More details: [backend/README.md](backend/README.md) · [frontend/README.md](frontend/README.md)

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| backend | `TOMTOM_API_KEY` | **Required.** Routing and geocoding |
| backend | `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS` | Standard Django settings (set for production) |
| backend | `CORS_ALLOWED_ORIGINS` | Frontend URL(s) allowed to call the API |
| backend | `API_RATE_LIMIT`, `HTTP_TIMEOUT_SECONDS`, `WEATHER_CACHE_SECONDS` | Optional tuning |
| frontend | `VITE_API_URL` | Base URL of the API: `.env.local` for local development, `.env.production` (committed) for production builds |

---

## API overview

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/plan-route/` | Trip details in; 3 ranked routes out, with checkpoints (ETA, weather, level, reasons), summaries and the recommendation |
| `POST` | `/api/heatmap/` | Route geometries in; corridor grid with risk scores for hours 0-48 out |
| `GET` | `/api/geocode/?q=` | Place suggestions for autocomplete |
| `GET` | `/api/health/` | Health check |

Example request:
```json
POST /api/plan-route/
{
  "origin": "Chicago, IL",
  "destination": "Denver, CO",
  "departure_time": "2026-12-07T08:00:00-06:00",
  "load_lbs": 42000,
  "interval_miles": 25
}
```

**Validation:**
- departure between now and 48 hours ahead (the forecast window)
- load from 1 to 80,000 lb
- interval of 10, 25 or 50 miles
- origin different from destination

**Errors** return clear JSON:
- `400` invalid input or unknown location
- `422` no truck route
- `502` upstream service failure
- `503` missing configuration

Full request and response details are in [backend/README.md](backend/README.md#api).

---

## Testing

```bash
cd backend && python manage.py test routing     # 43 tests, no network needed
cd frontend && npm run lint && npm run build
```

The backend tests cover:
- **Risk rules:** every threshold boundary for wind, rain and snow, every load rule combination, and the "worst condition wins" rule.
- **Sampling:** checkpoint spacing, the destination merge, segment miles adding up to the route length, and ETA interpolation.
- **Recommendation:** each tie-breaker in order, No Travel handling, and the single-route case.
- **Weather and heatmap:** unit conversion, nearest-hour lookup, the forecast window edges, corridor cells staying within the corridor, and 49 hours of scores.
- **Routing client:** 3 alternatives, detour top-up with failures and repeat routes, and no-route errors.
- **API:** a successful plan, validation errors, and an unknown location (external services are mocked).

---

## Project structure

```
.
├── README.md                 ← you are here
├── backend/                  Django + DRF API        → backend/README.md
│   ├── config/               settings, urls, wsgi
│   └── routing/
│       ├── services/         geocoding, routing_client, sampling, weather_client,
│       │                     risk, recommend, heatmap, planner
│       ├── serializers.py    request validation
│       ├── views.py          API endpoints
│       ├── exceptions.py     domain errors → JSON responses
│       └── tests/
└── frontend/                 React + Vite app        → frontend/README.md
    └── src/
        ├── api/              API client
        ├── hooks/            useTripPlanner, useDebouncedValue
        ├── components/       TripForm, RouteCard, MapView, HeatmapLayer, ForecastSlider…
        └── utils/            risk colours, formatting, truck position
```

---

## Assumptions and limitations

- **Even pace:** ETAs assume the route's total travel time is spread evenly over the distance. Rest breaks and hours-of-service limits are not modelled.
- **Forecast resolution:** the forecast is hourly, so each checkpoint uses the forecast hour closest to its ETA.
- **Departure window:** departure must be within the next 48 hours, to match the forecast window. Very long trips can arrive beyond the 7-day forecast; those miles are counted as "no forecast" and left out of the average.
- **Wind:** risk uses sustained wind speed, as in the brief. Gusts are shown but not scored.
- **Heatmap hour 0** is the departure hour, so the slider shows conditions over the course of the trip.
- **Cache:** an in-memory cache is used, which is enough for a single instance. With several instances, Redis would let them share it.
- **Detour fallback:** detour routes are only requested when TomTom returns fewer than 3 routes, and they can be noticeably longer.
