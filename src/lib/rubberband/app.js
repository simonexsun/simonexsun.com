import * as Band from './geometry.js';
import * as ElasticBand from './elastic.js';
import originalSVG from '../../assets/rubberband/shape.svg?raw';

const $ = id => document.getElementById(id);
const generator = $('logo-generator');
const cells = $('cells'), hint = $('hint'), help = $('instructions');
const undo = $('undo-button'), redo = $('redo-button'), reset = $('reset-button');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const colors = { r: 'red, inside', b: 'black, outside', '.': 'empty' };
const tints = { r: '#c00f0c', b: '#000', '.': '#fff' };
const initialHint = hint.textContent;
// A link can open a particular arrangement without changing the default.
const pattern = new URLSearchParams(location.hash.slice(1)).get('pattern');
const validPattern = pattern?.length === 16 && [...pattern].sort().join('') === '....bbbbbbrrrrrr';
const history = [validPattern ? pattern : Band.ORIGINAL];
const cache = new Map();
let index = 0, selected = null, drag = null, ignoreClick = false;
const current = () => history[index];
const copy = $('copy');
let copyTimer;

const dots = Array.from({ length: 16 }, (_, i) => {
  const p = Band.center(i);
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', p.x);
  circle.setAttribute('cy', p.y);
  circle.setAttribute('r', 79);
  circle.setAttribute('opacity', .2);
  $('tints').append(circle);
  const button = document.createElement('button');
  button.className = 'pin';
  button.dataset.index = i;
  button.addEventListener('click', e => {
    if (!ignoreClick || e.detail === 0) choose(i);
  });
  button.addEventListener('pointerdown', e => startDrag(e, i));
  cells.append(button);
  return { button, circle };
});

function pathFor(layout) {
  if (!cache.has(layout)) {
    if (cache.size > 150) cache.delete(cache.keys().next().value);
    cache.set(layout, Band.path(Band.solve(layout)));
  }
  return cache.get(layout);
}

function select(i) {
  selected = i;
  const active = i !== null;
  cells.classList.toggle('choosing', active);
  dots.forEach(({ button }, j) => button.setAttribute('aria-pressed', j === i));
  hint.textContent = active ? 'Pick a different color or an empty spot to swap.' : initialHint;
  if (active && current()[i] === '.') hint.textContent = 'Select a red or black dot to move it here.';
}

function choose(i) {
  if (i === selected) return select(null);
  if (selected === null || current()[i] === current()[selected]) return select(i);
  commit(Band.swap(current(), selected, i), 'Positions swapped.');
}

function drawBand(path) {
  $('line').setAttribute('d', path);
  $('fill').setAttribute('d', path);
}

// Temporary drop previews leave both the edit history and the accessible
// labels untouched until the swap is committed.
function paintPins(layout, lifted = -1) {
  dots.forEach(({ button, circle }, i) => {
    button.classList.toggle('lifted', i === lifted);
    button.dataset.color = layout[i];
    circle.setAttribute('fill', tints[i === lifted ? '.' : layout[i]]);
  });
}

function render(message, landing = false) {
  if (!landing) finishMotion();
  setCopied(false);
  const layout = current();
  generator.dataset.original = layout === Band.ORIGINAL;
  if (!landing) {
    drawBand(pathFor(layout));
    paintPins(layout);
  }
  dots.forEach(({ button }, i) => {
    const color = layout[i];
    button.setAttribute('aria-label', 'Row ' + (1 + (i >> 2)) + ', column ' + (1 + i % 4) + ', ' + colors[color]);
  });
  select(null);
  undo.disabled = index === 0;
  redo.disabled = index === history.length - 1;
  reset.disabled = layout === Band.ORIGINAL;
  if (!message) return;
  $('announcement').textContent = message;
  if (!landing && !reduced.matches) {
    $('silhouette').animate([
      { opacity: .35, transform: 'scale(.958)' },
      { opacity: 1, transform: 'scale(1.008)', offset: .7 },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: 225, easing: 'ease-out' });
  }
}

function commit(layout, message, landing = false) {
  if (layout === current()) return select(null);
  history.splice(index + 1, history.length, layout);
  index++;
  render(message, landing);
}

function moveHistory(step) {
  if (!history[index + step]) return;
  cancelDrag();
  index += step;
  render(step < 0 ? 'Undone.' : 'Redone.');
}
function randomize() {
  cancelDrag();
  commit(Band.randomize(current()), 'New random pattern.');
}

let motion = null, frame = 0, lastFrame = 0;
const lift = $('lift');

function finishMotion() {
  if (!motion) return;
  cancelAnimationFrame(frame);
  motion = null;
  frame = 0;
  generator.classList.remove('stretching');
  lift.style.removeProperty('--scale');
  dots.forEach(({ circle }) => circle.setAttribute('r', 79));
  paintPins(current());
  drawBand(pathFor(current()));
}

function animate(now) {
  frame = 0;
  const settled = motion.advance((now - lastFrame) / 1000, reduced.matches);
  lastFrame = now;
  if (settled && !drag) return finishMotion();
  drawBand(motion.path());
  lift.style.left = motion.grip.x / 8 + '%';
  lift.style.top = motion.grip.y / 8 + '%';
  lift.style.setProperty('--scale', motion.grip.radius / 79);
  dots.forEach(({ circle }, i) => {
    const radius = motion.radii[i].toFixed(1);
    if (circle.getAttribute('r') !== radius) circle.setAttribute('r', radius);
  });
  if (!settled) frame = requestAnimationFrame(animate);
}

// Let the animation sleep while the pointer is still.
function wake() {
  if (frame) return;
  lastFrame = performance.now();
  frame = requestAnimationFrame(animate);
}

// Pointer capture keeps drops working even when a finger leaves the source.
function startDrag(event, i) {
  if (event.button !== 0 || !event.isPrimary || drag) return;
  finishMotion();
  ignoreClick = false;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag = { i, id: event.pointerId, x: event.clientX, y: event.clientY,
    origin: Band.center(i), over: null, slot: null };
}

function moveDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  const { i, origin } = drag;
  if (!motion) {
    if (Math.hypot(dx, dy) < 6) return;
    select(i);
    ignoreClick = true;
    cells.classList.add('dragging');
    drag.scale = 800 / cells.getBoundingClientRect().width;
    motion = ElasticBand.create(current(), i);
    lift.dataset.color = current()[i];
    lift.style.left = origin.x / 8 + '%';
    lift.style.top = origin.y / 8 + '%';
    $('silhouette').getAnimations().forEach(animation => animation.cancel());
    generator.classList.add('stretching');
  }

  // Preserve the grab offset and add a small deadband on cell boundaries
  // so hand tremor doesn't repeatedly switch the band between two routes.
  const x = origin.x + dx * drag.scale, y = origin.y + dy * drag.scale;
  const prev = Band.center(drag.slot ?? i);
  const nearest = (v, prior) => Math.abs(v - prior) < 114 ?
    (prior - 79) / 214 : Math.round((v - 79) / 214);
  const col = nearest(x, prev.x), row = nearest(y, prev.y);
  const inBoard = row >= 0 && row < 4 && col >= 0 && col < 4;
  const edge = n => Math.max(0, Math.min(3, n));
  const slot = edge(row) * 4 + edge(col);
  const over = inBoard && current()[slot] !== current()[i] ? slot : null;
  if (drag.slot !== slot || drag.over !== over) {
    if (drag.over !== null) dots[drag.over].button.classList.remove('target');
    if (over !== null) dots[over].button.classList.add('target');
    drag.over = over;
    drag.slot = slot;
    drag.layout = Band.swap(current(), i, slot);
    paintPins(drag.layout, slot);
  }
  motion.aim(drag.layout, slot, x, y);
  wake();
}

function endDrag(drop) {
  if (!drag) return;
  const { i, id, over } = drag;
  drag = null;
  const source = dots[i].button;
  if (source.hasPointerCapture(id)) source.releasePointerCapture(id);
  if (!motion) return;
  if (over !== null) dots[over].button.classList.remove('target');
  cells.classList.remove('dragging');
  const swap = drop && over !== null;
  const slot = swap ? over : i;
  if (swap) commit(Band.swap(current(), i, over), 'Positions swapped.', true);
  else select(null);
  if (reduced.matches) return finishMotion();
  paintPins(current(), slot);
  motion.release(current(), slot);
  wake();
}

function cancelDrag() { endDrag(false); }
cells.addEventListener('pointermove', moveDrag);
cells.addEventListener('pointerup', e => {
  if (drag?.id !== e.pointerId) return;
  if (!motion) { drag = null; return; }
  moveDrag(e);
  endDrag(true);
});
cells.addEventListener('lostpointercapture', e => { if (drag?.id === e.pointerId) cancelDrag(); });
cells.addEventListener('pointercancel', cancelDrag);
window.addEventListener('blur', cancelDrag);
window.addEventListener('resize', cancelDrag);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelDrag(); finishMotion(); }
});

$('shuffle-button').onclick = randomize;
undo.onclick = () => moveHistory(-1);
redo.onclick = () => moveHistory(1);
reset.onclick = () => { cancelDrag(); commit(Band.ORIGINAL, 'Original pattern restored.'); };
$('grid').onclick = () => {
  const hidden = $('result').classList.toggle('no-grid');
  $('grid').setAttribute('aria-checked', !hidden);
};
$('help').onclick = () => help.showModal();
$('close-help').onclick = () => help.close();
help.addEventListener('click', e => {
  if (e.target !== help) return;
  const b = help.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) help.close();
});
function setCopied(done) {
  clearTimeout(copyTimer);
  copy.querySelector('use').setAttribute('href', done ? '#check-icon' : '#copy-icon');
  copy.querySelector('span').textContent = done ? 'Copied' : 'Copy SVG';
  if (done) {
    $('announcement').textContent = 'SVG copied to clipboard.';
    copyTimer = setTimeout(() => setCopied(false), 1700);
  }
}

$('close-copy').onclick = () => $('manual-copy').close();
copy.onclick = async () => {
  const layout = current();
  const svg = layout === Band.ORIGINAL ? originalSVG :
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">' +
      '<path fill="#000" d="' + pathFor(layout) + '"/></svg>';
  try {
    await navigator.clipboard.writeText(svg);
    if (current() === layout) setCopied(true);
  } catch {
    setCopied(false);
    const field = $('svg-code');
    field.value = svg;
    $('manual-copy').showModal();
    field.focus();
    field.select();
  }
};
document.addEventListener('keydown', e => {
  if (help.open || $('manual-copy').open) return;
  const key = e.key.toLowerCase();
  if (key === 'escape') { cancelDrag(); select(null); return; }
  if (e.metaKey || e.ctrlKey) {
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      moveHistory(key === 'y' || e.shiftKey ? 1 : -1);
    }
    return;
  }
  if (e.altKey || drag) return;
  if (e.target.classList.contains('pin')) {
    const i = Number(e.target.dataset.index);
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (move) {
      e.preventDefault();
      dots[(i + move + 16) % 16].button.focus();
    }
    return;
  }
  if (e.code === 'Space' && (e.target === document.body || e.target === $('shuffle-button'))) {
    e.preventDefault();
    if (!e.repeat) randomize();
  }
});
render();
