/**
 * Short alert chimes made with the Web Audio API (no audio files to load).
 *
 * Each severity has its own pattern, so the driver can tell them apart without looking:
 *   info     - one soft tone
 *   warning  - two rising tones
 *   critical - four alternating tones (like a warning bell)
 *
 * Browsers only allow sound after the user has interacted with the page, so the audio
 * context is created/resumed on the first click or key press (see unlockAlertSound).
 */

// [frequency Hz, start s, duration s]
const PATTERNS = {
  info: [[880, 0, 0.22]],
  warning: [
    [660, 0, 0.16],
    [880, 0.18, 0.24],
  ],
  critical: [
    [988, 0, 0.14],
    [740, 0.17, 0.14],
    [988, 0.34, 0.14],
    [740, 0.51, 0.24],
  ],
};
const VOLUME = { info: 0.12, warning: 0.16, critical: 0.2 };
const WAVE = { info: 'sine', warning: 'sine', critical: 'triangle' };

let context = null;

function getContext() {
  if (context) return context;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null; // very old browsers: alerts stay silent
  context = new AudioContextClass();
  return context;
}

/** Call from a user gesture (click/key) so later alerts are allowed to make sound. */
export function unlockAlertSound() {
  const ctx = getContext();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

export function playAlertSound(severity = 'info') {
  const ctx = getContext();
  if (!ctx || ctx.state !== 'running') return; // not unlocked yet: stay silent rather than queue sounds

  const pattern = PATTERNS[severity] ?? PATTERNS.info;
  const start = ctx.currentTime + 0.02;
  const master = ctx.createGain();
  master.gain.value = VOLUME[severity] ?? VOLUME.info;
  master.connect(ctx.destination);

  for (const [frequency, offset, duration] of pattern) {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = WAVE[severity] ?? 'sine';
    oscillator.frequency.value = frequency;
    // Quick fade in/out so the tones don't click.
    const t0 = start + offset;
    envelope.gain.setValueAtTime(0.0001, t0);
    envelope.gain.exponentialRampToValueAtTime(1, t0 + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    oscillator.connect(envelope).connect(master);
    oscillator.start(t0);
    oscillator.stop(t0 + duration + 0.02);
  }
}
