import { useEffect, useMemo, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { buildRasterLayout, cellIndexAt, renderFrame, valuesAtCellHours } from '../utils/heatmapRaster';
import { riskInfo, RISK_LEVELS } from '../utils/risk';
import { formatTime } from '../utils/format';

/**
 * Leaflet's ImageOverlay already handles positioning, panning and zoom animation for an
 * element stretched over geographic bounds. We swap its <img> for a <canvas> so a new
 * frame is a synchronous putImageData (no image decoding, no flicker).
 */
const CanvasOverlay = L.ImageOverlay.extend({
  _initImage() {
    const canvas = L.DomUtil.create('canvas', 'leaflet-image-layer weather-raster');
    if (this._zoomAnimated) L.DomUtil.addClass(canvas, 'leaflet-zoom-animated');
    canvas.onselectstart = L.Util.falseFn;
    canvas.onmousemove = L.Util.falseFn;
    this._image = canvas;
  },
});

const levelKey = (score) => RISK_LEVELS[Math.min(Math.floor(score * 4), 4)].key;

function readoutHtml(heatmap, hour, k, mode) {
  if (hour < 0) return '<span class="muted">Truck passes here after the 48h forecast window</span>';
  const score = heatmap.scores[hour][k];
  if (score === null) return '<span class="muted">No forecast for this hour</span>';
  const risk = riskInfo(levelKey(score));
  const when = mode === 'eta' ? `When truck passes · ${formatTime(heatmap.times[hour])}` : formatTime(heatmap.times[hour]);
  return `
    <div class="readout-risk"><span class="dot" style="background:${risk.color}"></span>${risk.label} risk</div>
    <div class="readout-when">${when}</div>
    <div class="readout-grid">
      <span>Wind</span><b>${Math.round(heatmap.wind[hour][k])} mph</b>
      <span>Rain</span><b>${heatmap.rain[hour][k].toFixed(2)} in/hr</b>
      <span>Snow</span><b>${heatmap.snow[hour][k].toFixed(2)} in/hr</b>
    </div>`;
}

/**
 * mode "eta":  each area shows the forecast for the hour the truck passes it (static,
 *              consistent with the checkpoint colours).
 * mode "hour": the whole corridor at one forecast hour (driven by the 0-48h slider).
 */
export default function WeatherRasterLayer({ heatmap, metric, hour, mode, cellHours, visible }) {
  const map = useMap();
  const layout = useMemo(() => buildRasterLayout(heatmap), [heatmap]);

  // Slider mode: every hour is rendered once per metric, so scrubbing only copies pixels.
  const hourFrames = useMemo(
    () => (mode === 'hour' ? heatmap.times.map((_, h) => renderFrame(layout, heatmap[metric.field][h], metric)) : null),
    [heatmap, layout, metric, mode],
  );
  const etaFrame = useMemo(
    () => (mode === 'eta' ? renderFrame(layout, valuesAtCellHours(heatmap, metric.field, cellHours), metric) : null),
    [heatmap, layout, metric, mode, cellHours],
  );
  const frame = mode === 'eta' ? etaFrame : hourFrames[hour];

  const layerRef = useRef(null);
  const readoutState = useRef({ hour, mode, cellHours });
  useEffect(() => {
    readoutState.current = { hour, mode, cellHours };
  }, [hour, mode, cellHours]);

  useEffect(() => {
    // Own pane between the tiles (200) and the routes (400), blended with "multiply" so roads
    // and labels on the basemap stay readable through the colour.
    if (!map.getPane('weather')) {
      const pane = map.createPane('weather');
      pane.style.zIndex = 350;
      pane.classList.add('weather-pane');
    }
    const layer = new CanvasOverlay('', layout.bounds, { opacity: 0.85, interactive: false, pane: 'weather' });
    layerRef.current = layer;
    return () => {
      layer.remove();
      layerRef.current = null;
    };
  }, [map, layout]);

  // Show/hide and draw the current frame.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    if (!visible) {
      layer.remove();
      return;
    }
    if (!map.hasLayer(layer)) layer.addTo(map);
    const canvas = layer.getElement();
    if (canvas.width !== frame.width) canvas.width = frame.width;
    if (canvas.height !== frame.height) canvas.height = frame.height;
    canvas.getContext('2d').putImageData(frame, 0, 0);
  }, [map, visible, frame, layout]);

  // Hover readout: the forecast values of the grid cell under the cursor. Hidden while a
  // checkpoint (or other hover) tooltip is open, so the two never compete.
  useEffect(() => {
    if (!visible) return undefined;
    const readout = L.DomUtil.create('div', 'heat-readout', map.getContainer());
    let pending = null;
    let featureTooltipOpen = false;

    const hide = () => {
      readout.style.display = 'none';
    };
    const onMove = (event) => {
      if (pending) cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const k = cellIndexAt(layout, event.latlng.lat, event.latlng.lng);
        if (featureTooltipOpen || k < 0) {
          hide();
          return;
        }
        const state = readoutState.current;
        const cellHour = state.mode === 'eta' ? state.cellHours[k] : state.hour;
        readout.innerHTML = readoutHtml(heatmap, cellHour, k, state.mode);
        readout.style.display = 'block';
        readout.style.transform = `translate(${event.containerPoint.x + 16}px, ${event.containerPoint.y + 16}px)`;
      });
    };
    const onTooltipOpen = (event) => {
      if (event.tooltip.options.permanent) return; // route labels are always open
      featureTooltipOpen = true;
      hide();
    };
    const onTooltipClose = (event) => {
      if (!event.tooltip.options.permanent) featureTooltipOpen = false;
    };

    map.on('mousemove', onMove);
    map.on('mouseout', hide);
    map.on('tooltipopen', onTooltipOpen);
    map.on('tooltipclose', onTooltipClose);
    return () => {
      if (pending) cancelAnimationFrame(pending);
      map.off('mousemove', onMove);
      map.off('mouseout', hide);
      map.off('tooltipopen', onTooltipOpen);
      map.off('tooltipclose', onTooltipClose);
      readout.remove();
    };
  }, [map, visible, layout, heatmap]);

  return null;
}
