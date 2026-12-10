import { memo, useEffect, useMemo } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import WeatherRasterLayer from './WeatherRasterLayer';
import CheckpointPopup from './CheckpointPopup';
import InsightsLayer from './InsightsLayer';
import { riskInfo, routeColor, routeLetter } from '../utils/risk';
import { formatDuration, formatTime } from '../utils/format';

const US_CENTER = [39.5, -98.35];

const endpointIcon = (text, modifier) =>
  L.divIcon({ className: `endpoint-icon ${modifier}`, html: `<span>${text}</span>`, iconSize: null, iconAnchor: [0, 0] });
const START_ICON = endpointIcon('Start', 'start');
const END_ICON = endpointIcon('End', 'end');
const TRUCK_ICON = L.divIcon({ className: 'truck-icon', html: '<span>🚚</span>', iconSize: [34, 34], iconAnchor: [17, 17] });

const EDGE_PADDING = 32;
const REFIT_SETTLE_MS = 180;

/** Space the forecast dock takes at the bottom of the map: 0 when it sits below the map (phones). */
function dockOverlap(map) {
  const dock = map.getContainer().parentElement?.querySelector('.map-overlay.bottom');
  if (!dock || getComputedStyle(dock).position !== 'absolute') return 0;
  return dock.getBoundingClientRect().height + 20;
}

function FitToRoutes({ plan }) {
  const map = useMap();
  useEffect(() => {
    if (!plan) return undefined;
    const bounds = L.latLngBounds(plan.routes.flatMap((route) => route.geometry));
    if (!bounds.isValid()) return undefined;

    const fit = () =>
      // Bottom padding keeps the routes clear of the forecast dock when it floats over the map.
      map.fitBounds(bounds, {
        paddingTopLeft: [EDGE_PADDING, EDGE_PADDING],
        paddingBottomRight: [EDGE_PADDING, EDGE_PADDING + dockOverlap(map)],
      });
    map.invalidateSize(); // the layout may have changed size (e.g. sidebar/dock) since the map was created
    fit();

    // Re-fit when the map changes size (window resize, device rotation) until the user moves the map.
    let userMoved = false;
    const container = map.getContainer();
    const markMoved = () => {
      userMoved = true;
    };
    // Wait until the size stops changing (e.g. the side panel finishing its slide) before re-fitting.
    let settleTimer;
    const refit = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        if (!userMoved) fit();
      }, REFIT_SETTLE_MS);
    };
    const userEvents = ['pointerdown', 'wheel', 'keydown'];
    userEvents.forEach((name) => container.addEventListener(name, markMoved, { passive: true }));
    map.on('resize', refit);
    return () => {
      clearTimeout(settleTimer);
      userEvents.forEach((name) => container.removeEventListener(name, markMoved));
      map.off('resize', refit);
    };
  }, [map, plan]);
  return null;
}

/**
 * Leaflet only listens to window resizes. This also catches the map's own box changing size,
 * e.g. when the side panel is collapsed, and keeps the tiles filling it during the animation.
 */
function TrackContainerSize() {
  const map = useMap();
  useEffect(() => {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    });
    observer.observe(map.getContainer());
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [map]);
  return null;
}

const RouteLayer = memo(function RouteLayer({ route, selected, onSelect }) {
  const color = routeColor(route.id);
  const { summary } = route;
  return (
    <>
      {selected && (
        <Polyline positions={route.geometry} pathOptions={{ color: '#ffffff', weight: 10, opacity: 0.95 }} interactive={false} />
      )}
      <Polyline
        positions={route.geometry}
        pathOptions={{ color, weight: selected ? 5 : 4, opacity: selected ? 1 : 0.6, dashArray: selected ? null : '7 7' }}
        eventHandlers={{ click: () => onSelect(route.id) }}
      >
        <Tooltip permanent direction="center" className={`route-label${selected ? ' selected' : ''}`} interactive>
          <span className="route-label-letter" style={{ background: color }}>{routeLetter(route.id)}</span>
          {formatDuration(summary.duration_minutes)}
          {route.recommended ? <span className="route-label-star">★</span> : null}
        </Tooltip>
      </Polyline>
      {route.checkpoints.map((checkpoint) => (
        <CircleMarker
          key={checkpoint.index}
          center={[checkpoint.lat, checkpoint.lng]}
          radius={selected ? 6 : 4}
          pathOptions={{
            color: selected ? '#ffffff' : color,
            weight: selected ? 2 : 1,
            fillColor: riskInfo(checkpoint.level).color,
            fillOpacity: selected ? 1 : 0.75,
          }}
          eventHandlers={{ click: () => onSelect(route.id) }}
        >
          {/* Details on hover (tap on touch screens); the heatmap readout hides meanwhile. */}
          <Tooltip direction="top" offset={[0, -8]} className="checkpoint-tooltip" opacity={1}>
            <CheckpointPopup routeId={route.id} checkpoint={checkpoint} />
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
});

export default function MapView({
  plan,
  selectedRouteId,
  onSelectRoute,
  heatmap,
  heatMetric,
  heatMode,
  cellHours,
  hour,
  showHeatmap,
  truck,
  truckTime,
  insights,
  focus,
}) {
  // Draw the selected route last so it sits on top. Remounting via `key` re-adds it above the others.
  const orderedRoutes = useMemo(() => {
    if (!plan) return [];
    return [...plan.routes].sort((a, b) => (a.id === selectedRouteId) - (b.id === selectedRouteId));
  }, [plan, selectedRouteId]);

  return (
    <MapContainer center={US_CENTER} zoom={4} preferCanvas className="map" worldCopyJump zoomControl={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ZoomControl />
      <TrackContainerSize />
      {heatmap && (
        <WeatherRasterLayer
          heatmap={heatmap}
          metric={heatMetric}
          hour={hour}
          mode={heatMode}
          cellHours={cellHours}
          visible={showHeatmap}
        />
      )}
      {orderedRoutes.map((route) => (
        <RouteLayer
          key={`${route.id}-${route.id === selectedRouteId}`}
          route={route}
          selected={route.id === selectedRouteId}
          onSelect={onSelectRoute}
        />
      ))}
      {insights && (
        <InsightsLayer route={insights.route} events={insights.events} stops={insights.stops} layers={insights.layers} />
      )}
      {plan && (
        <>
          <Marker position={[plan.origin.lat, plan.origin.lng]} icon={START_ICON}>
            <Tooltip direction="top" offset={[0, -24]}>{plan.origin.name}</Tooltip>
          </Marker>
          <Marker position={[plan.destination.lat, plan.destination.lng]} icon={END_ICON}>
            <Tooltip direction="top" offset={[0, -24]}>{plan.destination.name}</Tooltip>
          </Marker>
        </>
      )}
      {truck && (
        <Marker position={[truck.lat, truck.lng]} icon={TRUCK_ICON} zIndexOffset={1000}>
          <Tooltip direction="top" offset={[0, -14]}>
            {truck.status === 'arrived' ? 'Arrived' : `Truck position at ${formatTime(truckTime)}`}
          </Tooltip>
        </Marker>
      )}
      <FitToRoutes plan={plan} />
      <FlyToFocus focus={focus} />
    </MapContainer>
  );
}

const FOCUS_MIN_ZOOM = 10;

/** Centres the map on a point picked elsewhere (trip briefing, alert "Show on map"). */
function FlyToFocus({ focus }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    map.flyTo([focus.lat, focus.lng], Math.max(map.getZoom(), FOCUS_MIN_ZOOM), { duration: 0.8 });
  }, [map, focus]);
  return null;
}

function ZoomControl() {
  const map = useMap();
  useEffect(() => {
    const control = L.control.zoom({ position: 'topleft' });
    control.addTo(map);
    return () => control.remove();
  }, [map]);
  return null;
}
