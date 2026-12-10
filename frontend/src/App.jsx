import { useCallback, useEffect, useMemo, useState } from 'react';
import TripForm from './components/TripForm';
import RouteList from './components/RouteList';
import MapView from './components/MapView';
import ForecastSlider from './components/ForecastSlider';
import RiskLegend from './components/RiskLegend';
import { useTripPlanner } from './hooks/useTripPlanner';
import { MIN_HEAT_INTENSITY } from './utils/risk';
import { truckPositionAt } from './utils/trip';

const PLAY_STEP_MS = 600;

export default function App() {
  const { plan, heatmap, status, heatmapStatus, error, planTrip } = useTripPlanner();
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  // Forecast slider position per route: a route seen for the first time starts at hour 0,
  // and going back to a route restores the hour it was left at.
  const [hourByRoute, setHourByRoute] = useState({});
  const [playing, setPlaying] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);

  // Until the user picks a route, the recommended one is selected.
  const activeRouteId = selectedRouteId ?? plan?.recommended_route_id ?? null;
  const hour = hourByRoute[activeRouteId] ?? 0;

  const setHour = useCallback(
    (valueOrUpdater) =>
      setHourByRoute((previous) => {
        const current = previous[activeRouteId] ?? 0;
        const next = typeof valueOrUpdater === 'function' ? valueOrUpdater(current) : valueOrUpdater;
        return { ...previous, [activeRouteId]: next };
      }),
    [activeRouteId],
  );

  const selectRoute = (routeId) => {
    if (routeId === activeRouteId) return;
    setPlaying(false); // the animation belongs to the route that was playing
    setSelectedRouteId(routeId);
  };

  const handlePlanTrip = (request) => {
    setSelectedRouteId(null);
    setHourByRoute({});
    setPlaying(false);
    planTrip(request);
  };

  // Precompute heat points for every hour once, so moving the slider is just an array lookup.
  const heatFrames = useMemo(() => {
    if (!heatmap) return null;
    return heatmap.scores.map((hourScores) =>
      heatmap.points.flatMap(([lat, lng], i) =>
        hourScores[i] === null ? [] : [[lat, lng, Math.max(hourScores[i], MIN_HEAT_INTENSITY)]],
      ),
    );
  }, [heatmap]);

  const lastHour = heatFrames ? heatFrames.length - 1 : 0;
  // The animation stops by itself at the last forecast hour.
  const isPlaying = playing && heatFrames !== null && hour < lastHour;

  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = setInterval(() => setHour((current) => Math.min(current + 1, lastHour)), PLAY_STEP_MS);
    return () => clearInterval(timer);
  }, [isPlaying, lastHour, setHour]);

  const togglePlay = () => {
    if (isPlaying) {
      setPlaying(false);
      return;
    }
    if (hour >= lastHour) setHour(0);
    setPlaying(true);
  };

  const sliderTime = heatmap?.times[hour];
  const selectedRoute = plan?.routes.find((route) => route.id === activeRouteId);
  const truck = useMemo(
    () => (selectedRoute && sliderTime ? truckPositionAt(selectedRoute.checkpoints, sliderTime) : null),
    [selectedRoute, sliderTime],
  );

  const loading = status === 'loading';

  return (
    <div className="app">
      <header className="app-header">
        <h1>Weather-Aware Truck Routing</h1>
        <p>Compare truck routes by forecast weather risk along the way, adjusted for your load.</p>
      </header>

      <main className="layout">
        <aside className="sidebar">
          <TripForm onSubmit={handlePlanTrip} loading={loading} />
          {error && <div className="error-banner" role="alert">{error}</div>}
          {plan && !loading && (
            <RouteList plan={plan} selectedRouteId={activeRouteId} onSelect={selectRoute} />
          )}
          {!plan && !loading && !error && (
            <p className="muted empty-state">
              Enter a trip to compare 3 truck routes. Weather is checked at each checkpoint for the time the truck
              is expected to get there.
            </p>
          )}
        </aside>

        <section className="map-panel">
          <MapView
            plan={plan}
            selectedRouteId={activeRouteId}
            onSelectRoute={selectRoute}
            heatPoints={heatFrames?.[hour]}
            heatStepMiles={heatmap?.step_miles}
            showHeatmap={showHeatmap}
            truck={truck}
            truckTime={sliderTime}
          />
          <div className="map-overlay top-right">
            <RiskLegend />
          </div>
          {plan && (
            <div className="map-overlay bottom">
              <ForecastSlider
                times={heatmap?.times}
                hour={hour}
                onChange={(value) => {
                  setPlaying(false);
                  setHour(value);
                }}
                playing={isPlaying}
                onTogglePlay={togglePlay}
                showHeatmap={showHeatmap}
                onToggleHeatmap={setShowHeatmap}
                status={heatmapStatus}
              />
            </div>
          )}
          {loading && (
            <div className="map-loading" role="status">
              <div className="spinner" />
              Finding routes and checking the weather…
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
