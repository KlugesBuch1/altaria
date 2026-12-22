import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSound } from './public/sound.js';

test('presets, custom and bad input', () => {
  assert.equal(resolveSound({ style: 'nightcore' }).rate, 1.25);
  assert.equal(resolveSound({ style: 'nightcore' }).keepPitch, false);
  assert.equal(resolveSound({ style: 'slowedreverb' }).reverb, true);
  assert.equal(resolveSound({ style: 'distorted' }).distort, true);
  assert.equal(resolveSound({ style: 'custom', distort: true }).distort, true);
  assert.equal(resolveSound({ style: 'lowquality' }).lofi, true);
  assert.equal(resolveSound({ style: 'custom', lofi: true }).lofi, true);
  assert.equal(resolveSound(null).id, 'normal');
  assert.equal(resolveSound({ style: 'nope' }).id, 'normal');
  assert.deepEqual(resolveSound({ style: 'custom', rate: 3, keepPitch: false, reverb: 1 }),
    { id: 'custom', label: 'Custom', rate: 1.5, keepPitch: false, reverb: true, distort: false, lofi: false });
  assert.equal(resolveSound({ style: 'custom', rate: 'x' }).rate, 1);
  assert.equal(resolveSound({ style: 'custom', rate: 0.123 }).rate, 0.5);
});
