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
  hooks/useRouteStops.js   stops along the selected route (loaded once per route)
  hooks/useTripAlerts.js   alerts when the simulated truck passes an event
  hooks/useDebouncedValue.js
  components/
    TripForm.jsx           inputs + client-side validation (same rules as the API)
    PlaceInput.jsx         place autocomplete (debounced, keyboard navigation)
    RouteList / RouteCard  recommendation, ranked routes, risk strip along each route (origin → destination)
    MapView.jsx            routes with labels, risk-coloured checkpoints with popups, start/end, truck marker
    WeatherRasterLayer.jsx canvas weather layer (Leaflet ImageOverlay with a <canvas>) + hover readout
    MapStateOverlay.jsx    full-map illustrated loading screen and error screens (no route, unknown place, offline)
    TripBriefing.jsx       checklist, "along the way" timeline, stop counts for the selected route
    InsightsLayer.jsx      traffic stretches and icons for alerts, breaks and stops (hover for details)
    LayerMenu.jsx          show/hide each kind of map information
    AlertToasts.jsx        simulation alerts (critical ones pause playback)
  utils/alertSound.js      alert chimes per severity (Web Audio API, no audio files); muted from the dock
    ForecastDock.jsx       heatmap on/off switch, 0-48h timeline, risk colour legend, truck status
    CheckpointLegend.jsx, CheckpointPopup.jsx, AppHeader.jsx, EmptyState.jsx
  utils/
    heatmapRaster.js       grid -> smooth image frames; colour scale tied to the risk table
    errors.js              turns API errors into kinds the UI handles (no-route, no-location, network, …)
    insights.js            layers, icons, and the trip event timeline (traffic, weather, breaks)
    trip.js                truck position and risk exposure per forecast hour
    risk.js, format.js     risk colours/labels, formatting
```

## Auto-planning
- Once the form is complete and valid, any change re-plans the trip automatically **800 ms after the
  last edit** (`AUTO_PLAN_DELAY_MS` in `TripForm.jsx`). Each edit restarts the timer, so a burst of
  edits sends one request.
- A request is sent only when the trip differs from the one already planned.
- Place fields count only once the user is done with them (suggestion picked or field left), so
  half-typed names like "Chi" never start a search. Pressing Enter or the button still plans at once.
- Inputs stay editable while a trip loads; a newer request cancels the older one (`AbortController`).

## Responsive layout
- **Desktop / landscape tablet:** sidebar and full-height map, with the forecast dock floating over the map.
- **Full-screen map:** in the side-by-side layout, the tab on the map's left edge collapses the side
  panel (like Google Maps). The map grows to full width and re-centres the routes, and the choice is
  remembered between visits. "Change start or destination" on an error screen re-opens the panel.
- **Phones and portrait tablets:** one scrolling page with the map, then the dock below it (not
  covering the map), then the form and routes.
- **Phones in landscape:** side by side with a compact header and dock.
- The dock adapts to its own width (CSS container queries), and the map re-fits the routes when the
  screen size changes, until the user pans or zooms.

## Loading and error states
- Every new search clears the previous result first, so a failed search never leaves old routes on the map.
- While a trip loads, an illustrated screen covers the map (a truck driving between pins under passing
  weather, with captions for each step), so a half-loaded map is never shown.
- Failures are handled by kind, using the API's error codes:
  - `no_route_found`: "No truck route from A to B", with a button that jumps to the start field.
  - `location_not_found`: names the place that could not be found.
  - Network failures, rate limits (429) and server errors: "Try again" re-runs the same request.
  - Form validation errors only show the banner in the sidebar.
- Animations stop when the OS "reduce motion" setting is on.

## How the map stays fast
- **One heatmap request per trip.** The API returns all 49 forecast hours (risk score plus raw
  wind, rain and snow) along with the grid layout.
- **Frames drawn once.** `WeatherRasterLayer` draws every hour once per layer (`useMemo`): the
  grid is upsampled 4x with bilinear interpolation, and rows are spaced for Web Mercator. Moving
  the slider is a single `putImageData` into the canvas, with no network calls, no image decoding
  and no layer re-creation. Measured: each slider step draws within one frame (60 fps).
- **Positioning and zoom handled by Leaflet.** The canvas sits in a Leaflet `ImageOverlay` over the
  corridor bounds, so panning and zoom animation work for free. It lives in its own pane with
  `mix-blend-mode: multiply`, so roads and labels show through the colour.
- **Canvas rendering** (`preferCanvas`) for the checkpoint markers; route geometry is simplified by the API.
- The selected route is drawn on top; clicking a route or a checkpoint selects it.

## Map details
- Checkpoint colour = risk level at the truck's ETA; the popup shows ETA, wind/gusts, rain, snow and the rule that triggered the level.
- The 🚚 marker shows where the truck will be (selected route) at the slider time, so you can see the weather it drives into.
- The heatmap shows the risk level with the same colours as the checkpoints. The only control is
  the on/off switch; hover the map to read the actual wind, rain and snow values.
- By default each area is coloured for the hour the truck passes it, so it matches the checkpoints.
  Moving the slider (or pressing play) shows the whole corridor at that hour instead, and the
  "Match checkpoints" link under the legend switches back.
- The slider track shows the risk the truck meets at each hour on the selected route.
- Basemap: OpenStreetMap tiles (greyed with CSS so the data stands out).
