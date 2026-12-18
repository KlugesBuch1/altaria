// Sound styles: playback speed, whether pitch follows the speed, and reverb.
// Nightcore and slowed edits change pitch with speed, so presets turn pitch-keeping off.
export const STYLES = [
  { id: 'normal', label: 'Normal', rate: 1, keepPitch: true, reverb: false },
  { id: 'nightcore', label: 'Nightcore', rate: 1.25, keepPitch: false, reverb: false },
  { id: 'spedup', label: 'Sped up', rate: 1.15, keepPitch: false, reverb: false },
  { id: 'slowed', label: 'Slowed', rate: 0.85, keepPitch: false, reverb: false },
  { id: 'slowedreverb', label: 'Slowed + reverb', rate: 0.8, keepPitch: false, reverb: true },
  { id: 'daycore', label: 'Daycore', rate: 0.75, keepPitch: false, reverb: false },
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
  };
}
