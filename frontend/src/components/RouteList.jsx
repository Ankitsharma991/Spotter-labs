import RouteCard from './RouteCard';

export default function RouteList({ plan, selectedRouteId, onSelect }) {
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank);
  return (
    <section className="route-list" aria-label="Route options">
      <div className="recommendation">
        <h2>Recommendation</h2>
        <p>{plan.recommendation_reason}</p>
        <p className="muted small">
          {plan.origin.name} → {plan.destination.name} · {plan.load_lbs.toLocaleString()} lb · weather every{' '}
          {plan.interval_miles} mi
        </p>
      </div>
      {routes.map((route) => (
        <RouteCard key={route.id} route={route} selected={route.id === selectedRouteId} onSelect={onSelect} />
      ))}
    </section>
  );
}
