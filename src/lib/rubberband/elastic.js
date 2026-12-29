import * as Band from './geometry.js';

// Transient drag physics only. The resting outline and clipboard always
// use the exact tangent-and-arc geometry from Band.
const count = 192;
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));

// Equal arc-length samples give the springs equal mass even when the
// new threading gains or loses contact with a pin.
function sample(loop) {
  const parts = [];
  let length = 0;
  loop.forEach((e, i) => {
    const angle = Band.turn(e, loop[(i + 1) % loop.length]);
    parts.push({ e, start: length });
    length += e.length + angle * e.b.r;
  });
  let j = 0;
  return Array.from({ length: count }, (_, i) => {
    const s = i * length / count;
    while (parts[j + 1] && parts[j + 1].start <= s) j++;
    const { e, start } = parts[j];
    const d = s - start;
    if (d <= e.length) return { x: e.x - d * e.ny, y: e.y + d * e.nx };
    const a = e.angle + (d - e.length) / e.b.r;
    return { x: e.b.x + Math.sin(a) * e.b.r, y: e.b.y - Math.cos(a) * e.b.r };
  });
}

// Closed paths may start on different pins. Choose the cyclic offset
// with least travel so changing destinations doesn't twist the loop.
function align(from, to) {
  let best = Infinity, offset = 0;
  for (let k = 0; k < count; k++) {
    let cost = 0;
    for (let i = 0; i < count && cost < best; i += 2) {
      const a = from[i], b = to[(i + k) % count];
      cost += (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    }
    if (cost < best) { best = cost; offset = k; }
  }
  return to.slice(offset).concat(to.slice(0, offset));
}

// A fast route change can briefly fold a strand back through itself.
// Skip the smaller loop for this frame only, keeping every spring intact.
function untwist(ring) {
  scan: while (ring.length > 3) {
    const n = ring.length;
    for (let i = 0; i < n - 2; i++) {
      const a = ring[i], b = ring[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = ring[j], d = ring[(j + 1) % n];
        const u = d.x - c.x, v = d.y - c.y;
        const det = dx * v - dy * u;
        if (!det) continue;
        const px = c.x - a.x, py = c.y - a.y;
        const t = (px * v - py * u) / det;
        if (t <= 0 || t >= 1) continue;
        const s = (px * dy - py * dx) / det;
        if (s <= 0 || s >= 1) continue;
        ring = j - i < n / 2 ? ring.slice(0, i + 1).concat(ring.slice(j + 1))
          : ring.slice(i + 1, j + 1);
        continue scan;
      }
    }
    break;
  }
  return ring;
}

// Use a soft stop beyond the rim. A long pull can't stretch the
// drawing outside its panel.
function resist(v) {
  if (v < 79) return 79 - 44 * Math.tanh((79 - v) / 44);
  if (v > 721) return 721 + 44 * Math.tanh((v - 721) / 44);
  return v;
}

function ease(t) {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

// Move a contact patch in small increments. On each increment the
// fixed pins resist deformation. This lets a stretch slide around a
// neighboring pin instead of pulling an entire span through its center.
function pull(points, rest, anchor, goal, neighbors, occupied, radii) {
  const dx = goal.x - anchor.x, dy = goal.y - anchor.y;
  const steps = Math.ceil(Math.hypot(dx, dy) / 12);
  for (let i = 0; i < count; i++) {
    const p = points[i];
    let x = rest[i].x, y = rest[i].y;
    if (p.weight > 0) {
      for (let k = 0; k < steps; k++) {
        let clearance = 134 ** 2;
        for (const dot of neighbors) {
          clearance = Math.min(clearance, (x - dot.x) ** 2 + (y - dot.y) ** 2);
        }
        const d = Math.hypot(x - anchor.x - dx * k / steps, y - anchor.y - dy * k / steps);
        const weight = (1 - ease((d - 79) / 214)) * ease((Math.sqrt(clearance) - 64) / 70);
        x += dx * weight / steps;
        y += dy * weight / steps;
      }
    }
    p.tx = x;
    p.ty = y;
  }

  radii.fill(79);
  if (steps === 0) return 79;
  // Relax the stretched strand under tension, projecting it back onto
  // any pin it meets. Let adjacent contact radii compress during a swap.
  const pins = [];
  let gripRadius = 79;
  for (const p of neighbors) {
    const d = Math.hypot(goal.x - p.x, goal.y - p.y);
    const r = occupied ? Math.min(79, d * .54) : 79;
    if (occupied) gripRadius = Math.min(gripRadius, d - r);
    radii[p.i] = r;
    pins.push({ x: p.x, y: p.y, r });
  }
  if (occupied) pins.push({ ...goal, r: gripRadius });
  const iterations = Math.min(40, steps * 8);
  for (let pass = 0; pass < iterations; pass++) {
    for (let i = 0; i < count; i++) {
      const p = points[i];
      const prev = points[(i + count - 1) % count], next = points[(i + 1) % count];
      let x = p.tx + .42 * (prev.tx + next.tx - 2 * p.tx);
      let y = p.ty + .42 * (prev.ty + next.ty - 2 * p.ty);
      for (const dot of pins) {
        const ox = x - dot.x, oy = y - dot.y, dist2 = ox * ox + oy * oy;
        if (dist2 < dot.r * dot.r && dist2 > 1e-8) {
          const scale = dot.r / Math.sqrt(dist2);
          x = dot.x + ox * scale;
          y = dot.y + oy * scale;
        }
      }
      p.tx = x;
      p.ty = y;
    }
  }
  return gripRadius;
}

export function create(layout, index) {
  let rest = sample(Band.solve(layout));
  const points = rest.map(({ x, y }) => ({ x, y, vx: 0, vy: 0, dx: 0, dy: 0, weight: 0 }));
  const grip = { ...Band.center(index), vx: 0, vy: 0, radius: 79 };
  const radii = Array(16).fill(79);
  let anchor = Band.center(index), destination = null;
  let goal = anchor, released = false, dirty = true, neighbors;
  let travelX = 0, travelY = 0;

  function aim(nextLayout, slot, x, y) {
    if (nextLayout !== layout) {
      rest = align(points, sample(Band.solve(nextLayout)));
      layout = nextLayout;
      destination = null;
    }
    if (destination !== slot) {
      destination = slot;
      anchor = Band.center(slot);
      neighbors = Band.pins(layout).filter(p => p.i !== slot);
      // The contact area moves as one piece. Ease the pull down to
      // zero across a single grid interval, leaving distant spans still.
      points.forEach((p, i) => {
        const d = Math.hypot(rest[i].x - anchor.x, rest[i].y - anchor.y);
        p.weight = 1 - ease((d - 79) / 214);
      });
    }
    goal = { x: resist(x), y: resist(y) };
    dirty = true;
    const origin = Band.center(index);
    travelX = goal.x - origin.x;
    travelY = goal.y - origin.y;
  }

  function release(nextLayout, slot) {
    const distance = Math.hypot(travelX, travelY);
    // A stretched span returns some energy even after a slow drag
    // that stopped right over the center of its destination.
    const impulse = Math.min(880, distance * 4) / Math.max(1, distance);
    const kickX = travelX * impulse, kickY = travelY * impulse;
    aim(nextLayout, slot, grip.x, grip.y);
    goal = anchor;
    released = true;
    for (const p of points) {
      p.vx += p.weight * kickX;
      p.vy += p.weight * kickY;
    }
  }

  // Damped springs to the moving silhouette, coupled along the loop.
  // Substeps keep response stable on both 60 Hz and high-refresh displays.
  function advance(seconds, reduced) {
    const dt = clamp(seconds, .001, .05);
    const steps = Math.ceil(dt * 240), h = dt / steps;
    if (dirty) {
      grip.radius = pull(points, rest, anchor, goal, neighbors, layout[destination] !== '.', radii);
      dirty = false;
    }
    let residual = 0;
    for (let step = 0; step < steps; step++) {
      grip.vx += h * (8100 * (goal.x - grip.x) - 145 * grip.vx);
      grip.vy += h * (8100 * (goal.y - grip.y) - 145 * grip.vy);
      grip.x += h * grip.vx;
      grip.y += h * grip.vy;
      if (reduced) Object.assign(grip, goal, { vx: 0, vy: 0 });
      residual = Math.abs(grip.x - goal.x) + Math.abs(grip.y - goal.y);
      for (let i = 0; i < count; i++) {
        const p = points[i];
        p.dx = p.tx - p.x;
        p.dy = p.ty - p.y;
      }
      for (let i = 0; i < count; i++) {
        const p = points[i];
        const a = points[(i + count - 1) % count], b = points[(i + 1) % count];
        if (reduced) {
          p.x += p.dx;
          p.y += p.dy;
          p.vx = p.vy = 0;
          continue;
        }
        const speed = released ? 34 : 38 + 13 * p.weight;
        const friction = (released ? 1.05 : 1.38) * speed;
        const tension = speed * speed;
        p.vx += h * (tension * p.dx - friction * p.vx + 3000 * (2 * p.dx - a.dx - b.dx));
        p.vy += h * (tension * p.dy - friction * p.vy + 3000 * (2 * p.dy - a.dy - b.dy));
        p.x += h * p.vx;
        p.y += h * p.vy;
        residual = Math.max(residual, Math.abs(p.dx) + Math.abs(p.dy),
          (Math.abs(p.vx) + Math.abs(p.vy)) / speed);
      }
    }
    return residual < .22;
  }

  // Quadratics through consecutive midpoints keep the loop tangent
  // continuous without forcing corners on the stretched sections.
  function path() {
    const f = n => Math.round(n * 10) / 10;
    const mid = (a, b) => f((a.x + b.x) / 2) + ' ' + f((a.y + b.y) / 2);
    const ring = untwist(points);
    let d = 'M' + mid(ring.at(-1), ring[0]) + 'Q';
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      d += f(p.x) + ' ' + f(p.y) + ' ' + mid(p, ring[(i + 1) % ring.length]) + ' ';
    }
    return d + 'Z';
  }

  aim(layout, index, grip.x, grip.y);
  return { aim, release, advance, path, grip, radii };
}
