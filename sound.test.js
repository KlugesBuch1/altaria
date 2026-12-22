import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSound, stretch, toWav } from './public/sound.js';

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

test('stretch changes the length but not the pitch or loudness', () => {
  const tone = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / 44100));
  for (const rate of [0.5, 0.8, 1.25, 1.5]) {
    const [out] = stretch([tone], rate, 44100);
    assert.equal(out.length, Math.floor(44100 / rate));
    const body = out.subarray(2000, out.length - 4000);
    const ups = body.filter((x, i) => i && body[i - 1] < 0 && x >= 0).length;
    assert.ok(Math.abs(ups / (body.length / 44100) - 440) < 5, `pitch at ${rate}×`);
    const rms = Math.sqrt(body.reduce((sum, x) => sum + x * x, 0) / body.length);
    assert.ok(Math.abs(rms - Math.SQRT1_2) < 0.03, `loudness at ${rate}×: ${rms}`);
  }
});
