import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from './components/AppHeader';
import TripForm from './components/TripForm';
import RouteList from './components/RouteList';
import EmptyState, { LoadingCards } from './components/EmptyState';
import MapView from './components/MapView';
import ForecastDock from './components/ForecastDock';
import CheckpointLegend from './components/CheckpointLegend';
import MapStateOverlay from './components/MapStateOverlay';
import { useTripPlanner } from './hooks/useTripPlanner';
import { useSidebar } from './hooks/useSidebar';
import { focusTripForm } from './utils/focus';
import { etaHourByCell, HEAT_METRICS } from './utils/heatmapRaster';
import { exposureByHour, truckStateAt } from './utils/trip';

const PLAY_STEP_MS = 500;

export default function App() {
  const { plan, heatmap, status, heatmapStatus, error, request, planTrip, retryPlan, retryHeatmap } = useTripPlanner();
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  // Forecast slider position per route: a route seen for the first time starts at hour 0,
  // and going back to a route restores the hour it was left at.
  const [hourByRoute, setHourByRoute] = useState({});
  const [playing, setPlaying] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);
  // 'eta': heatmap shows each area when the truck passes it (matches checkpoint colours).
  // 'hour': heatmap shows the whole corridor at the slider's forecast hour.
  const [heatMode, setHeatMode] = useState('eta');
  const sidebar = useSidebar();

  // "Edit trip" from the map: bring the panel back first, then focus the form once it is visible.
  const editTrip = useCallback(() => {
    sidebar.expand();
    requestAnimationFrame(() => requestAnimationFrame(focusTripForm));
  }, [sidebar]);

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

  const selectRoute = useCallback(
    (routeId) => {
      if (routeId === activeRouteId) return;
      setPlaying(false); // the animation belongs to the route that was playing
      setSelectedRouteId(routeId);
    },
    [activeRouteId],
  );

  const handlePlanTrip = (request) => {
    setSelectedRouteId(null);
    setHourByRoute({});
    setPlaying(false);
    setHeatMode('eta');
    planTrip(request);
  };

  const lastHour = heatmap ? heatmap.times.length - 1 : 0;
  // The animation stops by itself at the last forecast hour.
  const isPlaying = playing && heatmap !== null && hour < lastHour;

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
    setHeatMode('hour'); // animating the forecast means watching the corridor change hour by hour
    setPlaying(true);
  };

  const selectedRoute = plan?.routes.find((route) => route.id === activeRouteId);
  const sliderTime = heatmap?.times[hour];
  const truck = useMemo(
    () => (selectedRoute && sliderTime ? truckStateAt(selectedRoute.checkpoints, sliderTime) : null),
    [selectedRoute, sliderTime],
  );
  const exposure = useMemo(
    () => (selectedRoute && heatmap ? exposureByHour(selectedRoute.checkpoints, heatmap.times) : []),
    [selectedRoute, heatmap],
  );

  const cellHours = useMemo(() => (heatmap && plan ? etaHourByCell(heatmap, plan.routes) : null), [heatmap, plan]);

  const loading = status === 'loading';
  // Plan-level failures get the full-map illustrated screen; form validation errors only the banner.
  const mapBlocked = loading || (error !== null && error.kind !== 'invalid');

  return (
    <div className="app">
      <AppHeader />

      <main className={`layout${sidebar.collapsed ? ' sidebar-collapsed' : ''}`}>
        <aside id="trip-panel" className="sidebar" inert={sidebar.collapsed} aria-label="Trip planner and routes">
          <section className="panel">
            <h2 className="panel-title">Plan a trip</h2>
            <TripForm onSubmit={handlePlanTrip} loading={loading} />
          </section>
          {error && (
            <div className="error-banner" role={error.kind === 'invalid' ? 'alert' : undefined}>
              <strong>Couldn't plan this trip.</strong> {error.message}
            </div>
          )}
          {loading && <LoadingCards />}
          {plan && !loading && <RouteList plan={plan} selectedRouteId={activeRouteId} onSelect={selectRoute} />}
          {!plan && !loading && <EmptyState />}
        </aside>

        <section className="map-panel" aria-busy={loading}>
          {sidebar.canCollapse && (
            <button
              type="button"
              className="sidebar-toggle"
              onClick={sidebar.toggle}
              aria-controls="trip-panel"
              aria-expanded={!sidebar.collapsed}
              aria-label={sidebar.collapsed ? 'Show side panel' : 'Collapse side panel'}
              title={sidebar.collapsed ? 'Show side panel' : 'Collapse side panel'}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10 3 5 8l5 5" />
              </svg>
            </button>
          )}
          <MapView
            plan={plan}
            selectedRouteId={activeRouteId}
            onSelectRoute={selectRoute}
            heatmap={heatmap}
            heatMetric={HEAT_METRICS.risk}
            heatMode={heatMode}
            cellHours={cellHours}
            hour={hour}
            showHeatmap={showHeatmap}
            truck={truck}
            truckTime={sliderTime}
          />
          {plan && !mapBlocked && (
            <div className="map-overlay top-right">
              <CheckpointLegend />
            </div>
          )}
          <MapStateOverlay loading={loading} error={error} request={request} onRetry={retryPlan} onEditTrip={editTrip} />
          {plan && !mapBlocked && (
            <div className="map-overlay bottom">
              <ForecastDock
                heatmap={heatmap}
                status={heatmapStatus}
                onRetry={retryHeatmap}
                hour={hour}
                onHourChange={(value) => {
                  setPlaying(false);
                  setHeatMode('hour'); // scrubbing the slider means "show me the corridor at this hour"
                  setHour(value);
                }}
                heatMode={heatMode}
                onHeatModeChange={(mode) => {
                  if (mode === 'eta') setPlaying(false);
                  setHeatMode(mode);
                }}
                playing={isPlaying}
                onTogglePlay={togglePlay}
                showHeatmap={showHeatmap}
                onToggleHeatmap={setShowHeatmap}
                routeId={activeRouteId}
                exposure={exposure}
                truck={truck}
              />
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
