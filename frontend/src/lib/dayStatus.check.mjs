// Run: node frontend/src/lib/dayStatus.check.mjs
import assert from "node:assert/strict";
import { dayGroup, dayLabel } from "./dayStatus.ts";

const row = (status, more = {}) => ({ status, is_late: false, wfh_type: null, ...more });
assert.deepEqual(["P", "A", "W", "L", "H", "OFF", "U"].map((s) => dayGroup(row(s))), ["present", "absent", "wfh", "leave", "leave", "other", "other"]);
assert.equal(dayGroup(row("P", { wfh_type: "Half-Morning" })), "wfh"); // half day at home, half in the office
assert.equal(dayGroup(row("L", { wfh_type: "Full" })), "leave");
assert.equal(dayGroup(null), "absent");
assert.equal(dayLabel(row("P", { is_late: true })), "Late");
assert.equal(dayLabel(row("OFF")), "Day off");
console.log("dayStatus ok");
