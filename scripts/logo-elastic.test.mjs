import assert from 'node:assert/strict';
import * as Band from '../src/lib/rubberband/geometry.js';
import * as Elastic from '../src/lib/rubberband/elastic.js';

const example = 'rrrb..brb..bbrbr';

function checkFrame(motion) {
  const path = motion.path();
  assert.match(path, /^M[-.0-9 ]+Q[-.0-9 ]+Z$/);
  assert.ok(motion.grip.radius > 0 && motion.grip.radius <= 79);
}

for (const hz of [30, 60, 120]) {
  const motion = Elastic.create(example, 8);
  const start = motion.path();
  const origin = Band.center(8);
  motion.aim(example, 8, origin.x + 85, origin.y);
  assert.equal(motion.advance(1 / hz, false), false);
  assert.notEqual(motion.path(), start);
  assert.ok(motion.grip.x > origin.x && motion.grip.x < origin.x + 85);

  // Change route several times before the previous springs can settle.
  for (const slot of [9, 13, 15, 3, 1, 10]) {
    const p = Band.center(slot);
    motion.aim(Band.swap(example, 8, slot), slot, p.x + 60, p.y - 40);
    motion.advance(1 / hz, false);
    checkFrame(motion);
  }
  motion.release(Band.swap(example, 8, 10), 10);
  const before = motion.path();
  let frames = 0;
  while (!motion.advance(1 / hz, false)) {
    checkFrame(motion);
    assert.ok(++frames < hz, 'Release should settle within a second');
  }
  assert.notEqual(motion.path(), before);
  const target = Band.center(10);
  assert.ok(Math.hypot(motion.grip.x - target.x, motion.grip.y - target.y) < 0.25);
}

const reduced = Elastic.create(example, 8);
reduced.aim(example, 8, 139, 507);
assert.ok(reduced.advance(1 / 60, true));
assert.equal(reduced.grip.x, 139);
reduced.release(example, 8);
assert.ok(reduced.advance(1 / 60, true));
assert.equal(reduced.grip.x, Band.center(8).x);
console.log('Elastic dragging, rapid changes, release at 30/60/120 Hz and reduced motion passed');
