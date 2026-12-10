import { RISK_LEVELS } from '../utils/risk';

export default function CheckpointLegend() {
  return (
    <div className="map-card checkpoint-legend" aria-label="Checkpoint risk legend">
      <span className="map-card-title">Checkpoint risk</span>
      {RISK_LEVELS.map((level) => (
        <span key={level.key} className="legend-item">
          <span className="legend-dot" style={{ background: level.color }} />
          {level.label}
        </span>
      ))}
    </div>
  );
}
