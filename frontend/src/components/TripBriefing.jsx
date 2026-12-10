import { memo, useState } from 'react';
import { layerInfo, SEVERITY, STOP_KINDS } from '../utils/insights';
import { formatDuration, formatTime } from '../utils/format';
import { routeLabel } from '../utils/risk';

const SEVERITY_ICON = { critical: '⛔', warning: '⚠️', info: 'ℹ️' };
const COLLAPSED_EVENTS = 6;

function Checklist({ items }) {
  return (
    <ul className="checklist">
      {items.map((item) => (
        <li key={item.id} className={`check-item ${item.severity}`} style={{ '--tone': SEVERITY[item.severity].color }}>
          <span className="check-icon" aria-hidden="true">{SEVERITY_ICON[item.severity]}</span>
          <div>
            <div className="check-title">{item.title}</div>
            <div className="check-detail">{item.detail}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Timeline({ events, onFocus }) {
  const [expanded, setExpanded] = useState(false);
  if (!events.length) return <p className="muted small">No traffic events, weather alerts or required breaks on this route.</p>;
  const shown = expanded ? events : events.slice(0, COLLAPSED_EVENTS);
  return (
    <>
      <ol className="timeline-list">
        {shown.map((event) => (
          <li key={event.id}>
            <button type="button" className="timeline-item" onClick={() => onFocus(event)} style={{ '--tone': SEVERITY[event.severity].color }}>
              <span className="timeline-icon" aria-hidden="true">{event.icon}</span>
              <span className="timeline-text">
                <span className="timeline-title">{event.title}</span>
                <span className="timeline-meta">
                  mile {Math.round(event.mile).toLocaleString()} · {formatTime(event.eta)}
                </span>
                {event.detail && <span className="timeline-detail">{event.detail}</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {events.length > COLLAPSED_EVENTS && (
        <button type="button" className="link-button" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Show fewer' : `Show all ${events.length}`}
        </button>
      )}
    </>
  );
}

function StopsSummary({ stops, status, unavailable, onRetry, onFocus }) {
  if (status === 'loading') return <p className="loading-text">Finding fuel, truck stops and chargers…</p>;
  if (status === 'error') {
    return (
      <p className="small">
        <span className="muted">Couldn’t load stops along this route. </span>
        <button type="button" className="text-button" onClick={onRetry}>Retry</button>
      </p>
    );
  }
  return (
    <>
      <div className="stop-counts">
        {STOP_KINDS.map((kind) => {
          const ofKind = stops.filter((stop) => stop.kind === kind);
          const first = ofKind[0];
          return (
            <button
              key={kind}
              type="button"
              className="stop-count"
              disabled={!first}
              onClick={() => first && onFocus(first)}
              title={first ? `First: ${first.name}, mile ${Math.round(first.mile)}` : undefined}
            >
              <span aria-hidden="true">{layerInfo(kind).icon}</span>
              <b>{unavailable.includes(kind) ? '–' : ofKind.length}</b>
              <span>{layerInfo(kind).label}</span>
            </button>
          );
        })}
      </div>
      <p className="muted small">Within a 15-minute detour of the route. Hover the icons on the map for details.</p>
    </>
  );
}

/** Driver briefing for the selected route: checklist, what's ahead, and where to stop. */
function TripBriefing({ route, events, stops, stopsStatus, stopsUnavailable, onRetryStops, onFocus }) {
  if (!route?.briefing) return null;
  const { traffic, briefing } = route;
  const critical = briefing.checklist.filter((item) => item.severity === 'critical').length;

  return (
    <section className="panel briefing" aria-label={`Trip briefing for ${routeLabel(route.id)}`}>
      <div className="briefing-header">
        <h2 className="panel-title">Trip briefing</h2>
        <span className="muted small">{routeLabel(route.id)}</span>
      </div>
      <div className="briefing-stats">
        <span className={critical ? 'stat-bad' : ''}>
          {critical ? `${critical} critical` : 'No critical issues'}
        </span>
        <span>Traffic {traffic.delay_minutes > 0 ? `+${formatDuration(traffic.delay_minutes)}` : 'no delay'}</span>
        <span>{briefing.rest_breaks.length} required stop{briefing.rest_breaks.length === 1 ? '' : 's'}</span>
      </div>

      <h3 className="briefing-subtitle">Before you go</h3>
      <Checklist items={briefing.checklist} />

      <h3 className="briefing-subtitle">Along the way</h3>
      <Timeline key={route.id} events={events} onFocus={onFocus} />

      <h3 className="briefing-subtitle">Places to stop</h3>
      <StopsSummary stops={stops} status={stopsStatus} unavailable={stopsUnavailable} onRetry={onRetryStops} onFocus={onFocus} />

      <p className="briefing-note">
        Traffic is what TomTom reports when the trip is planned. Breaks follow US hours-of-service rules
        (30 min after 8 h driving, 10 h off after 11 h) and aren’t added to the ETAs shown.
      </p>
    </section>
  );
}

export default memo(TripBriefing);
