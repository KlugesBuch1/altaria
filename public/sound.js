// Sound styles: playback speed, whether pitch follows the speed, reverb, distortion, and lofi (a tiny, muffled bad rip).
// Nightcore and slowed edits change pitch with speed, so presets turn pitch-keeping off.
export const STYLES = [
  { id: 'normal', label: 'Normal', rate: 1, keepPitch: true, reverb: false, distort: false, lofi: false },
  { id: 'nightcore', label: 'Nightcore', rate: 1.25, keepPitch: false, reverb: false, distort: false, lofi: false },
  { id: 'spedup', label: 'Sped up', rate: 1.15, keepPitch: false, reverb: false, distort: false, lofi: false },
  { id: 'slowed', label: 'Slowed', rate: 0.85, keepPitch: false, reverb: false, distort: false, lofi: false },
  { id: 'slowedreverb', label: 'Slowed + reverb', rate: 0.8, keepPitch: false, reverb: true, distort: false, lofi: false },
  { id: 'daycore', label: 'Daycore', rate: 0.75, keepPitch: false, reverb: false, distort: false, lofi: false },
  { id: 'distorted', label: 'Distorted', rate: 1.15, keepPitch: false, reverb: false, distort: true, lofi: false },
  { id: 'lowquality', label: 'Low quality', rate: 1.05, keepPitch: false, reverb: false, distort: false, lofi: true },
];
export const RATE_MIN = 0.5;
export const RATE_MAX = 1.5;

// Stored settings -> what the player applies. Unknown or broken values fall back to Normal.
export function resolveSound(saved) {
  const preset = STYLES.find((s) => s.id === saved?.style);
  if (preset) return { ...preset };
  if (saved?.style !== 'custom') return { ...STYLES[0] };
  const rate = Number(saved.rate);
  return {
    id: 'custom',
    label: 'Custom',
    rate: Number.isFinite(rate) ? Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(rate * 100) / 100)) : 1,
    keepPitch: saved.keepPitch !== false,
    reverb: !!saved.reverb,
    distort: !!saved.distort,
    lofi: !!saved.lofi,
  };
}

// Channels of samples (-1 to 1) -> the bytes of a 16-bit WAV file.
export function toWav(channels, sampleRate) {
  const n = channels.length, bytes = channels[0].length * n * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, n, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * n * 2, true);
  view.setUint16(32, n * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, bytes, true);
  channels.forEach((samples, ch) => {
    for (let i = 0; i < samples.length; i++) view.setInt16(44 + (i * n + ch) * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  });
  return view.buffer;
}
