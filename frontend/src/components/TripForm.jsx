import { useState } from 'react';
import PlaceInput from './PlaceInput';
import { toLocalInputValue } from '../utils/format';

const INTERVALS = [10, 25, 50];
const MAX_LOAD_LBS = 80000;
const MAX_HOURS_AHEAD = 48;
const EXAMPLE_TRIP = { origin: 'Chicago, IL', destination: 'Denver, CO' };

function defaultDeparture() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(0, 0, 0);
  return toLocalInputValue(date);
}

function validate(form) {
  if (!form.origin.trim() || !form.destination.trim()) return 'Enter both an origin and a destination.';
  if (form.origin.trim().toLowerCase() === form.destination.trim().toLowerCase()) {
    return 'Origin and destination must be different.';
  }
  const departure = new Date(form.departure);
  if (Number.isNaN(departure.getTime())) return 'Choose a departure date and time.';
  const hoursAhead = (departure.getTime() - Date.now()) / 3_600_000;
  if (hoursAhead < -0.25) return 'Departure time cannot be in the past.';
  if (hoursAhead > MAX_HOURS_AHEAD) return 'Departure must be within the next 48 hours (forecast window).';
  const load = Number(form.load);
  if (!Number.isFinite(load) || load < 1 || load > MAX_LOAD_LBS) return 'Load must be between 1 and 80,000 lb.';
  return null;
}

export default function TripForm({ onSubmit, loading }) {
  const [form, setForm] = useState({
    origin: '',
    destination: '',
    departure: defaultDeparture(),
    load: '40000',
    interval: '25',
  });
  const [formError, setFormError] = useState(null);
  // Picker hints only; the real check happens in validate() at submit time.
  const [departureBounds] = useState(() => {
    const now = new Date();
    return { min: toLocalInputValue(now), max: toLocalInputValue(new Date(now.getTime() + MAX_HOURS_AHEAD * 3_600_000)) };
  });

  const update = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));

  const handleSubmit = (event) => {
    event.preventDefault();
    const problem = validate(form);
    setFormError(problem);
    if (problem) return;
    onSubmit({
      origin: form.origin.trim(),
      destination: form.destination.trim(),
      departure_time: new Date(form.departure).toISOString(),
      load_lbs: Math.round(Number(form.load)),
      interval_miles: Number(form.interval),
    });
  };

  return (
    <form className="trip-form" onSubmit={handleSubmit} noValidate>
      <PlaceInput
        id="origin"
        label="Origin"
        value={form.origin}
        onChange={update('origin')}
        placeholder="e.g. Chicago, IL"
        disabled={loading}
      />
      <PlaceInput
        id="destination"
        label="Destination"
        value={form.destination}
        onChange={update('destination')}
        placeholder="e.g. Denver, CO"
        disabled={loading}
      />

      <div className="field">
        <label htmlFor="departure">Departure</label>
        <input
          id="departure"
          type="datetime-local"
          value={form.departure}
          min={departureBounds.min}
          max={departureBounds.max}
          onChange={(event) => update('departure')(event.target.value)}
          disabled={loading}
          required
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="load">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            min="1"
            max={MAX_LOAD_LBS}
            step="500"
            value={form.load}
            onChange={(event) => update('load')(event.target.value)}
            disabled={loading}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="interval">Weather every</label>
          <select
            id="interval"
            value={form.interval}
            onChange={(event) => update('interval')(event.target.value)}
            disabled={loading}
          >
            {INTERVALS.map((miles) => (
              <option key={miles} value={miles}>
                {miles} miles
              </option>
            ))}
          </select>
        </div>
      </div>

      {formError && <p className="form-error" role="alert">{formError}</p>}

      <button type="submit" className="primary-button" disabled={loading}>
        {loading ? 'Planning routes…' : 'Find safest route'}
      </button>
      <button
        type="button"
        className="link-button"
        disabled={loading}
        onClick={() => setForm((current) => ({ ...current, ...EXAMPLE_TRIP }))}
      >
        Fill example trip (Chicago → Denver)
      </button>
    </form>
  );
}
