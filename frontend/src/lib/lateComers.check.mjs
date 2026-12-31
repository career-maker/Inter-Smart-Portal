// Run: node frontend/src/lib/lateComers.check.mjs
import assert from "node:assert/strict";
import { periodRange, lateRows, lateBy, time12, lateComersText } from "./lateComers.ts";

const T = "2026-12-31";
assert.deepEqual(periodRange("day", "2026-12-10", T), ["2026-12-10", "2026-12-10"]);
assert.deepEqual(periodRange("week", "2026-12-13", T), ["2026-12-07", "2026-12-13"]); // a Sunday closes its week
assert.deepEqual(periodRange("week", T, T), ["2026-12-28", T]);
assert.deepEqual(periodRange("month", "2026-02-01", T), ["2026-02-01", "2026-02-28"]);
assert.deepEqual(periodRange("month", "2026-12-31", T), ["2026-12-01", T]);
assert.deepEqual([0, 5, 60, 75].map(lateBy), ["under 1 min", "5 min", "1 hr", "1 hr 15 min"]);
assert.deepEqual(["09:31", "12:05", "14:45"].map(time12), ["09:31 AM", "12:05 PM", "02:45 PM"]);

const day = (date, m) => ({ date, is_late: m !== null, late_arrival: m === null ? null : "10:00", late_minutes: m });
const rows = lateRows([
  { employee_code: "1", first_name: "Asha", last_name: "K", team: { name: "QA" }, daily_status: [day("2026-12-01", 5), day("2026-12-02", null)] },
  { employee_code: "2", first_name: "Ravi", last_name: null, team: null, daily_status: [day("2026-12-01", 30), day("2026-12-02", 8)] },
]);
assert.deepEqual(rows.map((r) => [r.date, r.name, r.minutes]), [["2026-12-01", "Ravi", 30], ["2026-12-01", "Asha K", 5], ["2026-12-02", "Ravi", 8]]);
const text = lateComersText({ from: "2026-12-01", to: "2026-12-02", limit: "09:30", rows });
assert.match(text, /2 employees, 3 late arrivals/);
assert.match(text, /1\. Ravi \(2\) - 10:00 AM - late by 30 min\n2\. Asha K/);
console.log("lateComers ok");
