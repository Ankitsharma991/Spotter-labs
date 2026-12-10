/**
 * Turns the API's corridor grid into smooth weather images (one per forecast hour).
 *
 * The backend samples weather on a regular lat/lng grid. Each frame is a small image at
 * SCALE pixels per grid cell, bilinearly interpolated between cell centres. Image rows are
 * evenly spaced in Web Mercator (the map's projection) so the colours line up with the map.
 * Leaflet stretches the image over the corridor's bounds, and the browser's smoothing does
 * the rest. Cells outside the corridor are transparent, so the field fades out at its edge.
 */
import { RISK_LEVELS } from './risk';

/** Same band edges as the backend risk table, so colours line up with checkpoint risk. */
export const HEAT_METRICS = {
  risk: {
    key: 'risk',
    label: 'Risk',
    field: 'scores',
    toLevel: (score) => score * 4,
    legend: RISK_LEVELS.map((level, i) => ({ at: i, label: level.label })),
  },
  wind: {
    key: 'wind',
    label: 'Wind',
    field: 'wind',
    edges: [0, 25, 35, 45, 55],
    unit: 'mph',
    legend: [0, 25, 35, 45, 55].map((v, i) => ({ at: i, label: i === 4 ? '55+ mph' : String(v) })),
  },
  rain: {
    key: 'rain',
    label: 'Rain',
    field: 'rain',
    edges: [0, 0.1, 0.25, 0.5, 1.0],
    unit: 'in/hr',
    legend: [0, 0.1, 0.25, 0.5, 1.0].map((v, i) => ({ at: i, label: i === 4 ? '1.0+ in/hr' : String(v) })),
  },
  snow: {
    key: 'snow',
    label: 'Snow',
    field: 'snow',
    edges: [0, 0.5, 1, 2, 3],
    unit: 'in/hr',
    legend: [0, 0.5, 1, 2, 3].map((v, i) => ({ at: i, label: i === 4 ? '3+ in/hr' : String(v) })),
  },
};

/** Value -> 0..4 risk scale (0 calm, 1 Moderate, 2 High, 3 Severe, 4 No Travel). */
export function toLevel(metric, value) {
  if (metric.toLevel) return Math.min(Math.max(metric.toLevel(value), 0), 4);
  const { edges } = metric;
  if (value >= edges[edges.length - 1]) return 4;
  for (let i = 1; i < edges.length; i += 1) {
    if (value < edges[i]) return i - 1 + (value - edges[i - 1]) / (edges[i] - edges[i - 1]);
  }
  return 4;
}

// Colour stops on the 0..4 scale. Inside the Low band the colour still moves from pale to
// green, so calm-but-breezy areas remain distinguishable; each higher band has its own hue.
const COLOR_STOPS = [
  [0.0, '#d7f0de'],
  [0.95, '#2fa44f'],
  [1.0, '#eab308'],
  [1.95, '#f59e0b'],
  [2.0, '#f97316'],
  [2.95, '#ea580c'],
  [3.0, '#dc2626'],
  [3.95, '#b91c1c'],
  [4.0, '#7e22ce'],
];

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function colorAt(level) {
  for (let i = 1; i < COLOR_STOPS.length; i += 1) {
    const [l1, c1] = COLOR_STOPS[i];
    if (level <= l1) {
      const [l0, c0] = COLOR_STOPS[i - 1];
      const t = l1 === l0 ? 1 : (level - l0) / (l1 - l0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return a.map((v, k) => Math.round(v + (b[k] - v) * t));
    }
  }
  return hexToRgb(COLOR_STOPS[COLOR_STOPS.length - 1][1]);
}

// Lookup table: 401 colours for levels 0.00 .. 4.00.
const LUT_STEPS = 400;
const COLOR_LUT = Array.from({ length: LUT_STEPS + 1 }, (_, i) => colorAt((i / LUT_STEPS) * 4));

/** CSS gradient for the legend bar, built from the same stops as the map. */
export const LEGEND_GRADIENT = `linear-gradient(to right, ${COLOR_STOPS.map(
  ([level, color]) => `${color} ${(level / 4) * 100}%`,
).join(', ')})`;

const FILL_ALPHA = 215; // 0..255; the layer's CSS opacity softens it further
const SCALE = 4; // image pixels per grid cell in each direction

const mercatorY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const inverseMercatorY = (y) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;

/** Precompute everything that doesn't change between hours. */
export function buildRasterLayout(heatmap) {
  const { grid, cells } = heatmap;
  const [originLat, originLng] = grid.origin;
  const { lat_step: latStep, lng_step: lngStep } = grid;

  let iMin = Infinity;
  let iMax = -Infinity;
  let jMin = Infinity;
  let jMax = -Infinity;
  for (const [i, j] of cells) {
    iMin = Math.min(iMin, i);
    iMax = Math.max(iMax, i);
    jMin = Math.min(jMin, j);
    jMax = Math.max(jMax, j);
  }
  const rows = iMax - iMin + 1;
  const cols = jMax - jMin + 1;

  // index[row * cols + col] -> position in the API arrays, or -1 outside the corridor
  const index = new Int32Array(rows * cols).fill(-1);
  cells.forEach(([i, j], k) => {
    index[(i - iMin) * cols + (j - jMin)] = k;
  });

  const south = originLat + iMin * latStep - latStep / 2;
  const north = originLat + iMax * latStep + latStep / 2;
  const west = originLng + jMin * lngStep - lngStep / 2;
  const east = originLng + jMax * lngStep + lngStep / 2;

  // Output rows are evenly spaced in Mercator y; remember which (fractional) grid row each samples.
  const outRows = rows * SCALE;
  const outCols = cols * SCALE;
  const yNorth = mercatorY(north);
  const ySouth = mercatorY(south);
  const rowSource = new Float32Array(outRows);
  for (let r = 0; r < outRows; r += 1) {
    const lat = inverseMercatorY(yNorth - ((r + 0.5) / outRows) * (yNorth - ySouth));
    rowSource[r] = (lat - (originLat + iMin * latStep)) / latStep;
  }

  // Output columns map linearly to grid columns (longitude is linear in Mercator).
  const colSource = new Float32Array(outCols);
  for (let x = 0; x < outCols; x += 1) colSource[x] = (x + 0.5) / SCALE - 0.5;

  return {
    cols,
    rows,
    outRows,
    outCols,
    colSource,
    index,
    rowSource,
    bounds: [
      [south, west],
      [north, east],
    ],
    iMin,
    jMin,
    originLat,
    originLng,
    latStep,
    lngStep,
  };
}

function valueAt(layout, values, row, col) {
  if (row < 0 || row >= layout.rows || col < 0 || col >= layout.cols) return null;
  const k = layout.index[row * layout.cols + col];
  if (k < 0) return null;
  const v = values[k];
  return v === null || v === undefined ? null : v;
}

const smoothstep = (x) => x * x * (3 - 2 * x);

/** Pixels for one forecast hour. `values` is the API array for that hour (one per cell). */
export function renderFrame(layout, values, metric) {
  const { outCols, outRows, rowSource, colSource } = layout;
  const pixels = new Uint8ClampedArray(outCols * outRows * 4);

  for (let y = 0; y < outRows; y += 1) {
    const fr = rowSource[y];
    const r0 = Math.floor(fr);
    const ty = fr - r0;
    for (let x = 0; x < outCols; x += 1) {
      const fc = colSource[x];
      const c0 = Math.floor(fc);
      const tx = fc - c0;

      // Bilinear interpolation over the four surrounding cell centres, skipping cells outside
      // the corridor. The summed weight of the cells that exist drives the edge fade.
      let sum = 0;
      let weight = 0;
      const corners = [
        [r0, c0, (1 - ty) * (1 - tx)],
        [r0, c0 + 1, (1 - ty) * tx],
        [r0 + 1, c0, ty * (1 - tx)],
        [r0 + 1, c0 + 1, ty * tx],
      ];
      for (const [row, col, w] of corners) {
        if (w === 0) continue;
        const v = valueAt(layout, values, row, col);
        if (v === null) continue;
        sum += v * w;
        weight += w;
      }
      if (weight === 0) continue; // outside the corridor: stays transparent

      const level = toLevel(metric, sum / weight);
      const [red, green, blue] = COLOR_LUT[Math.round((level / 4) * LUT_STEPS)];
      const p = (y * outCols + x) * 4;
      pixels[p] = red;
      pixels[p + 1] = green;
      pixels[p + 2] = blue;
      pixels[p + 3] = Math.round(FILL_ALPHA * smoothstep(Math.min(weight * 1.4, 1)));
    }
  }
  return new ImageData(pixels, outCols, outRows);
}

/** Index of the grid cell under a lat/lng, or -1 if outside the corridor. */
export function cellIndexAt(layout, lat, lng) {
  const i = Math.round((lat - layout.originLat) / layout.latStep) - layout.iMin;
  const j = Math.round((lng - layout.originLng) / layout.lngStep) - layout.jMin;
  if (i < 0 || j < 0 || i >= layout.rows || j >= layout.cols) return -1;
  return layout.index[i * layout.cols + j];
}

const HOUR_MS = 3_600_000;

/**
 * "When the truck passes" mode: for every grid cell, the forecast hour (index into the
 * heatmap arrays) at which a truck reaches the nearest checkpoint, on any route. This is
 * the same hour the checkpoint itself is scored at, so the colour around each checkpoint
 * matches the checkpoint. Cells reached outside the 0-48h window get -1 (not drawn).
 */
export function etaHourByCell(heatmap, routes) {
  const start = new Date(heatmap.start_time).getTime();
  const last = heatmap.times.length - 1;
  const checkpoints = routes.flatMap((route) => route.checkpoints);
  const cosLat = Math.cos((heatmap.grid.origin[0] * Math.PI) / 180);

  return Int16Array.from(heatmap.points, ([lat, lng]) => {
    let best = null;
    let bestDistance = Infinity;
    for (const checkpoint of checkpoints) {
      // Equirectangular distance is plenty to find the nearest checkpoint.
      const dy = checkpoint.lat - lat;
      const dx = (checkpoint.lng - lng) * cosLat;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = checkpoint;
      }
    }
    if (!best) return -1;
    const hour = Math.round((new Date(best.eta).getTime() - start) / HOUR_MS);
    return hour >= 0 && hour <= last ? hour : -1;
  });
}

/** One value per cell, each read at its own forecast hour (-1 -> no value). */
export function valuesAtCellHours(heatmap, field, cellHours) {
  return Array.from(cellHours, (hour, k) => (hour < 0 ? null : heatmap[field][hour][k]));
}
