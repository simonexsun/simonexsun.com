import * as Band from './geometry.js';
import * as ElasticBand from './elastic.js';
import originalSVG from '../../assets/rubberband/shape.svg?raw';

const $ = id => document.getElementById(id);
const generator = $('logo-generator');
const cells = $('cells'), help = $('instructions');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const colors = { r: 'red, inside', b: 'black, outside', '.': 'empty' };
const tints = { r: '#c00f0c', b: '#000', '.': '#fff' };
// A link can open a particular arrangement without changing the default.
const pattern = new URLSearchParams(location.hash.slice(1)).get('pattern');
const validPattern = pattern?.length === 16 && [...pattern].sort().join('') === '....bbbbbbrrrrrr';
let currentLayout, currentPath;
let drag = null;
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
  const pin = document.createElement('span');
  pin.className = 'pin';
  pin.setAttribute('role', 'img');
  pin.addEventListener('pointerdown', e => startDrag(e, i));
  pin.addEventListener('keydown', e => moveWithArrows(e, i));
  cells.append(pin);
  return { pin, circle };
});

function drawBand(path) {
  $('line').setAttribute('d', path);
  $('fill').setAttribute('d', path);
}

// Drop previews leave the current layout and accessible labels untouched.
function paintPins(layout, lifted = -1) {
  dots.forEach(({ pin, circle }, i) => {
    pin.classList.toggle('lifted', i === lifted);
    pin.dataset.color = layout[i];
    circle.setAttribute('fill', tints[i === lifted ? '.' : layout[i]]);
  });
}

function setPattern(layout, message, landing = false) {
  if (layout === currentLayout) return;
  currentLayout = layout;
  currentPath = Band.path(Band.solve(layout));
  if (!landing) finishMotion();
  setCopied(false);
  generator.dataset.original = layout === Band.ORIGINAL;
  if (!landing) {
    drawBand(currentPath);
    paintPins(layout);
  }
  dots.forEach(({ pin }, i) => {
    const color = layout[i];
    pin.setAttribute('aria-label', 'Row ' + (1 + (i >> 2)) + ', column ' + (1 + i % 4) + ', ' + colors[color]);
    if (color === '.') {
      pin.removeAttribute('tabindex');
      pin.removeAttribute('aria-description');
    } else {
      pin.tabIndex = 0;
      pin.setAttribute('aria-description', 'Use the arrow keys to move this dot.');
    }
  });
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

function randomize() {
  cancelDrag();
  setPattern(Band.randomize(currentLayout), 'New random pattern.');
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
  dots.forEach(({ circle, pin }) => {
    circle.setAttribute('r', 79);
    pin.style.removeProperty('--scale');
  });
  paintPins(currentLayout);
  drawBand(currentPath);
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
  dots.forEach(({ circle, pin }, i) => {
    const radius = motion.radii[i].toFixed(1);
    if (circle.getAttribute('r') === radius) return;
    circle.setAttribute('r', radius);
    // Keep the raised rim on the SVG circle as the thread compresses it.
    pin.style.setProperty('--scale', radius / 79);
  });
  if (!settled) frame = requestAnimationFrame(animate);
}

// Let the animation sleep while the pointer is still.
function wake() {
  if (frame) return;
  lastFrame = performance.now();
  frame = requestAnimationFrame(animate);
}

function moveDot(from, to, landing = false) {
  const message = currentLayout[to] === '.' ? 'Dot moved.' : 'Positions swapped.';
  setPattern(Band.swap(currentLayout, from, to), message, landing);
}

// Keyboard users move the focused dot one space at a time.
function moveWithArrows(event, i) {
  if (drag || currentLayout[i] === '.' || event.metaKey || event.ctrlKey || event.altKey) return;
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[event.key];
  if (!step) return;
  event.preventDefault();
  const to = i + step;
  if (to < 0 || to >= 16 || (Math.abs(step) === 1 && (i >> 2) !== (to >> 2))) return;
  moveDot(i, to);
  dots[to].pin.focus();
}

// Pointer capture keeps drops working even when a finger leaves the source.
function startDrag(event, i) {
  if (event.button !== 0 || !event.isPrimary || drag || currentLayout[i] === '.') return;
  finishMotion();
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
    cells.classList.add('dragging');
    drag.scale = 800 / cells.getBoundingClientRect().width;
    motion = ElasticBand.create(currentLayout, i);
    lift.dataset.color = currentLayout[i];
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
  const over = inBoard && currentLayout[slot] !== currentLayout[i] ? slot : null;
  if (drag.slot !== slot || drag.over !== over) {
    if (drag.over !== null) dots[drag.over].pin.classList.remove('target');
    if (over !== null) dots[over].pin.classList.add('target');
    drag.over = over;
    drag.slot = slot;
    drag.layout = Band.swap(currentLayout, i, slot);
    paintPins(drag.layout, slot);
  }
  motion.aim(drag.layout, slot, x, y);
  wake();
}

function endDrag(drop) {
  if (!drag) return;
  const { i, id, over } = drag;
  drag = null;
  const source = dots[i].pin;
  if (source.hasPointerCapture(id)) source.releasePointerCapture(id);
  if (!motion) return;
  if (over !== null) dots[over].pin.classList.remove('target');
  cells.classList.remove('dragging');
  const swap = drop && over !== null;
  const slot = swap ? over : i;
  if (swap) moveDot(i, over, true);
  if (reduced.matches) return finishMotion();
  paintPins(currentLayout, slot);
  motion.release(currentLayout, slot);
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

// Move the same trigger with the floating bar so tab order follows the layout.
const helpButton = $('help');
const matrixHeading = helpButton.parentElement;
const controls = $('shuffle-button').parentElement;
const floatingBar = matchMedia('(width < 47.5rem), (any-pointer: coarse) and (max-height: 600px)');
function placeHelp() {
  if (floatingBar.matches) controls.prepend(helpButton);
  else matrixHeading.append(helpButton);
}
floatingBar.addEventListener('change', placeHelp);
if (floatingBar.matches) placeHelp();
helpButton.onclick = () => help.showModal();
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
  const layout = currentLayout;
  const svg = layout === Band.ORIGINAL ? originalSVG :
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">' +
      '<path fill="#000" d="' + currentPath + '"/></svg>';
  try {
    await navigator.clipboard.writeText(svg);
    if (currentLayout === layout) setCopied(true);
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
  if (e.key === 'Escape') return cancelDrag();
  if (e.metaKey || e.ctrlKey || e.altKey || drag) return;
  if (e.code === 'Space' && (e.target === document.body || e.target === $('shuffle-button') || e.target.classList.contains('pin'))) {
    e.preventDefault();
    if (!e.repeat) randomize();
  }
});
setPattern(validPattern ? pattern : Band.ORIGINAL);
