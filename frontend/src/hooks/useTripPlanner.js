import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHeatmap, planRoute } from '../api/client';
import { downsample } from '../utils/trip';

const HEATMAP_POINTS_PER_ROUTE = 600;

/**
 * Loads a trip plan, then the corridor heatmap. Routes are shown as soon as they
 * arrive; the heatmap loads afterwards so it never blocks the main result.
 */
export function useTripPlanner() {
  const [plan, setPlan] = useState(null);
  const [heatmap, setHeatmap] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | loading | success | error
  const [heatmapStatus, setHeatmapStatus] = useState('idle');
  const [error, setError] = useState(null);
  const controllerRef = useRef(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const planTrip = useCallback(async (request) => {
    controllerRef.current?.abort(); // cancel any trip still loading
    const controller = new AbortController();
    controllerRef.current = controller;

    setStatus('loading');
    setError(null);
    setHeatmap(null);
    setHeatmapStatus('idle');

    let result;
    try {
      result = await planRoute(request, controller.signal);
    } catch (err) {
      if (err.name === 'AbortError') return;
      setError(err.message);
      setStatus('error');
      return;
    }
    setPlan(result);
    setStatus('success');

    setHeatmapStatus('loading');
    try {
      const heat = await fetchHeatmap(
        {
          routes: result.routes.map((route) => downsample(route.geometry, HEATMAP_POINTS_PER_ROUTE)),
          departure_time: result.departure_time,
          load_lbs: result.load_lbs,
        },
        controller.signal,
      );
      setHeatmap(heat);
      setHeatmapStatus('success');
    } catch (err) {
      if (err.name === 'AbortError') return;
      setHeatmapStatus('error');
    }
  }, []);

  return { plan, heatmap, status, heatmapStatus, error, planTrip };
}
