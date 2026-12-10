import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHeatmap, planRoute } from '../api/client';
import { classifyError } from '../utils/errors';
import { downsample } from '../utils/trip';

const HEATMAP_POINTS_PER_ROUTE = 600;

/**
 * Loads a trip plan, then the corridor heatmap. Routes are shown as soon as they
 * arrive; the heatmap loads afterwards so it never blocks the main result.
 * A new search always clears the previous result, so a failed search can never
 * leave stale routes on screen.
 */
export function useTripPlanner() {
  const [plan, setPlan] = useState(null);
  const [heatmap, setHeatmap] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | loading | success | error
  const [heatmapStatus, setHeatmapStatus] = useState('idle');
  const [error, setError] = useState(null); // { kind, message, status } from classifyError
  const [request, setRequest] = useState(null); // last submitted trip, for messages and retry
  const controllerRef = useRef(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const loadHeatmap = useCallback(async (result, signal) => {
    setHeatmapStatus('loading');
    try {
      const heat = await fetchHeatmap(
        {
          routes: result.routes.map((route) => downsample(route.geometry, HEATMAP_POINTS_PER_ROUTE)),
          departure_time: result.departure_time,
          load_lbs: result.load_lbs,
        },
        signal,
      );
      setHeatmap(heat);
      setHeatmapStatus('success');
    } catch (err) {
      if (err.name === 'AbortError') return;
      setHeatmapStatus('error');
    }
  }, []);

  const planTrip = useCallback(
    async (tripRequest) => {
      controllerRef.current?.abort(); // cancel any trip still loading
      const controller = new AbortController();
      controllerRef.current = controller;

      setRequest(tripRequest);
      setStatus('loading');
      setError(null);
      setPlan(null);
      setHeatmap(null);
      setHeatmapStatus('idle');

      let result;
      try {
        result = await planRoute(tripRequest, controller.signal);
      } catch (err) {
        if (err.name === 'AbortError') return;
        setError(classifyError(err));
        setStatus('error');
        return;
      }
      setPlan(result);
      setStatus('success');
      loadHeatmap(result, controller.signal);
    },
    [loadHeatmap],
  );

  const retryPlan = useCallback(() => {
    if (request) planTrip(request);
  }, [request, planTrip]);

  const retryHeatmap = useCallback(() => {
    if (plan) loadHeatmap(plan, controllerRef.current?.signal);
  }, [plan, loadHeatmap]);

  return { plan, heatmap, status, heatmapStatus, error, request, planTrip, retryPlan, retryHeatmap };
}
