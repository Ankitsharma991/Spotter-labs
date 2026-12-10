import { memo } from 'react';
import { riskInfo, routeColor, routeLetter, routeLabel } from '../utils/risk';
import { formatDateTime, formatDuration, formatMiles } from '../utils/format';

/** The route from origin (left) to destination (right), each checkpoint's stretch coloured by risk. */
function RiskStrip({ route }) {
  const total = route.checkpoints.reduce((sum, c) => sum + c.segment_miles, 0) || 1;
  return (
    <div className="risk-strip-wrap">
      <div className="risk-strip" role="img" aria-label="Risk along the route, origin to destination">
        {route.checkpoints
          .filter((c) => c.segment_miles > 0)
          .map((c) => {
            const risk = riskInfo(c.level);
            return (
              <span
                key={c.index}
                style={{ width: `${(c.segment_miles / total) * 100}%`, background: risk.color }}
                title={`Mile ${Math.round(c.mile)} · ${risk.label} · ETA ${formatDateTime(c.eta)}`}
              />
            );
          })}
      </div>
      <div className="risk-strip-scale">
        <span>Start</span>
        <span>{formatMiles(route.summary.distance_miles)}</span>
      </div>
    </div>
  );
}

function RouteCard({ route, selected, onSelect }) {
  const { summary } = route;
  const worst = riskInfo(summary.max_level);
  const hasNoTravel = summary.no_travel_miles > 0;

  return (
    <button
      type="button"
      className={`route-card${selected ? ' selected' : ''}`}
      style={{ '--route-color': routeColor(route.id) }}
      onClick={() => onSelect(route.id)}
      aria-pressed={selected}
    >
      <div className="route-card-header">
        <span className="route-avatar">{routeLetter(route.id)}</span>
        <div className="route-title">
          <strong>{routeLabel(route.id)}</strong>
          <span className="muted small">Rank #{route.rank}</span>
        </div>
        {route.recommended && <span className="badge badge-success">Recommended</span>}
        {hasNoTravel && <span className="badge badge-danger">No Travel</span>}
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
          <span className="stat-label">Arrives</span>
        </div>
      </div>

      <RiskStrip route={route} />

      <div className="risk-chips">
        <span className={`chip${summary.severe_miles > 0 ? ' chip-severe' : ''}`}>
          Severe <b>{formatMiles(summary.severe_miles)}</b>
        </span>
        <span className={`chip${summary.high_miles > 0 ? ' chip-high' : ''}`}>
          High <b>{formatMiles(summary.high_miles)}</b>
        </span>
        <span className="chip">
          Avg risk <b>{summary.avg_risk.toFixed(2)}</b>
        </span>
        <span className="chip">
          Worst <b style={{ color: worst.color }}>{worst.label}</b>
        </span>
        {route.traffic && (
          <span className={`chip${route.traffic.events.some((event) => event.severity !== 'info') ? ' chip-high' : ''}`}>
            Traffic <b>{route.traffic.delay_minutes > 0 ? `+${formatDuration(route.traffic.delay_minutes)}` : 'no delay'}</b>
            {route.traffic.events.length > 0 && ` · ${route.traffic.events.length} event${route.traffic.events.length > 1 ? 's' : ''}`}
          </span>
        )}
      </div>
      {summary.unknown_miles > 0 && (
        <p className="muted small note">{formatMiles(summary.unknown_miles)} beyond the forecast window.</p>
      )}
    </button>
  );
}

export default memo(RouteCard);
