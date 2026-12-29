import assert from 'node:assert/strict';
import * as Band from '../src/lib/rubberband/geometry.js';

function check(layout, loop, allTouch = false) {
  assert.equal([...layout].sort().join(''), '....bbbbbbrrrrrr');
  assert.ok(loop?.length, 'No solution for ' + layout);
  const dots = Band.pins(layout);
  const touched = new Set(loop.map(e => e.a.i));
  if (allTouch) assert.equal(touched.size, 12, layout);

  // Check position and sign of every arc. No helper circles or empty cells.
  const polygon = [];
  let winding = 0;
  for (const [i, e] of loop.entries()) {
    const next = loop[(i + 1) % loop.length];
    assert.equal(e.b, next.a);
    const p = dots.find(d => d.i === e.b.i);
    assert.ok(p && p.x === e.b.x && p.y === e.b.y && p.r === e.b.r, 'Unsupported arc in ' + layout);
    const turn = Band.turn(e, next);
    winding += turn;
    const dx = e.X - e.x, dy = e.Y - e.y;
    for (const d of dots) {
      const t = Math.max(0, Math.min(1,
        ((d.x - e.x) * dx + (d.y - e.y) * dy) / (dx * dx + dy * dy)));
      const distance = Math.hypot(d.x - e.x - t * dx, d.y - e.y - t * dy);
      assert.ok(distance >= 79 - 1e-6, 'Band cuts through a dot in ' + layout);
      if (d.i === e.a.i || d.i === e.b.i) assert.ok(Math.abs(distance - 79) < 1e-6);
    }
    for (let j = 0; j < i; j++) {
      const f = loop[j], u = f.X - f.x, v = f.Y - f.y;
      const det = dx * v - dy * u;
      if (Math.abs(det) < 1e-6) continue;
      const s = ((f.x - e.x) * v - (f.y - e.y) * u) / det;
      const t = ((f.x - e.x) * dy - (f.y - e.y) * dx) / det;
      assert.ok(s <= 0 || s >= 1 || t <= 0 || t >= 1, 'Self intersection in ' + layout);
    }

    // Approximate each arc with inscribed chords under 90 degrees. These
    // preserve the inside/outside classification of every pin center.
    polygon.push(e);
    const steps = Math.ceil(Math.abs(turn) * 2 / Math.PI);
    const start = Math.atan2(e.Y - p.y, e.X - p.x);
    for (let j = 0; j < steps; j++) {
      const angle = start + turn * j / steps;
      polygon.push({ x: p.x + 79 * Math.cos(angle), y: p.y + 79 * Math.sin(angle) });
    }
  }
  assert.ok(Math.abs(winding - 2 * Math.PI) < 1e-6);
  for (const p of dots) {
    let inside = false;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon.at(i - 1);
      if ((a.x > p.x) !== (b.x > p.x) && p.y < a.y + (p.x - a.x) * (b.y - a.y) / (b.x - a.x)) {
        inside = !inside;
      }
    }
    assert.equal(inside, p.r > 0, 'Wrong side at ' + p.i + ' in ' + layout);
  }
  assert.match(Band.path(loop), /^M[0-9 .,AL-]+Z$/);
}

// Regression for the lower-left bump in the reported screenshot, including
// its rotations and reflections. Go straight from pin 13 to 8, past pin 12.
let transform = Array.from({length: 16}, (_, i) => i);
for (let n = 0; n < 8; n++) {
  const layout = transform.map(i => 'rrrb..brb..bbrbr'[i]).join('');
  const loop = Band.solve(layout);
  check(layout, loop);
  assert.ok(loop.some(e => transform[e.a.i] === (n < 4 ? 13 : 8) &&
    transform[e.b.i] === (n < 4 ? 8 : 13)));
  assert.ok(loop.every(e => transform[e.a.i] !== 12));
  transform = transform.map((_, i) => transform[(i % 4) * 4 + 3 - (i >> 2)]);
  if (n === 3) transform = transform.map(i => i ^ 3);
}
const neck = 'rrbbrrbbbbr....r';
const joined = Band.solve(neck);
check(neck, joined);
assert.equal(joined.filter(e => e.a.i === 10).length, 2);
console.log('Lower-left detour, all symmetries and double contact passed');

let seed = 12937;
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
let layout = Band.ORIGINAL;
check(layout, Band.solve(layout), true);
for (let i = 0; i < 16; i++) {
  for (let j = i + 1; j < 16; j++) {
    const s = Band.swap(layout, i, j);
    assert.equal(Band.swap(s, j, i), layout);
    check(s, Band.solve(s));
  }
}
console.log('Original pattern and all 120 swaps passed');
for (let j = 0; j < 250; j++) {
  const s = Band.randomize(layout, rand);
  assert.notEqual(layout, s);
  check(s, Band.solve(s), true);
  layout = s;
}
console.log('250 shuffles passed');
if (process.argv.includes('--all')) {
  let count = 0;
  function visit(s, red, black, empty) {
    if (s.length === 16) { check(s, Band.solve(s)); count++; return; }
    if (red) visit(s + 'r', red - 1, black, empty);
    if (black) visit(s + 'b', red, black - 1, empty);
    if (empty) visit(s + '.', red, black, empty - 1);
  }
  visit('', 6, 6, 4);
  assert.equal(count, 1681680);
  console.log(count + ' distinct manual layouts passed');
} else {
  const samples = Number(process.argv[2] || 500);
  for (let j = 0; j < samples; j++) {
    layout = Band.swap(layout, Math.floor(16 * rand()), Math.floor(16 * rand()));
    check(layout, Band.solve(layout));
  }
  console.log(samples + ' manual layouts passed');
}
