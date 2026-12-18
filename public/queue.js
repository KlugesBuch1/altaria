// Pure queue helpers, kept out of app.js so they can be tested in Node.

// The chosen track first, the rest in random order.
export function shuffleFrom(list, start, random = Math.random) {
  const rest = list.filter((_, i) => i !== start);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [list[start], ...rest];
}

// Where to go after the current track. null means stop.
export function nextIndex(index, length, repeat, auto) {
  if (auto && repeat === 'one') return index;
  if (index + 1 < length) return index + 1;
  return repeat === 'all' && length ? 0 : null;
}

// Moves one item; returns the new list and where the playing index went.
export function move(list, from, to, playing) {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  let now = playing;
  if (from === playing) now = to;
  else if (from < playing && to >= playing) now--;
  else if (from > playing && to <= playing) now++;
  return { list: out, playing: now };
}
