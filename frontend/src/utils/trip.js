const ms = (iso) => new Date(iso).getTime();

/**
 * Where the truck is at `time`, interpolated between checkpoint ETAs.
 * Returns { lat, lng, mile, checkpoint, status } where status is 'driving' | 'arrived'
 * and `checkpoint` is the checkpoint the truck is closest to in time.
 */
export function truckStateAt(checkpoints, time) {
  if (!checkpoints?.length) return null;
  const t = ms(time);
  const first = checkpoints[0];
  const last = checkpoints[checkpoints.length - 1];

  if (t <= ms(first.eta)) return { lat: first.lat, lng: first.lng, mile: 0, checkpoint: first, status: 'driving' };
  if (t >= ms(last.eta)) return { lat: last.lat, lng: last.lng, mile: last.mile, checkpoint: last, status: 'arrived' };

  for (let i = 0; i < checkpoints.length - 1; i += 1) {
    const a = checkpoints[i];
    const b = checkpoints[i + 1];
    const ta = ms(a.eta);
    const tb = ms(b.eta);
    if (t >= ta && t <= tb) {
      const f = tb === ta ? 0 : (t - ta) / (tb - ta);
      return {
        lat: a.lat + (b.lat - a.lat) * f,
        lng: a.lng + (b.lng - a.lng) * f,
        mile: a.mile + (b.mile - a.mile) * f,
        checkpoint: f < 0.5 ? a : b,
        status: 'driving',
      };
    }
  }
  return null;
}

/**
 * Risk level the truck meets at each forecast hour on a route (null once it has arrived).
 * Used to colour the slider track.
 */
export function exposureByHour(checkpoints, times) {
  if (!checkpoints?.length || !times?.length) return [];
  return times.map((time) => {
    const state = truckStateAt(checkpoints, time);
    if (!state || state.status === 'arrived') return null;
    return state.checkpoint.level;
  });
}

/** Keep at most `maxPoints` vertices (evenly strided) - enough for the heatmap corridor. */
export function downsample(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const stride = Math.ceil(points.length / maxPoints);
  const result = points.filter((_, i) => i % stride === 0);
  if (result[result.length - 1] !== points[points.length - 1]) result.push(points[points.length - 1]);
  return result;
}
