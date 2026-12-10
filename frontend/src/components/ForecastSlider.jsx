import { formatTime } from '../utils/format';

export default function ForecastSlider({ times, hour, onChange, playing, onTogglePlay, showHeatmap, onToggleHeatmap, status }) {
  const ready = status === 'success' && times?.length > 0;
  const maxHour = ready ? times.length - 1 : 48;

  return (
    <div className="forecast-panel">
      <div className="forecast-header">
        <strong>Weather forecast</strong>
        {status === 'loading' && <span className="muted small">Loading corridor heatmap…</span>}
        {status === 'error' && <span className="error-text small">Heatmap unavailable</span>}
        {ready && (
          <span className="forecast-time">
            +{hour}h · {formatTime(times[hour])}
          </span>
        )}
        <label className="toggle small">
          <input type="checkbox" checked={showHeatmap} onChange={(event) => onToggleHeatmap(event.target.checked)} />
          Heatmap
        </label>
      </div>
      <div className="forecast-controls">
        <button
          type="button"
          className="icon-button"
          onClick={onTogglePlay}
          disabled={!ready}
          aria-label={playing ? 'Pause forecast animation' : 'Play forecast animation'}
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <input
          type="range"
          min="0"
          max={maxHour}
          step="1"
          value={hour}
          disabled={!ready}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label="Forecast hour after departure"
        />
      </div>
      <div className="slider-scale small muted">
        <span>Departure</span>
        <span>+24h</span>
        <span>+48h</span>
      </div>
    </div>
  );
}
