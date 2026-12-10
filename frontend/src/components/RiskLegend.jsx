import { RISK_LEVELS } from '../utils/risk';

export default function RiskLegend() {
  return (
    <div className="risk-legend" aria-label="Risk legend">
      {RISK_LEVELS.map((level) => (
        <span key={level.key} className="legend-item">
          <span className="legend-dot" style={{ background: level.color }} />
          {level.label}
        </span>
      ))}
    </div>
  );
}
