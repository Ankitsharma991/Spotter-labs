import { useEffect, useState } from 'react';
import { searchPlaces } from '../api/client';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const MIN_QUERY_LENGTH = 3;

/**
 * Text input with place suggestions from the geocoding endpoint.
 * onCommit(value) fires when the user is done with the field: a suggestion was picked or the
 * field lost focus. Half-typed text ("Chi") is never committed while the user is still typing.
 */
export default function PlaceInput({ id, label, value, onChange, onCommit, placeholder, disabled }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const query = useDebouncedValue(value, 300).trim();
  const searchable = open && query.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!searchable) return undefined;
    const controller = new AbortController();
    searchPlaces(query, controller.signal)
      .then((results) => {
        setSuggestions(results);
        setActiveIndex(-1);
      })
      .catch(() => setSuggestions([])); // suggestions are optional; typing still works
    return () => controller.abort();
  }, [query, searchable]);

  const choose = (place) => {
    onChange(place.name);
    onCommit?.(place.name);
    setOpen(false);
    setSuggestions([]);
  };

  const handleKeyDown = (event) => {
    if (!open || !suggestions.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      choose(suggestions[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  const showList = searchable && suggestions.length > 0;

  return (
    <div className="field place-input">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={(event) => {
          onCommit?.(event.target.value);
          setTimeout(() => setOpen(false), 150);
        }}
        onKeyDown={handleKeyDown}
        required
      />
      {showList && (
        <ul id={`${id}-list`} className="suggestions" role="listbox">
          {suggestions.map((place, index) => (
            <li
              key={`${place.lat},${place.lng},${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={index === activeIndex ? 'active' : ''}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
            >
              {place.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
