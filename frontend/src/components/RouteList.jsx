import { memo } from 'react';
import RouteCard from './RouteCard';
import { routeLabel } from '../utils/risk';
import { formatDateTime } from '../utils/format';

function RouteList({ plan, selectedRouteId, onSelect }) {
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank);
  const best = plan.routes.find((route) => route.id === plan.recommended_route_id);

  return (
    <section className="results" aria-label="Route options">
      <div className="trip-summary">
        <div className="trip-places">
          <span>{plan.origin.name}</span>
          <span className="arrow" aria-hidden="true">→</span>
          <span>{plan.destination.name}</span>
        </div>
        <div className="muted small">
          Departs {formatDateTime(plan.departure_time)} · {plan.load_lbs.toLocaleString()} lb · checks every{' '}
          {plan.interval_miles} mi
        </div>
      </div>

      <div className="recommendation">
        <div className="recommendation-icon" aria-hidden="true">✓</div>
        <div>
          <h2>{routeLabel(best.id)} is the safest choice</h2>
          <p>{plan.recommendation_reason}</p>
        </div>
      </div>

      <h3 className="section-title">Compare routes</h3>
      {routes.map((route) => (
        <RouteCard key={route.id} route={route} selected={route.id === selectedRouteId} onSelect={onSelect} />
      ))}
    </section>
  );
}

export default memo(RouteList);
