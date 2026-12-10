import { useState } from 'react';
import { LAYERS } from '../utils/insights';

/** Show/hide each kind of map information. Counts are for the selected route. */
export default function LayerMenu({ layers, onChange, counts, stopsStatus, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="map-card layer-menu">
      <button type="button" className="layer-menu-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className="map-card-title">Map layers</span>
        <svg viewBox="0 0 16 16" aria-hidden="true" className={open ? 'open' : ''}>
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <ul className="layer-list">
          {LAYERS.map((layer) => {
            const count = counts[layer.key];
            const loading = count === undefined && stopsStatus === 'loading';
            return (
              <li key={layer.key}>
                <label className="layer-item">
                  <input
                    type="checkbox"
                    checked={layers[layer.key]}
                    onChange={(event) => onChange({ ...layers, [layer.key]: event.target.checked })}
                  />
                  <span className="layer-icon" aria-hidden="true">{layer.icon}</span>
                  <span className="layer-label">{layer.label}</span>
                  <span className="layer-count">{loading ? '…' : (count ?? 0)}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
