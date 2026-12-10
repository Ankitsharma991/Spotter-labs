import { useMemo } from 'react';
import { HEAT_METRICS, LEGEND_GRADIENT } from '../utils/heatmapRaster';
import { riskInfo, routeLabel } from '../utils/risk';
import { formatTime } from '../utils/format';

const TICKS = [0, 12, 24, 36, 48];
const ARRIVED_COLOR = '#e2e8f0';

/** Slider track painted with the risk the truck meets at each hour (hard colour stops). */
function trackGradient(exposure) {
  if (!exposure.length) return undefined;
  const last = exposure.length - 1;
  const stops = exposure.map((level, h) => {
    const color = level ? riskInfo(level).color : ARRIVED_COLOR;
    const from = Math.max(((h - 0.5) / last) * 100, 0);
    const to = Math.min(((h + 0.5) / last) * 100, 100);
    return `${color} ${from}% ${to}%`;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

// The heatmap always shows the risk level; raw wind/rain/snow values are in the hover readout.
const RISK_METRIC = HEAT_METRICS.risk;

function HeatLegend({ disabled }) {
  return (
    <div className={`heat-legend${disabled ? ' disabled' : ''}`}>
      <div className="heat-legend-bar" style={{ background: LEGEND_GRADIENT }} />
      <div className="heat-legend-ticks">
        {RISK_METRIC.legend.map((tick) => (
          <span key={tick.label} style={{ left: `${(tick.at / 4) * 100}%` }}>
            {tick.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ForecastDock({
  heatmap,
  status,
  onRetry,
  hour,
  onHourChange,
  playing,
  onTogglePlay,
  showHeatmap,
  onToggleHeatmap,
  heatMode,
  onHeatModeChange,
  routeId,
  exposure,
  truck,
  soundOn,
  onToggleSound,
}) {
  const ready = status === 'success' && heatmap;
  const times = heatmap?.times;
  const maxHour = ready ? times.length - 1 : 48;
  const track = useMemo(() => trackGradient(exposure), [exposure]);
  const truckRisk = truck?.checkpoint ? riskInfo(truck.checkpoint.level) : null;

  return (
    <section className="dock" aria-label="Forecast timeline and weather heatmap">
      <div className="dock-row dock-top">
        <label className="switch">
          <input
            type="checkbox"
            checked={showHeatmap}
            onChange={(event) => onToggleHeatmap(event.target.checked)}
            disabled={!ready}
          />
          <span className="switch-track" aria-hidden="true" />
          <span className="switch-label">Weather heatmap</span>
        </label>

        <button
          type="button"
          className={`sound-toggle${soundOn ? ' on' : ''}`}
          onClick={onToggleSound}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Mute alert sounds' : 'Turn on alert sounds'}
          title={soundOn ? 'Alert sounds on' : 'Alert sounds off'}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path className="speaker" d="M3 8h3l4-3.5v11L6 12H3z" />
            {soundOn ? (
              <path className="waves" d="M13 7.5a3.5 3.5 0 0 1 0 5M15.2 5.5a6.5 6.5 0 0 1 0 9" />
            ) : (
              <path className="waves" d="M13.5 7.5l4 5M17.5 7.5l-4 5" />
            )}
          </svg>
        </button>
        <div className="truck-status">
          {truck && truckRisk ? (
            truck.status === 'arrived' ? (
              <span>🚚 {routeLabel(routeId)} has arrived</span>
            ) : (
              <span>
                🚚 {routeLabel(routeId)} · mile {Math.round(truck.mile).toLocaleString()} ·{' '}
                <b style={{ color: truckRisk.color }}>{truckRisk.label}</b>
              </span>
            )
          ) : (
            <span className="muted">Track colour = risk the truck meets</span>
          )}
        </div>
      </div>

      <div className="dock-row dock-slider">
        <button
          type="button"
          className="play-button"
          onClick={onTogglePlay}
          disabled={!ready}
          aria-label={playing ? 'Pause forecast animation' : 'Play forecast animation'}
        >
          {playing ? (
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1" /><rect x="9.5" y="2" width="3.5" height="12" rx="1" /></svg>
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 4 2.5z" /></svg>
          )}
        </button>
        <div className="timeline">
          <input
            type="range"
            min="0"
            max={maxHour}
            step="1"
            value={hour}
            disabled={!ready}
            onChange={(event) => onHourChange(Number(event.target.value))}
            aria-label="Forecast hour after departure"
            aria-valuetext={ready ? `${hour} hours after departure, ${formatTime(times[hour])}` : undefined}
            style={{ '--track': track }}
          />
          <div className="timeline-ticks" aria-hidden="true">
            {TICKS.map((tick) => (
              <span key={tick} style={{ left: `${(tick / 48) * 100}%` }}>
                {tick === 0 ? 'Departure' : `+${tick}h`}
              </span>
            ))}
          </div>
        </div>
        <div className="dock-time">
          {ready ? (
            <>
              <span className="time-offset">+{hour}h</span>
              <span className="time-clock">{formatTime(times[hour])}</span>
            </>
          ) : status === 'error' ? (
            <button type="button" className="text-button danger" onClick={onRetry}>
              Heatmap failed · Retry
            </button>
          ) : (
            <span className="loading-text">Loading forecast…</span>
          )}
        </div>
      </div>

      <div className="dock-row dock-bottom">
        <div className="dock-legend">
          <HeatLegend disabled={!showHeatmap || !ready} />
          {ready && showHeatmap && (
            <p className="dock-caption">
              {heatMode === 'eta' ? (
                'Coloured for the hour the truck passes each area, so it matches the checkpoints. Move the slider to see the forecast at any hour.'
              ) : (
                <>
                  Whole corridor at +{hour}h.{' '}
                  <button type="button" className="text-button inline" onClick={() => onHeatModeChange('eta')}>
                    Match checkpoints
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
