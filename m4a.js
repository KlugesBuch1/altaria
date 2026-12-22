// Repacks the fragmented MP4 pieces of an HLS audio stream into one ordinary .m4a.
// Safari does not run Web Audio on HLS, but it does on a plain file.
const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const u32 = (...values) => {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32BE(v, i * 4));
  return b;
};

function* boxes(buf) {
  for (let at = 0; at + 8 <= buf.length;) {
    const size = buf.readUInt32BE(at);
    if (size < 8 || at + size > buf.length) throw new Error('Broken MP4 box');
    yield { type: buf.toString('latin1', at + 4, at + 8), at, raw: buf.subarray(at, at + size), body: buf.subarray(at + 8, at + size) };
    at += size;
  }
}
function find(buf, ...path) {
  let hit;
  for (const type of path) {
    hit = [...boxes(hit?.body ?? buf)].find((b) => b.type === type);
    if (!hit) throw new Error(`No ${type} box`);
  }
  return hit;
}
// Copies a version 0 header box with its duration (at `offset` in the body) filled in.
function withDuration(b, offset, value) {
  if (b.body[0] !== 0) throw new Error(`Unsupported ${b.type} version`);
  const raw = Buffer.from(b.raw);
  raw.writeUInt32BE(value, 8 + offset);
  return raw;
}

// One segment: its audio bytes, and the size and duration of every sample in them.
function readSegment(seg, trex) {
  const moof = find(seg, 'moof');
  const traf = find(moof.body, 'traf').body;
  const tfhd = find(traf, 'tfhd').body;
  const flags = tfhd.readUInt32BE(0) & 0xffffff;
  let at = 8 + (flags & 0x1 ? 8 : 0) + (flags & 0x2 ? 4 : 0);
  const defDuration = flags & 0x8 ? tfhd.readUInt32BE((at += 4) - 4) : trex.duration;
  const defSize = flags & 0x10 ? tfhd.readUInt32BE(at) : trex.size;

  const samples = [];
  const data = [];
  for (const { type, body } of boxes(traf)) {
    if (type !== 'trun') continue;
    const f = body.readUInt32BE(0) & 0xffffff;
    if (!(f & 0x1) || flags & 0x1) throw new Error('Unsupported fragment layout');
    const start = moof.at + body.readInt32BE(8);
    let p = 12 + (f & 0x4 ? 4 : 0);
    let bytes = 0;
    for (let n = body.readUInt32BE(4); n > 0; n--) {
      const duration = f & 0x100 ? body.readUInt32BE((p += 4) - 4) : defDuration;
      const size = f & 0x200 ? body.readUInt32BE((p += 4) - 4) : defSize;
      p += (f & 0x400 ? 4 : 0) + (f & 0x800 ? 4 : 0);
      samples.push({ duration, size });
      bytes += size;
    }
    if (start + bytes > seg.length) throw new Error('Truncated segment');
    data.push(seg.subarray(start, start + bytes));
  }
  return { samples, data: Buffer.concat(data) };
}

export function toM4a(init, segments) {
  const moov = find(init, 'moov').body;
  const trak = find(moov, 'trak').body;
  const mdia = find(trak, 'mdia').body;
  const minf = find(mdia, 'minf').body;
  const trexBox = find(moov, 'mvex', 'trex').body;
  const trex = { duration: trexBox.readUInt32BE(12), size: trexBox.readUInt32BE(16) };
  const chunks = segments.map((s) => readSegment(s, trex));
  const samples = chunks.flatMap((c) => c.samples);

  const mvhd = find(moov, 'mvhd');
  const mdhd = find(mdia, 'mdhd');
  const total = samples.reduce((sum, s) => sum + s.duration, 0);
  const movieTotal = Math.round(total / mdhd.body.readUInt32BE(12) * mvhd.body.readUInt32BE(12));

  const stts = []; // runs of [count, duration]
  for (const { duration } of samples) {
    if (stts.at(-1)?.[1] === duration) stts.at(-1)[0]++;
    else stts.push([1, duration]);
  }
  const build = (offsets) => box('moov',
    withDuration(mvhd, 16, movieTotal),
    box('trak',
      withDuration(find(trak, 'tkhd'), 20, movieTotal),
      box('mdia',
        withDuration(mdhd, 16, total),
        find(mdia, 'hdlr').raw,
        box('minf', find(minf, 'smhd').raw, find(minf, 'dinf').raw,
          box('stbl', find(minf, 'stbl', 'stsd').raw,
            box('stts', u32(0, stts.length, ...stts.flat())),
            box('stsc', u32(0, chunks.length, ...chunks.flatMap((c, i) => [i + 1, c.samples.length, 1]))),
            box('stsz', u32(0, 0, samples.length), Buffer.concat(samples.map((s) => u32(s.size)))),
            box('stco', u32(0, offsets.length, ...offsets)))))));

  const ftyp = box('ftyp', Buffer.from('M4A \0\0\0\0M4A mp42isom', 'latin1'));
  const zeros = chunks.map(() => 0);
  let at = ftyp.length + build(zeros).length + 8; // offsets do not change the header's size
  const offsets = chunks.map((c) => { const o = at; at += c.data.length; return o; });
  return Buffer.concat([ftyp, build(offsets), box('mdat', ...chunks.map((c) => c.data))]);
}
