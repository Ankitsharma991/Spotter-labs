import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from './components/AppHeader';
import TripForm from './components/TripForm';
import RouteList from './components/RouteList';
import EmptyState, { LoadingCards } from './components/EmptyState';
import MapView from './components/MapView';
import ForecastDock from './components/ForecastDock';
import CheckpointLegend from './components/CheckpointLegend';
import MapStateOverlay from './components/MapStateOverlay';
import LayerMenu from './components/LayerMenu';
import TripBriefing from './components/TripBriefing';
import AlertToasts from './components/AlertToasts';
import { useTripPlanner } from './hooks/useTripPlanner';
import { useSidebar } from './hooks/useSidebar';
import { useRouteStops } from './hooks/useRouteStops';
import { useTripAlerts } from './hooks/useTripAlerts';
import { useMediaQuery } from './hooks/useMediaQuery';
import { buildTripEvents, DEFAULT_LAYERS, STOP_KINDS } from './utils/insights';
import { playAlertSound, unlockAlertSound } from './utils/alertSound';
import { focusTripForm } from './utils/focus';
import { etaHourByCell, HEAT_METRICS } from './utils/heatmapRaster';
import { exposureByHour, truckStateAt } from './utils/trip';

const PLAY_STEP_MS = 500;
// After an alert appears during playback, the truck waits this long before moving on,
// so the driver has time to read it.
const ALERT_HOLD_MS = 1500;
const SOUND_STORAGE_KEY = 'spotter:alert-sound';

function readSoundSetting() {
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export default function App() {
  const { plan, heatmap, status, heatmapStatus, error, request, planTrip, retryPlan, retryHeatmap } = useTripPlanner();
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  // Forecast slider position per route: a route seen for the first time starts at hour 0,
  // and going back to a route restores the hour it was left at.
  const [hourByRoute, setHourByRoute] = useState({});
  const [playing, setPlaying] = useState(false);
  const [holdUntil, setHoldUntil] = useState(0); // playback waits until this time (ms) after an alert
  const [showHeatmap, setShowHeatmap] = useState(true);
  // 'eta': heatmap shows each area when the truck passes it (matches checkpoint colours).
  // 'hour': heatmap shows the whole corridor at the slider's forecast hour.
  const [heatMode, setHeatMode] = useState('eta');
  const sidebar = useSidebar();
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [focus, setFocus] = useState(null);
  const [soundOn, setSoundOn] = useState(readSoundSetting);

  useEffect(() => {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, soundOn ? 'on' : 'off');
    } catch {
      // storage blocked: the setting just won't be remembered
    }
  }, [soundOn]);

  // Browsers only allow sound after a user gesture: unlock audio on the first click or key press.
  useEffect(() => {
    const unlock = () => unlockAlertSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const toggleSound = useCallback(() => {
    if (!soundOn) {
      unlockAlertSound();
      playAlertSound('info'); // preview, so the user hears what alerts sound like
    }
    setSoundOn(!soundOn);
  }, [soundOn]);
  const wideScreen = useMediaQuery('(min-width: 1100px) and (min-height: 700px)');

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
    // One step at a time: normally every PLAY_STEP_MS, but held after an alert (see holdUntil).
    const delay = Math.max(PLAY_STEP_MS, holdUntil - Date.now());
    const timer = setTimeout(() => setHour((current) => Math.min(current + 1, lastHour)), delay);
    return () => clearTimeout(timer);
  }, [isPlaying, hour, holdUntil, lastHour, setHour]);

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

  const routeStops = useRouteStops(plan, activeRouteId);
  const events = useMemo(() => buildTripEvents(selectedRoute, routeStops.stops), [selectedRoute, routeStops.stops]);
  const layerCounts = useMemo(() => {
    const counts = {
      traffic: selectedRoute?.traffic?.events.length ?? 0,
      weather: selectedRoute?.briefing?.weather_warnings.length ?? 0,
      breaks: selectedRoute?.briefing?.rest_breaks.length ?? 0,
    };
    if (routeStops.status === 'success') {
      for (const kind of STOP_KINDS) counts[kind] = routeStops.stops.filter((stop) => stop.kind === kind).length;
    }
    return counts;
  }, [selectedRoute, routeStops.stops, routeStops.status]);
  const insights = useMemo(
    () => (selectedRoute ? { route: selectedRoute, events, stops: routeStops.stops, layers } : null),
    [selectedRoute, events, routeStops.stops, layers],
  );

  // Simulation alerts: announce events as the truck's time passes them; critical ones pause playback.
  const truckTimeMs = sliderTime ? Date.parse(sliderTime) : null;
  const alerts = useTripAlerts(events, truckTimeMs, activeRouteId, (severity) => {
    if (severity === 'critical') setPlaying(false);
    else setHoldUntil(Date.now() + ALERT_HOLD_MS);
    if (soundOn) playAlertSound(severity);
  });

  const focusOn = useCallback(
    (point) => {
      setFocus({ lat: point.lat, lng: point.lng, at: Date.now() });
      // In the stacked (phone) layout the map is above the panel: bring it into view.
      if (!sidebar.canCollapse) document.querySelector('.map-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [sidebar.canCollapse],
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
          {plan && !loading && (
            <TripBriefing
              route={selectedRoute}
              events={events}
              stops={routeStops.stops}
              stopsStatus={routeStops.status}
              stopsUnavailable={routeStops.unavailable}
              onRetryStops={routeStops.retry}
              onFocus={focusOn}
            />
          )}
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
            insights={mapBlocked ? null : insights}
            focus={focus}
          />
          {plan && !mapBlocked && (
            <div className="map-overlay top-right">
              <CheckpointLegend />
              <LayerMenu
                key={wideScreen ? 'wide' : 'narrow'}
                layers={layers}
                onChange={setLayers}
                counts={layerCounts}
                stopsStatus={routeStops.status}
                defaultOpen={wideScreen}
              />
            </div>
          )}
          {plan && !mapBlocked && <AlertToasts toasts={alerts.toasts} onDismiss={alerts.dismiss} onShow={focusOn} />}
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
                soundOn={soundOn}
                onToggleSound={toggleSound}
              />
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
