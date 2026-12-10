/**
 * Turns an API/network error into something the UI can render deliberately.
 * kind: 'no-route' | 'no-location' | 'invalid' | 'rate-limited' | 'network' | 'server'
 */
export function classifyError(error) {
  const code = error?.body?.error;
  let kind = 'server';
  if (code === 'no_route_found') kind = 'no-route';
  else if (code === 'location_not_found') kind = 'no-location';
  else if (error?.status === 0) kind = 'network';
  else if (error?.status === 429) kind = 'rate-limited';
  else if (error?.status === 400) kind = 'invalid';
  return { kind, message: error?.message || 'Something went wrong.', status: error?.status ?? 0 };
}
