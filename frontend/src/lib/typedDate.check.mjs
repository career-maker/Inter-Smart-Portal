// Run: node frontend/src/lib/typedDate.check.mjs
import assert from "node:assert/strict";
import { formatTyped, isoToTyped, typedToIso } from "./typedDate.ts";

const type = (keys) => [...keys].reduce((t, k) => formatTyped(t + k, t), "");

assert.equal(type("07"), "07-");
assert.equal(type("0712"), "07-12-");
assert.equal(type("07122026"), "07-12-2026");
assert.equal(type("07-12-2026"), "07-12-2026"); // dashes typed as well
assert.equal(type("7/2/2026"), "07-02-2026");
assert.equal(type("1/1/2026"), "01-01-2026");
assert.equal(type("712"), "07-12-"); // 7 can only be a whole day
assert.equal(type("071220269"), "07-12-2026");
assert.equal(formatTyped("07-12", "07-12-"), "07-12"); // backspace over a dash
assert.equal(formatTyped("2026-12-07", ""), "07-12-2026");
assert.equal(typedToIso("07-12-2026"), "2026-12-07");
assert.equal(typedToIso("31-02-2026"), "");
assert.equal(typedToIso("07-12-"), "");
assert.equal(isoToTyped("2026-12-07T00:00:00Z"), "07-12-2026");
assert.equal(isoToTyped(null), "");
console.log("typedDate ok");
