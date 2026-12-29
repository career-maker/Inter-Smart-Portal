// Run: node frontend/src/lib/water.check.mjs
import assert from "node:assert/strict";
import { onDay, shouldNudge, thirsty } from "./water.ts";

const day = (glasses, more = {}) => ({ date: "2026-12-29", glasses, ...more });
assert.equal(thirsty(day([]), 9 * 60), false); // before the office opens
assert.equal(thirsty(day([]), 10 * 60), false); // half an hour in
assert.equal(thirsty(day([]), 10 * 60 + 30), true);
assert.equal(thirsty(day([10 * 60 + 20]), 11 * 60), false);
assert.equal(thirsty(day([10 * 60 + 20]), 11 * 60 + 20), true);
assert.equal(thirsty(day([10 * 60]), 19 * 60), false); // after hours
assert.equal(thirsty(day(Array(8).fill(600)), 15 * 60), false); // goal reached
assert.equal(shouldNudge(day([600]), 700, 2), true);
assert.equal(shouldNudge(day([600], { nudged: 680 }), 700, 2), false); // reminded 20 minutes ago
assert.equal(shouldNudge(day([600]), 700, 6), false); // Saturday
assert.equal(shouldNudge(day([600], { quiet: true }), 700, 2), false);
assert.deepEqual(onDay(day([600], { quiet: true, nudged: 5 }), "2026-12-30"), { date: "2026-12-30", glasses: [], quiet: true });
console.log("water ok");
