// The logo's construction: a rubber band threaded around 12 dots on a 4 × 4 grid. Six red dots sit inside
// the band and six black ones outside it, and the band touches every one of them. Other patterns can use
// fewer or more dots, always as many red as black.
//
// A set of dots is a 16-bit mask. Bit 0 is the top left dot, bit 15 the bottom right.
import packed from "./bands.json" with { type: "json" };

/** The drawing's size and dots, as in the Figma file. */
export const SIZE = 800;
export const RADIUS = 79;
const PITCH = 214;

export const DOTS = 16;
/** How many dots of each color a pattern can have. No band can touch one of each, and 8 fill the grid. */
export const MIN_PER_COLOR = 2;
export const MAX_PER_COLOR = 8;

export type Selection = { red: number; black: number };

/** The dots behind the logo itself. */
export const LOGO: Selection = { red: maskOf([1, 3, 4, 11, 12, 14]), black: maskOf([0, 2, 5, 9, 13, 15]) };

type Point = readonly [x: number, y: number];
// A straight run of band between two dots. `angle` is the way it travels.
type Run = { id: number; to: number; from: Point; end: Point; angle: number; length: number; hits: number };

const FULL_TURN = Math.PI * 2;
const TINY = 1e-6;

export function maskOf(dots: number[]) {
    return dots.reduce((mask, dot) => mask | (1 << dot), 0);
}

export function dotsOf(mask: number) {
    return Array.from({ length: DOTS }, (_, dot) => dot).filter((dot) => (mask >> dot) & 1);
}

const centerOf = (dot: number): Point => [RADIUS + PITCH * (dot % 4), RADIUS + PITCH * Math.floor(dot / 4)];

// The band travels clockwise. It turns clockwise around the red dots, which keeps them inside, and
// counterclockwise around the black ones, which keeps them out.
const turnOf = (isRed: boolean) => (isRed ? 1 : -1);

const RUNS = DOTS * 2;
const runs = new Map<number, Run>();
const crossings = new Int8Array((RUNS * RUNS) ** 2); // 0 unknown, 1 clear, 2 crossing.

function runBetween(a: number, aIsRed: boolean, b: number, bIsRed: boolean): Run {
    const id = (a * 2 + Number(aIsRed)) * RUNS + b * 2 + Number(bIsRed);
    const known = runs.get(id);
    if (known) return known;

    const [ax, ay] = centerOf(a);
    const [bx, by] = centerOf(b);
    const [aTurn, bTurn] = [turnOf(aIsRed), turnOf(bIsRed)];
    // The line that touches both circles, on the side each one is on.
    const angle =
        Math.atan2(by - ay, bx - ax) - Math.asin((RADIUS * (bTurn - aTurn)) / Math.hypot(bx - ax, by - ay));
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    const from: Point = [ax + aTurn * RADIUS * uy, ay - aTurn * RADIUS * ux];
    const end: Point = [bx + bTurn * RADIUS * uy, by - bTurn * RADIUS * ux];
    const length = Math.hypot(end[0] - from[0], end[1] - from[1]);

    // Dots in the way. Grazing one counts too: the band would touch it twice.
    let hits = 0;
    for (let dot = 0; dot < DOTS; dot++) {
        if (dot === a || dot === b) continue;
        const [x, y] = centerOf(dot);
        const along = Math.max(0, Math.min(length, (x - from[0]) * ux + (y - from[1]) * uy));
        if (Math.hypot(from[0] + along * ux - x, from[1] + along * uy - y) < RADIUS + TINY) hits |= 1 << dot;
    }

    const run = { id, to: b, from, end, angle, length, hits };
    runs.set(id, run);
    return run;
}

function cross(a: Run, b: Run) {
    const key = a.id * RUNS * RUNS + b.id;
    if (!crossings[key]) {
        const side = (p: Point, q: Point, r: Point) => {
            const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            return Math.abs(area) < 1e-3 ? 0 : Math.sign(area);
        };
        const crossing =
            side(a.from, a.end, b.from) * side(a.from, a.end, b.end) < 0 &&
            side(b.from, b.end, a.from) * side(b.from, b.end, a.end) < 0;
        crossings[key] = crossing ? 2 : 1;
    }
    return crossings[key] === 2;
}

// How far the band wraps around a dot, from one run to the next.
function wrap(isRed: boolean, before: Run, after: Run) {
    const sweep = (((turnOf(isRed) * (after.angle - before.angle)) % FULL_TURN) + FULL_TURN) % FULL_TURN;
    return sweep > FULL_TURN - TINY ? 0 : sweep;
}

/**
 * Threads a band around the dots and returns it as an SVG path, or null if none can touch them all.
 * When there are several ways, it picks the one that switches color most often, like the logo, then the
 * shortest.
 */
export function threadBand({ red, black }: Selection): string | null {
    const all = red | black;
    const isRed = (dot: number) => Boolean((red >> dot) & 1);
    const dots = dotsOf(all);
    const start = dots.find(isRed);
    if (start === undefined) return null;

    let best: { runs: Run[]; switches: number; length: number } | null = null;
    const path: Run[] = [];

    function visit(dot: number, used: number, turned: number, length: number, switches: number) {
        const closing = used === all;
        for (const next of closing ? [start!] : dots) {
            if (!closing && (used >> next) & 1) continue;
            if (next === dot) continue;
            const run = runBetween(dot, isRed(dot), next, isRed(next));
            if (run.hits & all || path.some((other) => cross(run, other))) continue;

            const before = path.at(-1);
            const sweep = before ? wrap(isRed(dot), before, run) : 0;
            let nowTurned = turned + turnOf(isRed(dot)) * sweep;
            let nowLength = length + run.length + sweep * RADIUS;
            const nowSwitches = switches + Number(isRed(dot) !== isRed(next));
            path.push(run);
            if (closing) {
                const last = wrap(true, run, path[0]);
                nowTurned += last;
                nowLength += last * RADIUS;
                // One full turn clockwise. The other way around, the band would be inside out.
                const closes = Math.abs(nowTurned - FULL_TURN) < 1e-3;
                const better =
                    !best ||
                    nowSwitches > best.switches ||
                    (nowSwitches === best.switches && nowLength < best.length);
                if (closes && better) best = { runs: [...path], switches: nowSwitches, length: nowLength };
            } else {
                visit(next, used | (1 << next), nowTurned, nowLength, nowSwitches);
            }
            path.pop();
        }
    }
    visit(start, 1 << start, 0, 0, 0);

    // TypeScript can't see the assignment inside visit().
    const found = best as { runs: Run[] } | null;
    return found && draw(found.runs, isRed);
}

function draw(band: Run[], isRed: (dot: number) => boolean) {
    const at = ([x, y]: Point) => `${+x.toFixed(2)} ${+y.toFixed(2)}`;
    const parts = band.map((run, i) => {
        const next = band[(i + 1) % band.length];
        const sweep = wrap(isRed(run.to), run, next);
        const line = `L${at(run.end)}`;
        if (sweep === 0) return line;
        return `${line}A${RADIUS} ${RADIUS} 0 ${Number(sweep > Math.PI)} ${Number(isRed(run.to))} ${at(next.from)}`;
    });
    return `M${at(band[0].from)}${parts.join("")}Z`;
}

// Few ways to pick the dots can be threaded (about 1 in 20 with six of each), so they are worked out ahead
// of time by scripts/find-bands.mjs. For each number of dots, the file leaves out rotations and reflections
// and holds the gaps between sorted numbers, 7 bits to a byte.

/** The 8 ways to turn or flip the grid, each a list of where every dot goes. */
export const SYMMETRIES = Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: DOTS }, (_, dot) => {
        let [x, y] = [dot % 4, Math.floor(dot / 4)];
        if (k & 4) x = 3 - x;
        for (let turn = 0; turn < (k & 3); turn++) [x, y] = [3 - y, x];
        return y * 4 + x;
    })
);

export function move(mask: number, symmetry: number[]) {
    let moved = 0;
    for (let dot = 0; dot < DOTS; dot++) if ((mask >> dot) & 1) moved |= 1 << symmetry[dot];
    return moved;
}

/** Every selection with this many dots of each color that can be threaded. */
export function allSelections(perColor: number): Selection[] {
    const selections = new Map<number, Selection>();
    let value = 0;
    let gap = 0;
    let scale = 1;
    for (const char of atob((packed as Record<string, string>)[perColor])) {
        const byte = char.charCodeAt(0);
        gap += (byte & 127) * scale;
        scale *= 128;
        if (byte & 128) continue;
        value += gap;
        gap = 0;
        scale = 1;
        const [red, black] = [Math.floor(value / 65536), value % 65536];
        for (const symmetry of SYMMETRIES) {
            const moved = { red: move(red, symmetry), black: move(black, symmetry) };
            selections.set(moved.red * 65536 + moved.black, moved);
        }
    }
    return [...selections.values()];
}
