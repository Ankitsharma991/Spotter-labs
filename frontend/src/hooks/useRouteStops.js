import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRouteStops } from '../api/client';
import { downsample } from '../utils/trip';

const STOPS_GEOMETRY_POINTS = 1500;
const EMPTY = [];

/**
 * Fuel, truck stops, rest areas and EV chargers for the selected route.
 * Loaded only for the route being looked at (4 TomTom searches per route), and kept per route
 * for the current plan, so switching back and forth doesn't search again.
 */
export function useRouteStops(plan, routeId) {
  const [state, setState] = useState({ plan: null, routes: {} }); // routes: id -> { status, stops, unavailable }
  const [attempt, setAttempt] = useState(0);
  const loadedRef = useRef({ plan: null, ids: new Set() });

  const route = plan?.routes.find((item) => item.id === routeId) ?? null;

  useEffect(() => {
    if (!plan || !route) return undefined;
    if (loadedRef.current.plan !== plan) loadedRef.current = { plan, ids: new Set() };
    const loaded = loadedRef.current.ids;
    if (loaded.has(route.id)) return undefined;

    const id = route.id;
    const put = (value) =>
      setState((current) => ({ plan, routes: { ...(current.plan === plan ? current.routes : {}), [id]: value } }));
    const controller = new AbortController();
    put({ status: 'loading', stops: EMPTY, unavailable: EMPTY });
    fetchRouteStops(
      {
        geometry: downsample(route.geometry, STOPS_GEOMETRY_POINTS),
        departure_time: plan.departure_time,
        duration_seconds: route.summary.duration_minutes * 60,
      },
      controller.signal,
    )
      .then((data) => {
        loaded.add(id);
        put({ status: 'success', stops: data.stops, unavailable: data.unavailable });
      })
      .catch((error) => {
        if (error.name !== 'AbortError') put({ status: 'error', stops: EMPTY, unavailable: EMPTY, message: error.message });
      });
    return () => controller.abort();
  }, [plan, route, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const entry = route && state.plan === plan ? state.routes[route.id] : undefined;

  return {
    stops: entry?.stops ?? EMPTY,
    status: entry?.status ?? (route ? 'loading' : 'idle'),
    unavailable: entry?.unavailable ?? EMPTY,
    retry,
  };
}
