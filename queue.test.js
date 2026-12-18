import test from 'node:test';
import assert from 'node:assert/strict';
import { shuffleFrom, nextIndex, move } from './public/queue.js';

test('shuffle keeps every track and puts the chosen one first', () => {
  const list = [1, 2, 3, 4, 5];
  const out = shuffleFrom(list, 2);
  assert.equal(out[0], 3);
  assert.deepEqual([...out].sort(), list);
  assert.deepEqual(list, [1, 2, 3, 4, 5]); // input untouched
});

test('repeat modes', () => {
  assert.equal(nextIndex(0, 3, 'off', true), 1);
  assert.equal(nextIndex(2, 3, 'off', true), null);
  assert.equal(nextIndex(2, 3, 'all', true), 0);
  assert.equal(nextIndex(1, 3, 'one', true), 1);
  assert.equal(nextIndex(1, 3, 'one', false), 2); // the next button still skips
  assert.equal(nextIndex(0, 0, 'all', true), null);
});

test('move tracks the playing index', () => {
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 0, 3, 2), { list: ['b', 'c', 'd', 'a'], playing: 1 });
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 3, 0, 2), { list: ['d', 'a', 'b', 'c'], playing: 3 });
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 2, 0, 2), { list: ['c', 'a', 'b', 'd'], playing: 0 });
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 3, 1, 0), { list: ['a', 'd', 'b', 'c'], playing: 0 });
});
