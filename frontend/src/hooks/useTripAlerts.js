import { useCallback, useEffect, useRef, useState } from 'react';
import { bySeverity } from '../utils/insights';

const MAX_TOASTS_PER_STEP = 3;
const MAX_VISIBLE = 4;

/**
 * Alerts for the simulation: when the truck's time moves forward past an event (play, or
 * dragging the slider ahead), that event is announced once. Going back in time or switching
 * route never re-announces old events.
 *
 * `onAlert(severity)` is called once per batch of new alerts with the most serious severity
 * (the app plays a chime, and pauses playback for critical ones).
 */
export function useTripAlerts(events, time, routeId, onAlert) {
  const [toasts, setToasts] = useState([]);
  const previousRef = useRef({ time: null, routeId: null });
  const onAlertRef = useRef(onAlert);

  useEffect(() => {
    onAlertRef.current = onAlert;
  });

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = { time, routeId };

    if (previous.routeId !== routeId) {
      setToasts([]);
      return;
    }
    if (time == null || previous.time == null || time <= previous.time) return;

    const passed = events.filter((event) => event.eta > previous.time && event.eta <= time);
    if (!passed.length) return;

    // When many events are passed at once (a big jump), show the most important ones.
    const shown = [...passed].sort(bySeverity).slice(0, MAX_TOASTS_PER_STEP).sort((a, b) => a.eta - b.eta);
    const extra = passed.length - shown.length;
    const created = shown.map((event) => ({ ...event, toastId: `${event.id}-${time}` }));
    if (extra > 0) {
      created.push({
        toastId: `more-${time}`,
        id: null,
        icon: 'ℹ️',
        severity: 'info',
        title: `${extra} more alert${extra > 1 ? 's' : ''} on this stretch`,
        detail: 'See "Along the way" in the trip briefing.',
      });
    }
    setToasts((current) => [...current, ...created].slice(-MAX_VISIBLE));
    onAlertRef.current?.([...passed].sort(bySeverity)[0].severity);
  }, [events, time, routeId]);

  const dismiss = useCallback((toastId) => setToasts((current) => current.filter((toast) => toast.toastId !== toastId)), []);
  const clear = useCallback(() => setToasts([]), []);

  return { toasts, dismiss, clear };
}
