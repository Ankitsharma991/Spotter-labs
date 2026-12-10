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

export const ROUTE_COLORS = ['#2563eb', '#0891b2', '#64748b'];

export const routeColor = (id) => ROUTE_COLORS[id % ROUTE_COLORS.length];
export const routeLetter = (id) => String.fromCharCode(65 + id);
export const routeLabel = (id) => `Route ${routeLetter(id)}`;
