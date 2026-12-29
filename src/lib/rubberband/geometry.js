// Coordinates and signs come from the two 800 × 800 Figma frames.
// In SVG's downward y-axis the loop runs clockwise. Red pins turn clockwise
// and black pins turn counterclockwise. A signed radius encodes both cases.
const ORIGINAL = 'brbrrb...b.rrbrb';
const R = 79, STEP = 214, TAU = 2 * Math.PI;
const RIM = [0, 1, 2, 3, 7, 11, 15, 14, 13, 12, 8, 4];
const center = i => ({ x: R + (i % 4) * STEP, y: R + (i >> 2) * STEP });
const peg = (i, color) => ({ ...center(i), r: color === 'r' ? R : -R, i });
const pins = layout => [...layout].flatMap((c, i) => c === '.' ? [] : [peg(i, c)]);

// The projection of the center separation onto the outward unit normal
// equals the difference of the signed radii. This selects the correct
// common tangent for both like-colored and opposite-colored pairs.
function tangent(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const angle = Math.atan2(dy, dx) + Math.asin((a.r - b.r) / Math.hypot(dx, dy));
  const nx = Math.sin(angle), ny = -Math.cos(angle);
  const x = a.x + nx * a.r, y = a.y + ny * a.r;
  const X = b.x + nx * b.r, Y = b.y + ny * b.r;
  return { a, b, x, y, X, Y, nx, ny, angle, length: Math.hypot(X - x, Y - y) };
}

function turn(e, next) {
  const sign = Math.sign(e.b.r);
  const amount = ((next.angle - e.angle) * sign + TAU) % TAU;
  return amount > TAU - 1e-7 ? 0 : sign * amount;
}

function misses(e, p) {
  if (e.a === p || e.b === p) return true;
  const dx = p.x - e.x, dy = p.y - e.y;
  const along = dy * e.nx - dx * e.ny;
  return along < 0 || along > e.length ||
    Math.abs(dx * e.nx + dy * e.ny) > Math.abs(p.r) + 0.01;
}

function straddles(a, b) {
  const from = (b.x - a.x) * a.nx + (b.y - a.y) * a.ny;
  const to = (b.X - a.x) * a.nx + (b.Y - a.y) * a.ny;
  return from * to < -1e-6;
}

function intersects(a, b) {
  return straddles(a, b) && straddles(b, a);
}

// For each uncontacted pin, count crossings of a horizontal ray to the
// right. An arc can be replaced by two radii for this test, since the
// pin it runs along is disjoint from every other pin. An odd total means
// inside. One bit per grid position lets us update all counts with XOR.
function crossingMask(dots, e) {
  function crosses(p, x, y, X, Y) {
    return (y > p.y) !== (Y > p.y) && p.x < x + (X - x) * (p.y - y) / (Y - y);
  }
  let mask = 0;
  for (const p of dots) {
    if (crosses(p, e.a.x, e.a.y, e.x, e.y) ^
        crosses(p, e.x, e.y, e.X, e.Y) ^
        crosses(p, e.X, e.Y, e.b.x, e.b.y)) mask |= 1 << p.i;
  }
  return mask;
}

// Two close groups of red pins can be joined by a narrow neck. The
// band may touch an interior red pin on both sides of that neck, provided
// the contact arcs are disjoint. Both sweeps here run clockwise.
function separateArcs(first, firstTurn, second, secondTurn) {
  const gap = (second.angle - first.angle + TAU) % TAU;
  return gap > firstTurn + 1e-6 && gap + secondTurn < TAU - 1e-6;
}

// Use only tangents and arcs supported by actual selected dots. For a
// manual layout, favor more contacts, then the shortest valid band.
// Shuffling uses requireAll to reject layouts with unreachable pins.
function trace(layout, requireAll = true) {
  const dots = pins(layout);
  const rim = RIM.map(i => dots.find(p => p.i === i)).filter(Boolean);
  const edges = [];
  let redMask = 0;
  for (const a of dots) {
    if (a.r > 0) redMask |= 1 << a.i;
    a.out = [];
    for (const b of dots) {
      if (a === b) continue;
      const e = tangent(a, b);
      if (!dots.every(p => misses(e, p))) continue;
      e.parity = requireAll ? 0 : crossingMask(dots, e);
      edges.push(e);
      a.out.push(e);
    }
  }
  const validTurn = t => t > -4 && t < 5.5;
  for (const e of edges) {
    e.next = [];
    for (const f of e.b.out) {
      if (intersects(e, f)) continue;
      const t = turn(e, f);
      if (validTurn(t)) e.next.push({ f, t, cost: e.b.r * t + f.length });
    }
  }

  // At least two reds lie on the rim. Each one must touch the band as
  // the shape can't extend beyond the board. Follow rim pins in order.
  const start = rim.filter(p => p.r > 0).reduce((a, b) => a.out.length < b.out.length ? a : b);
  const first = rim.indexOf(start);
  rim.forEach((p, i) => { p.rank = (i - first + rim.length) % rim.length; });
  const chain = [];
  let best = null, lowest = Infinity, contacts = requireAll ? dots.length : 3;

  function walk(e, total, cost, visited, parity, rank, repeated) {
    const p = e.b;
    if (p === start) {
      const count = chain.length + 1 - Number(repeated);
      if (count < contacts || ((parity ^ redMask) & ~visited) !== 0) return;
      const t = turn(e, chain[0]);
      if (!validTurn(t) || Math.abs(total + t - TAU) > 1e-5) return;
      cost += p.r * t;
      if (count > contacts || cost < lowest) {
        contacts = count;
        lowest = cost;
        best = [...chain, e];
      }
      return;
    }

    if (p.rank !== undefined) {
      if (p.rank <= rank || (requireAll && p.rank !== rank + 1)) return;
      rank = p.rank;
    }
    const bit = 1 << p.i;
    const previous = (visited & bit) ? chain.findIndex(edge => edge.b === p) : -1;
    if (previous >= 0) repeated = true;
    visited |= bit;
    chain.push(e);
    for (const { f, t, cost: price } of e.next) {
      if (f.b !== start && (visited & (1 << f.b.i))) {
        if (requireAll || repeated || f.b.r < 0 || f.b.rank !== undefined) continue;
      }
      if (previous >= 0 && !separateArcs(chain[previous],
          turn(chain[previous], chain[previous + 1]), e, t)) continue;
      if (chain.some(prev => intersects(prev, f))) continue;
      walk(f, total + t, cost + price, visited, parity ^ f.parity, rank, repeated);
    }
    chain.pop();
  }
  for (const e of start.out) walk(e, 0, e.length, 1 << start.i, e.parity, 0, false);
  return best;
}

// The original's threading is one of several valid routes for those pins.
function originalLoop() {
  const dots = [0, 1, 2, 3, 5, 11, 15, 14, 13, 12, 9, 4].map(i => peg(i, ORIGINAL[i]));
  return dots.map((p, i) => tangent(p, dots[(i + 1) % dots.length]));
}
function solve(layout) {
  if (layout === ORIGINAL) return originalLoop();
  return trace(layout, false);
}

const fmt = n => +n.toFixed(4);
function path(loop) {
  let d = 'M' + fmt(loop[0].x) + ' ' + fmt(loop[0].y);
  loop.forEach((e, i) => {
    const next = loop[(i + 1) % loop.length];
    const t = turn(e, next), r = Math.abs(e.b.r);
    d += 'L' + fmt(e.X) + ' ' + fmt(e.Y);
    if (Math.abs(t) > 1e-7) {
      d += 'A' + r + ' ' + r + ' 0 ' + (Math.abs(t) > Math.PI ? 1 : 0) + ' ' +
        (t > 0 ? 1 : 0) + ' ' + fmt(next.x) + ' ' + fmt(next.y);
    }
  });
  return d + 'Z';
}

function swap(layout, a, b) {
  const colors = [...layout];
  [colors[a], colors[b]] = [colors[b], colors[a]];
  return colors.join('');
}

// Prefer patterns achievable by the twelve actual pins alone.
function randomize(previous, random = Math.random) {
  for (let n = 0; n < 180; n++) {
    const colors = [...ORIGINAL];
    for (let i = 15; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [colors[i], colors[j]] = [colors[j], colors[i]];
    }
    const layout = colors.join('');
    if (layout === previous) continue;
    if (trace(layout)) return layout;
  }
  // Keep even an exhausted search on a known taut route.
  return previous === ORIGINAL ? 'rbbrrrb..b.brb.r' : ORIGINAL;
}
export { ORIGINAL, center, pins, solve, trace, turn, path, swap, randomize };
