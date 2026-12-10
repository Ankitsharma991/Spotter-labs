/**
 * Where the truck is at `time`, interpolated between checkpoint ETAs.
 * Returns { lat, lng, status } where status is 'before' | 'driving' | 'arrived'.
 */
export function truckPositionAt(checkpoints, time) {
  if (!checkpoints?.length) return null;
  const t = new Date(time).getTime();
  const first = checkpoints[0];
  const last = checkpoints[checkpoints.length - 1];

  if (t <= new Date(first.eta).getTime()) return { lat: first.lat, lng: first.lng, status: 'before' };
  if (t >= new Date(last.eta).getTime()) return { lat: last.lat, lng: last.lng, status: 'arrived' };

  for (let i = 0; i < checkpoints.length - 1; i += 1) {
    const a = checkpoints[i];
    const b = checkpoints[i + 1];
    const ta = new Date(a.eta).getTime();
    const tb = new Date(b.eta).getTime();
    if (t >= ta && t <= tb) {
      const f = tb === ta ? 0 : (t - ta) / (tb - ta);
      return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, status: 'driving' };
    }
  }
  return null;
}

/** Keep at most `maxPoints` vertices (evenly strided) - enough for the heatmap corridor. */
export function downsample(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const stride = Math.ceil(points.length / maxPoints);
  const result = points.filter((_, i) => i % stride === 0);
  if (result[result.length - 1] !== points[points.length - 1]) result.push(points[points.length - 1]);
  return result;
}
