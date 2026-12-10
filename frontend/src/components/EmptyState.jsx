const STEPS = [
  ['Routes', 'Three truck routes for your load and departure time.'],
  ['Checkpoints', 'Weather is checked along each route for the hour the truck arrives there.'],
  ['Recommendation', 'Fewest Severe and High miles wins, then lowest average risk, then fastest.'],
];

export default function EmptyState() {
  return (
    <section className="empty-state">
      <h2>How it works</h2>
      <ol>
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <strong>{title}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LoadingCards() {
  return (
    <div className="results" aria-busy="true" aria-label="Loading routes">
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton-card">
          <div className="skeleton line short" />
          <div className="skeleton line" />
          <div className="skeleton bar" />
        </div>
      ))}
    </div>
  );
}
