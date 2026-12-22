import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSound, toWav } from './public/sound.js';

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

test('toWav writes the header and interleaves clamped samples', () => {
  const wav = Buffer.from(toWav([Float32Array.of(0, 2), Float32Array.of(-1, 0.5)], 44100));
  assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 16) + wav.toString('latin1', 36, 40), 'RIFFWAVEfmt data');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.readUInt32LE(28), 44100 * 4);
  assert.equal(wav.readUInt32LE(40), 8);
  assert.deepEqual([0, 1, 2, 3].map((i) => wav.readInt16LE(44 + i * 2)), [0, -32767, 32767, 16383]);
});
