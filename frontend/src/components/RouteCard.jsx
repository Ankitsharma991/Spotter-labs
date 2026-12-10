import { RISK_LEVELS, riskInfo, routeColor, routeLabel } from '../utils/risk';
import { formatDateTime, formatDuration, formatMiles } from '../utils/format';

/** Stacked bar showing how many miles of the route fall in each risk level. */
function RiskBar({ summary }) {
  const total = summary.distance_miles || 1;
  const segments = [
    ...RISK_LEVELS.map((level) => ({ ...level, miles: summary.miles_by_level[level.key] || 0 })),
    { key: 'unknown', label: 'No forecast', color: riskInfo('unknown').color, miles: summary.unknown_miles },
  ].filter((segment) => segment.miles > 0);

  return (
    <div className="risk-bar" aria-label="Miles by risk level">
      {segments.map((segment) => (
        <span
          key={segment.key}
          style={{ width: `${(segment.miles / total) * 100}%`, background: segment.color }}
          title={`${segment.label}: ${formatMiles(segment.miles)}`}
        />
      ))}
    </div>
  );
}

export default function RouteCard({ route, selected, onSelect }) {
  const { summary } = route;
  const maxRisk = riskInfo(summary.max_level);

  return (
    <button
      type="button"
      className={`route-card${selected ? ' selected' : ''}`}
      style={{ '--route-color': routeColor(route.id) }}
      onClick={() => onSelect(route.id)}
      aria-pressed={selected}
    >
      <div className="route-card-header">
        <span className="route-swatch" />
        <strong>{routeLabel(route.id)}</strong>
        {route.recommended && <span className="badge recommended">★ Recommended</span>}
        {summary.no_travel_miles > 0 && <span className="badge danger">No Travel</span>}
        <span className="rank">#{route.rank}</span>
      </div>

      <div className="route-stats">
        <div>
          <span className="stat-value">{formatDuration(summary.duration_minutes)}</span>
          <span className="stat-label">Drive time</span>
        </div>
        <div>
          <span className="stat-value">{formatMiles(summary.distance_miles)}</span>
          <span className="stat-label">Distance</span>
        </div>
        <div>
          <span className="stat-value">{formatDateTime(route.arrival_time)}</span>
          <span className="stat-label">Arrival</span>
        </div>
      </div>

      <RiskBar summary={summary} />

      <dl className="risk-stats">
        <div>
          <dt>Severe</dt>
          <dd>{formatMiles(summary.severe_miles)}</dd>
        </div>
        <div>
          <dt>High</dt>
          <dd>{formatMiles(summary.high_miles)}</dd>
        </div>
        <div>
          <dt>Avg risk</dt>
          <dd>{summary.avg_risk.toFixed(2)} / 4</dd>
        </div>
        <div>
          <dt>Worst</dt>
          <dd style={{ color: maxRisk.color }}>{maxRisk.label}</dd>
        </div>
      </dl>
      {summary.unknown_miles > 0 && (
        <p className="muted small">{formatMiles(summary.unknown_miles)} beyond the forecast window.</p>
      )}
    </button>
  );
}
