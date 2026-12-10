/** Map layers, icons and the trip event timeline (traffic, weather alerts, required breaks). */

export const LAYERS = [
  { key: 'traffic', label: 'Traffic', icon: '🚦' },
  { key: 'weather', label: 'Weather alerts', icon: '⚠️' },
  { key: 'breaks', label: 'Required breaks', icon: '☕' },
  { key: 'truck_stop', label: 'Truck stops', icon: '🚛' },
  { key: 'fuel', label: 'Fuel', icon: '⛽' },
  { key: 'rest_area', label: 'Rest areas', icon: '🅿️' },
  { key: 'ev', label: 'EV charging', icon: '🔌' },
];
export const DEFAULT_LAYERS = Object.fromEntries(LAYERS.map((layer) => [layer.key, true]));
export const STOP_KINDS = ['truck_stop', 'fuel', 'rest_area', 'ev'];
export const layerInfo = (key) => LAYERS.find((layer) => layer.key === key);

export const SEVERITY = {
  critical: { label: 'Critical', color: '#dc2626' },
  warning: { label: 'Warning', color: '#ea580c' },
  info: { label: 'Info', color: '#2563eb' },
};
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

const TRAFFIC_ICON = { closure: '⛔', accident: '💥', road_work: '🚧', hazard: '⚠️', jam: '🚗', other: '🚦' };
export const TRAFFIC_COLOR = {
  closure: '#7f1d1d',
  accident: '#dc2626',
  hazard: '#ea580c',
  road_work: '#d97706',
  jam: '#ef4444',
  other: '#f59e0b',
};
const HAZARD_ICON = { wind: '🌬️', rain: '🌧️', snow: '❄️' };
const BREAK_ICON = { break: '☕', rest: '🛏️' };

const STOP_COLOR = { truck_stop: '#0f766e', fuel: '#0369a1', rest_area: '#4d7c0f', ev: '#7c3aed' };
export const stopColor = (kind) => STOP_COLOR[kind] ?? '#475569';

// A required break looks for a truck stop or rest area up to this many miles before it.
const BREAK_STOP_WINDOW_MILES = 60;

function trafficDetail(event) {
  const parts = [];
  if (event.length_miles >= 0.1) parts.push(`${event.length_miles} mi`);
  if (event.delay_minutes > 0) parts.push(`+${event.delay_minutes} min delay`);
  if (event.speed_mph) parts.push(`${event.speed_mph} mph`);
  return parts.join(' · ');
}

function weatherDetail(warning) {
  const parts = [`${warning.length_miles} mi`];
  if (warning.hazards.includes('wind')) parts.push(`wind up to ${Math.round(warning.max_wind_mph)} mph`);
  if (warning.hazards.includes('rain')) parts.push(`rain ${warning.max_rain_in_hr.toFixed(2)} in/hr`);
  if (warning.hazards.includes('snow')) parts.push(`snow ${warning.max_snow_in_hr.toFixed(1)} in/hr`);
  return parts.join(' · ');
}

/** Truck stop (preferred) or rest area just before the break point. */
export function stopForBreak(breakEvent, stops) {
  const candidates = (stops ?? []).filter(
    (stop) =>
      (stop.kind === 'truck_stop' || stop.kind === 'rest_area') &&
      stop.mile <= breakEvent.mile + 5 &&
      stop.mile >= breakEvent.mile - BREAK_STOP_WINDOW_MILES,
  );
  candidates.sort((a, b) => (a.kind === 'truck_stop') - (b.kind === 'truck_stop') || a.mile - b.mile);
  return candidates.at(-1) ?? null;
}

/** Everything the driver meets along the route, in the order they meet it. */
export function buildTripEvents(route, stops) {
  if (!route) return [];
  const events = [];
  for (const event of route.traffic?.events ?? []) {
    events.push({
      id: event.id,
      layer: 'traffic',
      kind: event.kind,
      icon: TRAFFIC_ICON[event.kind] ?? '🚦',
      color: TRAFFIC_COLOR[event.kind],
      severity: event.severity,
      title: event.title,
      detail: trafficDetail(event),
      advice: event.advice,
      mile: event.start_mile,
      eta: Date.parse(event.eta),
      lat: event.lat,
      lng: event.lng,
    });
  }
  for (const warning of route.briefing?.weather_warnings ?? []) {
    events.push({
      id: warning.id,
      layer: 'weather',
      kind: warning.hazard,
      icon: HAZARD_ICON[warning.hazard] ?? '⚠️',
      color: SEVERITY[warning.severity].color,
      severity: warning.severity,
      title: warning.title,
      detail: weatherDetail(warning),
      advice: warning.advice,
      mile: warning.start_mile,
      eta: Date.parse(warning.eta),
      lat: warning.lat,
      lng: warning.lng,
    });
  }
  for (const item of route.briefing?.rest_breaks ?? []) {
    const stop = stopForBreak(item, stops);
    events.push({
      id: item.id,
      layer: 'breaks',
      kind: item.kind,
      icon: BREAK_ICON[item.kind],
      color: '#7c3aed',
      severity: item.severity,
      title: item.title,
      detail: stop
        ? `Suggested: ${stop.name} at mile ${Math.round(stop.mile)}${stop.detour_minutes ? ` (+${stop.detour_minutes} min detour)` : ''}`
        : `After ${item.after_drive_hours} h of driving`,
      advice: item.advice,
      mile: item.mile,
      eta: Date.parse(item.eta),
      lat: item.lat,
      lng: item.lng,
    });
  }
  return events.sort((a, b) => a.eta - b.eta || SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export const bySeverity = (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];

export const STOP_LABEL = { truck_stop: 'Truck stop', fuel: 'Fuel station', rest_area: 'Rest area', ev: 'EV charging' };
