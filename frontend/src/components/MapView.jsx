import { useEffect, useMemo } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import HeatmapLayer from './HeatmapLayer';
import CheckpointPopup from './CheckpointPopup';
import { riskInfo, routeColor, routeLabel } from '../utils/risk';
import { formatDuration, formatTime } from '../utils/format';

const US_CENTER = [39.5, -98.35];

const endpointIcon = (text) =>
  L.divIcon({ className: 'endpoint-icon', html: `<span>${text}</span>`, iconSize: null, iconAnchor: [0, 0] });
const START_ICON = endpointIcon('Start');
const END_ICON = endpointIcon('End');
const TRUCK_ICON = L.divIcon({ className: 'truck-icon', html: '<span>🚚</span>', iconSize: [30, 30], iconAnchor: [15, 15] });

function FitToRoutes({ plan }) {
  const map = useMap();
  useEffect(() => {
    if (!plan) return;
    const bounds = L.latLngBounds(plan.routes.flatMap((route) => route.geometry));
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40] });
  }, [map, plan]);
  return null;
}

function RouteLayer({ route, selected, onSelect }) {
  const color = routeColor(route.id);
  const { summary } = route;
  return (
    <>
      {selected && (
        <Polyline positions={route.geometry} pathOptions={{ color: '#ffffff', weight: 9, opacity: 0.9 }} interactive={false} />
      )}
      <Polyline
        positions={route.geometry}
        pathOptions={{ color, weight: selected ? 5 : 4, opacity: selected ? 1 : 0.55, dashArray: selected ? null : '8 6' }}
        eventHandlers={{ click: () => onSelect(route.id) }}
      >
        <Tooltip sticky>
          <strong>{routeLabel(route.id)}</strong>
          {route.recommended ? ' ★ Recommended' : ''}
          <br />
          {formatDuration(summary.duration_minutes)} · {Math.round(summary.distance_miles)} mi
          <br />
          Severe {summary.severe_miles} mi · High {summary.high_miles} mi · Avg risk {summary.avg_risk.toFixed(2)}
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
            fillOpacity: selected ? 1 : 0.7,
          }}
          eventHandlers={{ click: () => onSelect(route.id) }}
        >
          <Popup>
            <CheckpointPopup routeId={route.id} checkpoint={checkpoint} />
          </Popup>
        </CircleMarker>
      ))}
    </>
  );
}

export default function MapView({ plan, selectedRouteId, onSelectRoute, heatPoints, heatStepMiles, showHeatmap, truck, truckTime }) {
  // Draw the selected route last so it sits on top. Remounting via `key` re-adds it above the others.
  const orderedRoutes = useMemo(() => {
    if (!plan) return [];
    return [...plan.routes].sort((a, b) => (a.id === selectedRouteId) - (b.id === selectedRouteId));
  }, [plan, selectedRouteId]);

  return (
    <MapContainer center={US_CENTER} zoom={4} preferCanvas className="map" worldCopyJump>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {heatPoints && <HeatmapLayer points={heatPoints} stepMiles={heatStepMiles} visible={showHeatmap} />}
      {orderedRoutes.map((route) => (
        <RouteLayer
          key={`${route.id}-${route.id === selectedRouteId}`}
          route={route}
          selected={route.id === selectedRouteId}
          onSelect={onSelectRoute}
        />
      ))}
      {plan && (
        <>
          <Marker position={[plan.origin.lat, plan.origin.lng]} icon={START_ICON}>
            <Tooltip direction="top">{plan.origin.name}</Tooltip>
          </Marker>
          <Marker position={[plan.destination.lat, plan.destination.lng]} icon={END_ICON}>
            <Tooltip direction="top">{plan.destination.name}</Tooltip>
          </Marker>
        </>
      )}
      {truck && (
        <Marker position={[truck.lat, truck.lng]} icon={TRUCK_ICON} zIndexOffset={1000}>
          <Tooltip direction="top" offset={[0, -12]}>
            {truck.status === 'arrived' ? 'Arrived' : `Truck position at ${formatTime(truckTime)}`}
          </Tooltip>
        </Marker>
      )}
      <FitToRoutes plan={plan} />
    </MapContainer>
  );
}
