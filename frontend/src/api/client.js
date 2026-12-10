const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status = 0, body = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

const FIELD_LABELS = {
  origin: 'Origin',
  destination: 'Destination',
  departure_time: 'Departure',
  load_lbs: 'Load',
  interval_miles: 'Checkpoint interval',
  routes: 'Routes',
};

/** Turn the different error shapes the API returns into one readable sentence. */
function errorMessage(body, status) {
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (body?.detail) return body.detail;
  if (body && typeof body === 'object') {
    const parts = Object.entries(body).map(([field, messages]) => {
      const text = Array.isArray(messages) ? messages.join(' ') : String(messages);
      return field === 'non_field_errors' ? text : `${FIELD_LABELS[field] || field}: ${text}`;
    });
    if (parts.length) return parts.join(' ');
  }
  return `Request failed (HTTP ${status}).`;
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the server. Is the backend running?');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(errorMessage(data, response.status), response.status, data);
  return data;
}

export const planRoute = (payload, signal) => request('/plan-route/', { method: 'POST', body: payload, signal });

export const fetchHeatmap = (payload, signal) => request('/heatmap/', { method: 'POST', body: payload, signal });

export const searchPlaces = (query, signal) =>
  request(`/geocode/?q=${encodeURIComponent(query)}`, { signal }).then((data) => data.results);

export const fetchRouteStops = (payload, signal) => request('/route-stops/', { method: 'POST', body: payload, signal });
