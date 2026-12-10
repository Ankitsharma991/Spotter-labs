# Frontend: Weather-Aware Truck Routing (React + Vite + Leaflet)

## Quick start
```bash
cd frontend
npm install
cp .env.example .env.local   # VITE_API_URL=http://localhost:8000/api (local API)
npm run dev                  # http://localhost:5173
npm run build                # production build in dist/
npm run lint
```

## Environment
| File | Used by | `VITE_API_URL` |
|---|---|---|
| `.env.local` (gitignored) | `npm run dev` | your local API, e.g. `http://localhost:8000/api` |
| `.env.production` (committed) | `npm run build` / Vercel | `https://backend-chi-topaz-29.vercel.app/api` |

The value is baked in at build time, so redeploy after changing it. A `VITE_API_URL` set in the
Vercel dashboard overrides `.env.production`.

## Structure
```
src/
  api/client.js            fetch wrapper: JSON, readable error messages, abort support
  hooks/useTripPlanner.js  loads the plan, then the heatmap (routes never wait for the heatmap)
  hooks/useDebouncedValue.js
  components/
    TripForm.jsx           inputs + client-side validation (same rules as the API)
    PlaceInput.jsx         place autocomplete (debounced, keyboard navigation)
    RouteList / RouteCard  ranked routes, recommendation reason, miles-by-risk bar
    MapView.jsx            routes, risk-coloured checkpoints with popups, start/end, truck marker
    HeatmapLayer.jsx       leaflet.heat canvas layer
    ForecastSlider.jsx     0-48h slider with play/pause and heatmap toggle
    RiskLegend.jsx, CheckpointPopup.jsx
  utils/                   risk colours/labels, formatting, truck position interpolation
```

## How the map stays fast
- **One heatmap request per trip.** The API returns risk scores for all 49 forecast hours, and
  `App` turns them into 49 ready-made point arrays once (`useMemo`). Moving the slider only swaps
  the array passed to the existing heat layer (`setLatLngs`), and leaflet.heat redraws on the next
  animation frame. No network calls and no layer re-creation while scrubbing.
- **Heat radius follows the zoom.** The blob size is computed from the backend's grid spacing in
  pixels, so the corridor looks continuous at every zoom level.
- **Canvas rendering** (`preferCanvas`) for the checkpoint markers; route geometry is simplified by the API.
- The selected route is drawn on top; clicking a route or a checkpoint selects it.

## Map details
- Checkpoint colour = risk level at the truck's ETA; the popup shows ETA, wind/gusts, rain, snow and the rule that triggered the level.
- The 🚚 marker shows where the truck will be (selected route) at the slider time, so you can see the weather it drives into.
- Heatmap colours use the same bands as the risk table (score 0-1, each quarter is one band).
- Basemap: OpenStreetMap tiles (greyed with CSS so the data stands out).
