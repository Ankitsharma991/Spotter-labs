import { memo } from 'react';
import { Marker, Polyline, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import { layerInfo, SEVERITY, STOP_LABEL, stopColor, TRAFFIC_COLOR } from '../utils/insights';
import { formatTime } from '../utils/format';

const iconCache = new Map();
/** Round map icon with an emoji; cached so markers don't rebuild their DOM on every render. */
function pinIcon(emoji, color, size) {
  const key = `${emoji}|${color}|${size}`;
  if (!iconCache.has(key)) {
    iconCache.set(
      key,
      L.divIcon({
        className: 'insight-icon',
        html: `<span style="--ring:${color};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px">${emoji}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      }),
    );
  }
  return iconCache.get(key);
}

const miles = (value) => `mile ${Math.round(value).toLocaleString()}`;

function EventCard({ event }) {
  return (
    <div className="insight-card">
      <div className="insight-card-title">
        <span aria-hidden="true">{event.icon}</span> {event.title}
        <span className="insight-pill" style={{ background: SEVERITY[event.severity].color }}>
          {SEVERITY[event.severity].label}
        </span>
      </div>
      <div className="insight-card-meta">
        {miles(event.mile)} · {formatTime(event.eta)}
      </div>
      {event.detail && <div className="insight-card-detail">{event.detail}</div>}
      {event.advice && <div className="insight-card-advice">{event.advice}</div>}
    </div>
  );
}

function StopCard({ stop }) {
  const power = Math.max(0, ...stop.connectors.map((connector) => connector.power_kw ?? 0));
  return (
    <div className="insight-card">
      <div className="insight-card-title">
        <span aria-hidden="true">{layerInfo(stop.kind)?.icon}</span> {stop.name}
      </div>
      <div className="insight-card-meta">
        {STOP_LABEL[stop.kind]}
        {stop.brand && stop.brand !== stop.name ? ` · ${stop.brand}` : ''}
      </div>
      <div className="insight-card-detail">
        {miles(stop.mile)} · reached around {formatTime(stop.eta)}
        <br />
        {stop.detour_minutes > 0 ? `+${stop.detour_minutes} min detour (${stop.detour_miles} mi)` : 'Right on the route'}
      </div>
      {stop.kind === 'ev' && stop.connectors.length > 0 && (
        <div className="insight-card-detail">
          {stop.connectors.length} connector{stop.connectors.length > 1 ? 's' : ''}
          {power > 0 ? ` · up to ${power} kW` : ''}
        </div>
      )}
      {stop.address && <div className="insight-card-address">{stop.address}</div>}
    </div>
  );
}

/** Traffic stretches, alert icons and stops for the selected route. */
function InsightsLayer({ route, events, stops, layers }) {
  if (!route) return null;
  return (
    <>
      {layers.traffic &&
        route.traffic?.events.map((event) => (
          <Polyline
            key={`path-${event.id}`}
            positions={event.path}
            pathOptions={{
              color: TRAFFIC_COLOR[event.kind],
              weight: 7,
              opacity: 0.95,
              lineCap: 'butt',
              dashArray: event.kind === 'road_work' || event.kind === 'closure' ? '8 6' : null,
            }}
            interactive={false}
          />
        ))}

      {stops
        .filter((stop) => layers[stop.kind])
        .map((stop) => (
          <Marker key={stop.id} position={[stop.lat, stop.lng]} icon={pinIcon(layerInfo(stop.kind).icon, stopColor(stop.kind), 24)}>
            <Tooltip direction="top" offset={[0, -12]} className="insight-tooltip" opacity={1}>
              <StopCard stop={stop} />
            </Tooltip>
          </Marker>
        ))}

      {events
        .filter((event) => layers[event.layer])
        .map((event) => (
          <Marker
            key={event.id}
            position={[event.lat, event.lng]}
            icon={pinIcon(event.icon, event.color ?? SEVERITY[event.severity].color, 30)}
            zIndexOffset={event.severity === 'critical' ? 800 : 500}
          >
            <Tooltip direction="top" offset={[0, -15]} className="insight-tooltip" opacity={1}>
              <EventCard event={event} />
            </Tooltip>
          </Marker>
        ))}
    </>
  );
}

export default memo(InsightsLayer);
