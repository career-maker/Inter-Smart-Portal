// Run: node frontend/src/lib/dayStatus.check.mjs
import assert from "node:assert/strict";
import { dayGroup, dayLabel, dayNotes } from "./dayStatus.ts";

const row = (status, more = {}) => ({ status, is_late: false, wfh_type: null, ...more });
assert.deepEqual(["P", "W", "L", "H", "OFF", "U", "N"].map((s) => dayGroup(row(s))), ["present", "wfh", "leave", "leave", "other", "other", "other"]);
assert.equal(dayGroup(row("P", { wfh_type: "Half-Morning" })), "wfh"); // half day at home, half in the office
assert.equal(dayGroup(row("L", { wfh_type: "Full" })), "leave");
assert.equal(dayGroup(null), "other");
assert.equal(dayLabel(row("P", { is_late: true })), "Late coming");
assert.equal(dayLabel(row("L", { leave_type: "LOP" })), "Leave (LOP)");
assert.equal(dayLabel(row("H", { leave_type: "LOP" })), "Half day leave (LOP)");
assert.equal(dayLabel(row("N")), "Not checked in");
assert.equal(dayLabel(row("OFF")), "Day off");
assert.deepEqual(dayNotes(row("H", { early_departure: true, short_hours: true })), ["Early departure", "Below 4 hours"]);
assert.deepEqual(dayNotes(row("P", { client_meetings: [{ from: "15:00", to: "18:30" }] })), ["Client meeting"]);
assert.deepEqual(dayNotes(row("P", { client_meetings: [] })), []);
assert.deepEqual(dayNotes(null), []);
console.log("dayStatus ok");
