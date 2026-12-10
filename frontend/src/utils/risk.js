export const RISK_LEVELS = [
  { key: 'low', label: 'Low', color: '#16a34a' },
  { key: 'moderate', label: 'Moderate', color: '#eab308' },
  { key: 'high', label: 'High', color: '#f97316' },
  { key: 'severe', label: 'Severe', color: '#dc2626' },
  { key: 'no_travel', label: 'No Travel', color: '#7e22ce' },
];

const UNKNOWN_RISK = { key: 'unknown', label: 'No forecast', color: '#94a3b8' };
const RISK_BY_KEY = Object.fromEntries(RISK_LEVELS.map((level) => [level.key, level]));

export const riskInfo = (key) => RISK_BY_KEY[key] || UNKNOWN_RISK;

// Heatmap colours: the API score is 0..1 where each quarter is one risk band
// (0-0.25 Low, 0.25-0.5 Moderate, ...), so stops sit in the middle of each band.
export const HEAT_GRADIENT = {
  0.12: RISK_LEVELS[0].color,
  0.375: RISK_LEVELS[1].color,
  0.625: RISK_LEVELS[2].color,
  0.875: RISK_LEVELS[3].color,
  1.0: RISK_LEVELS[4].color,
};

// Calm weather still gets a faint tint so the corridor stays visible.
export const MIN_HEAT_INTENSITY = 0.12;

export const ROUTE_COLORS = ['#2563eb', '#0e7490', '#475569'];

export const routeColor = (id) => ROUTE_COLORS[id % ROUTE_COLORS.length];
export const routeLabel = (id) => `Route ${String.fromCharCode(65 + id)}`;
