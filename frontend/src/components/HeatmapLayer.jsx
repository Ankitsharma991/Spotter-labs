import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import { HeatLayer } from 'leaflet.heat';
import { HEAT_GRADIENT } from '../utils/risk';

const MILES_PER_DEGREE_LAT = 69;

/**
 * Canvas heatmap. The Leaflet layer is created once; when the slider moves we only
 * swap its points (setLatLngs), and leaflet.heat batches redraws into one animation frame.
 */
export default function HeatmapLayer({ points, stepMiles, visible }) {
  const map = useMap();
  const layerRef = useRef(null);

  useEffect(() => {
    const layer = new HeatLayer([], {
      max: 1,
      maxZoom: 0, // don't fade intensity when zoomed out - scores are absolute
      minOpacity: 0.15,
      gradient: HEAT_GRADIENT,
      pane: 'overlayPane',
    });
    layerRef.current = layer;
    return () => {
      layer.remove();
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (visible) layer.addTo(map);
    else layer.remove();
  }, [map, visible]);

  // Keep blob size matched to the grid spacing so the corridor looks continuous at every zoom.
  useEffect(() => {
    const layer = layerRef.current;
    const updateRadius = () => {
      const center = map.getCenter();
      const zoom = map.getZoom();
      const a = map.project(center, zoom);
      const b = map.project([center.lat + stepMiles / MILES_PER_DEGREE_LAT, center.lng], zoom);
      const stepPx = Math.abs(a.y - b.y);
      // A small core with a wide blur blends neighbouring cells into a smooth band.
      const radius = Math.min(Math.max(stepPx * 0.45, 3), 100);
      layer.setOptions({ radius, blur: Math.max(stepPx * 0.85, 4) });
    };
    updateRadius();
    map.on('zoomend', updateRadius);
    return () => map.off('zoomend', updateRadius);
  }, [map, stepMiles]);

  useEffect(() => {
    layerRef.current.setLatLngs(points);
  }, [points]);

  return null;
}
