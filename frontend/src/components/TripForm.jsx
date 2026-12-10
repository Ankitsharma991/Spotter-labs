import { useCallback, useEffect, useRef, useState } from 'react';
import PlaceInput from './PlaceInput';
import { toLocalInputValue } from '../utils/format';

const INTERVALS = [10, 25, 50];
const MAX_LOAD_LBS = 80000;
const MAX_HOURS_AHEAD = 48;
const EXAMPLE_TRIP = { origin: 'Chicago, IL', destination: 'Denver, CO' };
// Wait this long after the last edit before re-planning automatically.
export const AUTO_PLAN_DELAY_MS = 800;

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

function toRequest(form) {
  return {
    origin: form.origin.trim(),
    destination: form.destination.trim(),
    departure_time: new Date(form.departure).toISOString(),
    load_lbs: Math.round(Number(form.load)),
    interval_miles: Number(form.interval),
  };
}

const sameText = (a, b) => a.trim() === b.trim();

/**
 * Trip form. Besides the submit button, the trip is re-planned automatically AUTO_PLAN_DELAY_MS
 * after the last edit, as long as the form is complete, valid and different from the trip
 * already planned. Place fields only count once the user is done with them (suggestion picked
 * or field left), so typing "Chi" on the way to "Chicago" never starts a search.
 */
export default function TripForm({ onSubmit, loading }) {
  const [form, setForm] = useState({
    origin: '',
    destination: '',
    departure: defaultDeparture(),
    load: '40000',
    interval: '25',
  });
  // Place values the user has finished editing (see PlaceInput onCommit).
  const [committed, setCommitted] = useState({ origin: '', destination: '' });
  // Key of the last trip sent to the API; the form is "dirty" when it differs from this.
  const [submittedKey, setSubmittedKey] = useState(null);
  const [attempted, setAttempted] = useState(false);
  // Picker hints only; the real check happens in validate() at submit time.
  const [departureBounds] = useState(() => {
    const now = new Date();
    return { min: toLocalInputValue(now), max: toLocalInputValue(new Date(now.getTime() + MAX_HOURS_AHEAD * 3_600_000)) };
  });

  const update = (field) => (value) => setForm((current) => ({ ...current, [field]: value }));
  const commit = (field) => (value) => setCommitted((current) => ({ ...current, [field]: value }));
  const setPlaces = (places) => {
    setForm((current) => ({ ...current, ...places }));
    setCommitted(places);
  };

  const problem = validate(form);
  const placesSettled =
    form.origin.trim() !== '' &&
    form.destination.trim() !== '' &&
    sameText(form.origin, committed.origin) &&
    sameText(form.destination, committed.destination);
  // Show validation once the user tried to submit, or once both places are filled in.
  const shownError = attempted || placesSettled ? problem : null;

  const requestKey = problem ? null : JSON.stringify(toRequest(form));
  const autoKey = placesSettled ? requestKey : null;
  const dirty = autoKey !== null && autoKey !== submittedKey;

  // Parent re-renders (e.g. the forecast animation) must not restart the debounce timer,
  // so the latest onSubmit is read from a ref instead of being an effect dependency.
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
  });

  const submit = useCallback((key) => {
    setSubmittedKey(key);
    onSubmitRef.current(JSON.parse(key));
  }, []);

  // Debounced auto-plan: every edit restarts the timer, so only the final state is sent.
  useEffect(() => {
    if (!dirty) return undefined;
    const timer = setTimeout(() => submit(autoKey), AUTO_PLAN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [dirty, autoKey, submit]);

  const handleSubmit = (event) => {
    event.preventDefault();
    setAttempted(true);
    if (!requestKey) return;
    setCommitted({ origin: form.origin, destination: form.destination });
    submit(requestKey);
  };

  return (
    <form className="trip-form" onSubmit={handleSubmit} noValidate>
      <div className="places">
        <PlaceInput
          id="origin"
          label="Origin"
          value={form.origin}
          onChange={update('origin')}
          onCommit={commit('origin')}
          placeholder="e.g. Chicago, IL"
        />
        <button
          type="button"
          className="swap-button"
          onClick={() => setPlaces({ origin: form.destination, destination: form.origin })}
          aria-label="Swap origin and destination"
          title="Swap origin and destination"
        >
          ⇅
        </button>
        <PlaceInput
          id="destination"
          label="Destination"
          value={form.destination}
          onChange={update('destination')}
          onCommit={commit('destination')}
          placeholder="e.g. Denver, CO"
        />
      </div>

      <div className="field">
        <label htmlFor="departure">Departure</label>
        <input
          id="departure"
          type="datetime-local"
          value={form.departure}
          min={departureBounds.min}
          max={departureBounds.max}
          onChange={(event) => update('departure')(event.target.value)}
          required
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="load">Load weight</label>
          <div className="input-suffix">
            <input
              id="load"
              type="number"
              min="1"
              max={MAX_LOAD_LBS}
              step="500"
              value={form.load}
              onChange={(event) => update('load')(event.target.value)}
              required
            />
            <span>lb</span>
          </div>
        </div>
        <div className="field">
          <span className="field-label" id="interval-label">Check weather every</span>
          <div className="segmented" role="radiogroup" aria-labelledby="interval-label">
            {INTERVALS.map((miles) => (
              <button
                key={miles}
                type="button"
                role="radio"
                aria-checked={form.interval === String(miles)}
                className={form.interval === String(miles) ? 'active' : ''}
                onClick={() => update('interval')(String(miles))}
              >
                {miles} mi
              </button>
            ))}
          </div>
        </div>
      </div>

      {shownError && <p className="form-error" role="alert">{shownError}</p>}

      <button type="submit" className="primary-button" disabled={loading && !dirty}>
        {loading ? (
          <>
            <span className="button-spinner" aria-hidden="true" /> Planning routes…
          </>
        ) : (
          'Find safest route'
        )}
      </button>
      <div className="form-footer">
        <button type="button" className="link-button" onClick={() => setPlaces(EXAMPLE_TRIP)}>
          Fill example trip (Chicago → Denver)
        </button>
        <span className={`auto-hint${dirty ? ' pending' : ''}`} aria-live="polite">
          {dirty ? 'Updating routes…' : 'Routes update as you edit'}
        </span>
      </div>
    </form>
  );
}
