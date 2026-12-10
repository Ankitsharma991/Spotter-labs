/** Moves the user to the trip form's first field, e.g. from an error screen on the map. */
export function focusTripForm() {
  const input = document.getElementById('origin');
  if (!input) return;
  input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  input.focus({ preventScroll: true });
  input.select?.();
}
