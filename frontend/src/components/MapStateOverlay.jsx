import { useEffect, useState } from 'react';
import { focusTripForm } from '../utils/focus';

const LOADING_STAGES = [
  'Finding truck-legal routes',
  'Placing weather checkpoints along each route',
  'Checking the forecast at each truck ETA',
  'Scoring risk and comparing routes',
];
const STAGE_MS = 1800;

// The SVG <animateMotion> truck is not covered by CSS media queries, so read the setting here.
function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const onChange = (event) => setReduced(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** Placename for messages: "Patna, Bihar, India" -> "Patna". Coordinates are kept as typed. */
function shortName(place) {
  if (!place) return '';
  if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(place)) return place;
  return place.split(',')[0].trim();
}

/* ---------- Shared SVG pieces ---------- */

function MapBackdrop() {
  return (
    <g className="scene-backdrop" aria-hidden="true">
      <path d="M0 214 C 90 196 140 236 230 222 S 380 200 480 220 L480 260 L0 260 Z" fill="#dbeafe" opacity="0.7" />
      <path d="M-10 70 C 60 50 120 110 200 86 S 330 30 490 64" fill="none" stroke="#e2e8f0" strokeWidth="10" />
      <path d="M120 -10 C 140 80 100 160 150 270" fill="none" stroke="#e2e8f0" strokeWidth="8" />
      <path d="M360 -10 C 340 90 390 170 350 270" fill="none" stroke="#e2e8f0" strokeWidth="8" />
      <circle cx="300" cy="190" r="26" fill="#dcfce7" opacity="0.8" />
      <circle cx="70" cy="60" r="18" fill="#dcfce7" opacity="0.8" />
    </g>
  );
}

function Pin({ x, y, color, label }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="2" rx="9" ry="3" fill="rgb(15 23 42 / 0.15)" />
      <path d="M0 0 C -12 -14 -14 -20 -14 -26 A 14 14 0 1 1 14 -26 C 14 -20 12 -14 0 0 Z" fill={color} />
      <circle cx="0" cy="-26" r="8" fill="#fff" />
      <text x="0" y="-22.5" textAnchor="middle" fontSize="10" fontWeight="800" fill={color}>
        {label}
      </text>
    </g>
  );
}

/** Side-on truck drawn facing right, with its wheels at y = 0. */
function Truck({ spinning = true }) {
  return (
    <g className="scene-truck">
      <rect x="-30" y="-24" width="36" height="20" rx="3" fill="#2563eb" />
      <rect x="-27" y="-21" width="30" height="3" rx="1.5" fill="#60a5fa" opacity="0.7" />
      <path d="M7 -18 h10 l7 8 v6 h-17 Z" fill="#1e3a8a" />
      <path d="M10 -15 h6 l4.5 5 h-10.5 Z" fill="#bfdbfe" />
      <rect x="-30" y="-5" width="54" height="3" rx="1" fill="#0f172a" />
      {[-20, -8, 15].map((cx) => (
        <g key={cx} transform={`translate(${cx} 0)`}>
          <circle r="5" fill="#0f172a" />
          <circle r="2" fill="#cbd5e1" />
          {spinning && <rect className="wheel-spoke" x="-0.6" y="-4" width="1.2" height="8" fill="#64748b" />}
        </g>
      ))}
    </g>
  );
}

function Cloud({ x, y, scale = 1, dark = false }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path
        d="M-30 10 a14 14 0 0 1 4 -27 a20 20 0 0 1 36 -6 a15 15 0 0 1 20 14 a11 11 0 0 1 -2 19 Z"
        fill={dark ? '#94a3b8' : '#ffffff'}
        stroke={dark ? '#64748b' : '#cbd5e1'}
        strokeWidth="1.5"
      />
    </g>
  );
}

/* ---------- Scenes ---------- */

const ROUTE_PATH = 'M70 196 C 140 196 150 120 230 128 S 330 160 404 86';

function LoadingScene({ reducedMotion }) {
  return (
    <svg className="scene" viewBox="0 0 480 260" role="img" aria-label="A truck driving a route under passing weather">
      <MapBackdrop />
      <path d={ROUTE_PATH} fill="none" stroke="#bfdbfe" strokeWidth="9" strokeLinecap="round" />
      <path className="route-dash" d={ROUTE_PATH} fill="none" stroke="#2563eb" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />
      {[
        [126, 178, '#16a34a'],
        [230, 128, '#eab308'],
        [318, 150, '#16a34a'],
      ].map(([cx, cy, fill], index) => (
        <circle key={cx} className="scene-checkpoint" style={{ animationDelay: `${index * 0.45}s` }} cx={cx} cy={cy} r="6" fill={fill} stroke="#fff" strokeWidth="2.5" />
      ))}
      <Pin x={70} y={196} color="#16a34a" label="A" />
      <Pin x={404} y={86} color="#dc2626" label="B" />

      {reducedMotion ? (
        <g transform="translate(230 124)">
          <Truck spinning={false} />
        </g>
      ) : (
        <g>
          <Truck />
          <animateMotion dur="4.8s" repeatCount="indefinite" rotate="auto" path={ROUTE_PATH} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" />
        </g>
      )}

      <g className="scene-weather">
        <g className="cloud-drift slow">
          <Cloud x={150} y={44} scale={0.9} />
        </g>
        <g className="cloud-drift">
          <Cloud x={300} y={36} dark />
          <g className="rain" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round">
            {[282, 294, 306, 318, 330].map((x, index) => (
              <line key={x} x1={x} y1="52" x2={x - 3} y2="62" style={{ animationDelay: `${index * 0.17}s` }} />
            ))}
          </g>
        </g>
      </g>
    </svg>
  );
}

function NoRouteScene() {
  return (
    <svg className="scene" viewBox="0 0 480 260" role="img" aria-label="A truck stopped at a closed road with no way across">
      <MapBackdrop />
      {/* Land on both sides with an impassable gap between them. */}
      <path d="M0 150 L196 150 L184 260 L0 260 Z" fill="#f1f5f9" />
      <path d="M290 150 L480 150 L480 260 L302 260 Z" fill="#f1f5f9" />
      <path d="M196 150 L210 172 L198 196 L214 224 L200 260 L184 260 Z" fill="#e2e8f0" />
      <path d="M290 150 L278 176 L294 204 L280 232 L302 260 Z" fill="#e2e8f0" />
      <path className="gap-water" d="M206 168 Q 245 176 284 168 M200 206 Q 245 214 290 206 M198 244 Q 245 252 292 244" stroke="#93c5fd" strokeWidth="3" fill="none" strokeLinecap="round" />

      {/* Road that ends at the edge. */}
      <rect x="0" y="176" width="196" height="26" fill="#475569" />
      <rect x="290" y="176" width="190" height="26" fill="#475569" />
      <line x1="10" y1="189" x2="190" y2="189" stroke="#fff" strokeWidth="2.5" strokeDasharray="12 10" />
      <line x1="298" y1="189" x2="480" y2="189" stroke="#fff" strokeWidth="2.5" strokeDasharray="12 10" />

      {/* Barrier */}
      <g transform="translate(160 150)">
        <rect x="-2" y="10" width="4" height="30" fill="#334155" />
        <rect x="26" y="10" width="4" height="30" fill="#334155" />
        <rect x="-8" y="4" width="44" height="10" rx="2" fill="#fff" stroke="#dc2626" strokeWidth="1.5" />
        {[0, 11, 22].map((x) => (
          <path key={x} d={`M${x - 6} 14 l8 -10 h6 l-8 10 Z`} fill="#dc2626" />
        ))}
        <circle className="barrier-light" cx="-6" cy="0" r="3.5" fill="#f97316" />
        <circle className="barrier-light delayed" cx="34" cy="0" r="3.5" fill="#f97316" />
      </g>

      <g transform="translate(96 198)">
        <Truck spinning={false} />
      </g>

      <Pin x={40} y={178} color="#16a34a" label="A" />
      <Pin x={440} y={178} color="#dc2626" label="B" />

      {/* Dashed "attempted" route arcing over the gap and breaking off */}
      <path d="M40 140 C 120 60 200 60 238 84" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeDasharray="6 7" strokeLinecap="round" />
      <path d="M262 92 C 330 84 400 90 440 140" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="6 7" strokeLinecap="round" />
      <g className="scene-question" transform="translate(250 82)">
        <circle r="15" fill="#fff" stroke="#f59e0b" strokeWidth="2.5" />
        <text y="6" textAnchor="middle" fontSize="18" fontWeight="800" fill="#d97706">?</text>
      </g>
    </svg>
  );
}

function NoLocationScene() {
  return (
    <svg className="scene" viewBox="0 0 480 260" role="img" aria-label="A folded map and a magnifying glass finding nothing">
      <g transform="translate(110 40)">
        <path d="M0 20 L80 0 L160 20 L240 0 L240 170 L160 190 L80 170 L0 190 Z" fill="#fff" stroke="#cbd5e1" strokeWidth="2" />
        <path d="M80 0 V170 M160 20 V190" stroke="#e2e8f0" strokeWidth="2" />
        <path d="M0 20 L80 0 V170 L0 190 Z" fill="#f1f5f9" />
        <path d="M160 20 L240 0 V170 L160 190 Z" fill="#f1f5f9" />
        <path d="M20 140 C 60 110 90 150 130 110 S 200 80 225 60" fill="none" stroke="#bfdbfe" strokeWidth="6" strokeLinecap="round" />
        <circle cx="30" cy="132" r="5" fill="#16a34a" />
      </g>
      <g className="magnifier" transform="translate(300 120)">
        <circle r="38" fill="rgb(239 246 255 / 0.85)" stroke="#1e3a8a" strokeWidth="7" />
        <line x1="27" y1="27" x2="58" y2="58" stroke="#1e3a8a" strokeWidth="11" strokeLinecap="round" />
        <text y="12" textAnchor="middle" fontSize="34" fontWeight="800" fill="#94a3b8">?</text>
      </g>
    </svg>
  );
}

function OfflineScene({ kind }) {
  const busy = kind === 'rate-limited';
  return (
    <svg className="scene" viewBox="0 0 480 260" role="img" aria-label={busy ? 'A busy traffic light' : 'A storm cutting off the signal'}>
      <MapBackdrop />
      <rect x="0" y="196" width="480" height="24" fill="#475569" />
      <line x1="0" y1="208" x2="480" y2="208" stroke="#fff" strokeWidth="2.5" strokeDasharray="12 10" />
      <g transform="translate(200 214)">
        <Truck spinning={false} />
      </g>
      {busy ? (
        <g transform="translate(300 76)">
          <rect x="-4" y="60" width="8" height="70" fill="#334155" />
          <rect x="-20" y="-10" width="40" height="76" rx="8" fill="#1e293b" />
          <circle className="barrier-light" cy="6" r="9" fill="#ef4444" />
          <circle cy="28" r="9" fill="#475569" />
          <circle cy="50" r="9" fill="#475569" />
        </g>
      ) : (
        <>
          <g className="cloud-drift slow">
            <Cloud x={240} y={70} scale={1.4} dark />
          </g>
          <path className="bolt" d="M246 94 l-14 30 h12 l-8 26 l24 -36 h-12 l10 -20 Z" fill="#facc15" stroke="#ca8a04" strokeWidth="1.5" />
          <g transform="translate(380 96)" fill="none" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round">
            <path d="M-26 -8 a38 38 0 0 1 52 0" />
            <path d="M-15 4 a22 22 0 0 1 30 0" />
            <circle cy="16" r="3.5" fill="#94a3b8" stroke="none" />
            <line x1="-30" y1="-24" x2="30" y2="28" stroke="#dc2626" />
          </g>
        </>
      )}
    </svg>
  );
}

/* ---------- Overlay ---------- */

const ERROR_COPY = {
  'no-route': {
    title: (request) =>
      request ? `No truck route from ${shortName(request.origin)} to ${shortName(request.destination)}` : 'No truck route found',
    body: 'We couldn’t find a road connection that a truck can legally drive between these places. They may be separated by water, a closed border or roads without truck access.',
    hint: 'Try a different start or destination, or pick places on the same road network.',
    action: 'edit',
  },
  'no-location': {
    title: () => 'We couldn’t find that place',
    body: null, // the server message names the place that failed
    hint: 'Check the spelling, add a state or country, or pick a suggestion from the list.',
    action: 'edit',
  },
  network: {
    title: () => 'Can’t reach the routing service',
    body: 'Your connection or our server is down, so no routes could be loaded.',
    hint: 'Check your connection, then try again.',
    action: 'retry',
  },
  'rate-limited': {
    title: () => 'Too many trips planned at once',
    body: 'The routing service is limiting requests for a moment.',
    hint: 'Wait a few seconds, then try again.',
    action: 'retry',
  },
  server: {
    title: () => 'Something went wrong planning this trip',
    body: null,
    hint: 'This is usually temporary. Try again in a moment.',
    action: 'retry',
  },
};

function LoadingState({ request }) {
  const reducedMotion = usePrefersReducedMotion();
  const [stage, setStage] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setStage((current) => Math.min(current + 1, LOADING_STAGES.length - 1)), STAGE_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="map-state loading" role="status" aria-live="polite" aria-busy="true">
      <div className="map-state-card">
        <LoadingScene reducedMotion={reducedMotion} />
        <h2 className="map-state-title">
          {request ? (
            <>
              Planning <span>{shortName(request.origin)}</span> → <span>{shortName(request.destination)}</span>
            </>
          ) : (
            'Planning your trip'
          )}
        </h2>
        <p className="map-state-stage" key={stage}>
          {LOADING_STAGES[stage]}…
        </p>
        <div className="stage-dots" aria-hidden="true">
          {LOADING_STAGES.map((label, index) => (
            <span key={label} className={index < stage ? 'done' : index === stage ? 'active' : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ErrorState({ error, request, onRetry, onEditTrip = focusTripForm }) {
  const copy = ERROR_COPY[error.kind] ?? ERROR_COPY.server;
  const Scene = error.kind === 'no-route' ? NoRouteScene : error.kind === 'no-location' ? NoLocationScene : OfflineScene;
  const body = copy.body ?? error.message;

  return (
    <div className={`map-state error ${error.kind}`} role="alert">
      <div className="map-state-card">
        <Scene kind={error.kind} />
        <h2 className="map-state-title">{copy.title(request)}</h2>
        <p className="map-state-body">{body}</p>
        <p className="map-state-hint">{copy.hint}</p>
        <div className="map-state-actions">
          {copy.action === 'edit' ? (
            <>
              <button type="button" className="primary-button" onClick={onEditTrip}>
                Change start or destination
              </button>
              <button type="button" className="ghost-button" onClick={onRetry}>
                Try again
              </button>
            </>
          ) : (
            <>
              <button type="button" className="primary-button" onClick={onRetry}>
                Try again
              </button>
              <button type="button" className="ghost-button" onClick={onEditTrip}>
                Edit trip
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Covers the map while a trip loads or after it fails, so the user never sees an empty
 * or stale map. Renders nothing when there is nothing to say.
 */
export default function MapStateOverlay({ loading, error, request, onRetry, onEditTrip }) {
  if (loading) return <LoadingState request={request} />;
  if (error && error.kind !== 'invalid') return <ErrorState error={error} request={request} onRetry={onRetry} onEditTrip={onEditTrip} />;
  return null;
}
