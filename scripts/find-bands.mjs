// Finds every way to pick red and black dots that a band can be threaded around, and writes them to
// src/lib/bands.json. Only needed again if the grid or the rules in src/lib/band.ts change. Takes under a
// minute, on Node 22.18 or later: node scripts/find-bands.mjs
import { writeFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { DOTS, MAX_PER_COLOR, MIN_PER_COLOR, SYMMETRIES, dotsOf, move, threadBand } from "../src/lib/band.ts";

function find(perColor) {
    const picks = [];
    for (let mask = 0; mask < 1 << DOTS; mask++) if (dotsOf(mask).length === perColor) picks.push(mask);
    const moves = new Map(picks.map((mask) => [mask, SYMMETRIES.map((symmetry) => move(mask, symmetry))]));

    const bytes = [];
    let last = 0;
    let count = 0;
    for (const red of picks) {
        const reds = moves.get(red);
        if (Math.min(...reds) < red) continue; // A turned or flipped copy of one already checked.
        for (const black of picks) {
            if (red & black) continue;
            const blacks = moves.get(black);
            if (reds.some((moved, i) => moved === red && blacks[i] < black)) continue;
            if (!threadBand({ red, black })) continue;
            const value = red * 65536 + black;
            let gap = value - last;
            last = value;
            count++;
            while (gap > 127) {
                bytes.push((gap % 128) | 128);
                gap = Math.floor(gap / 128);
            }
            bytes.push(gap);
        }
    }
    return { count, packed: Buffer.from(bytes).toString("base64") };
}

if (isMainThread) {
    const sizes = Array.from({ length: MAX_PER_COLOR - MIN_PER_COLOR + 1 }, (_, i) => MIN_PER_COLOR + i);
    // One thread for each number of dots.
    const found = await Promise.all(
        sizes.map(
            (perColor) =>
                new Promise((resolve, reject) => {
                    const worker = new Worker(new URL(import.meta.url), { workerData: perColor });
                    worker.once("message", resolve);
                    worker.once("error", reject);
                })
        )
    );
    const bands = Object.fromEntries(sizes.map((perColor, i) => [perColor, found[i].packed]));
    writeFileSync(new URL("../src/lib/bands.json", import.meta.url), JSON.stringify(bands, null, 2) + "\n");
    sizes.forEach((perColor, i) => console.log(`${perColor} of each color: ${found[i].count}`));
    console.log("Not counting turned and flipped copies.");
} else {
    parentPort.postMessage(find(workerData));
}
