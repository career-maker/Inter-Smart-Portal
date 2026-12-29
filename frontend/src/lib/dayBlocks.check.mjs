// Run: node frontend/src/lib/dayBlocks.check.mjs
import assert from "node:assert/strict";
import { dayBlocks, officeMinutes, workedMinutes } from "./dayBlocks.ts";

const t = (hm) => `2026-12-29T${hm}:00+05:30`;

assert.equal(officeMinutes(t("09:30")), 570);
assert.equal(officeMinutes("2026-12-29T18:45:00Z"), 15); // 00:15 in the office
assert.ok(Number.isNaN(officeMinutes("bad")));
assert.deepEqual(dayBlocks(null, 600), []);

// 09:30-11:00 work, 11:00-11:15 break, 11:15-now (13:00) work; the 10:28 double punch and the bad row leave nothing
const b = dayBlocks({
  working_sessions: [{ start: t("11:15"), end: null }, { start: t("09:30"), end: t("11:00") }, { start: t("10:28"), end: t("10:28") }, { start: "bad" }],
  completed_breaks: [{ start: t("11:00"), end: t("11:15") }],
}, 780);
assert.deepEqual(b.map((x) => [x.title, x.start, x.end, x.live]), [["At work", 570, 660, false], ["Break", 660, 675, false], ["At work", 675, 780, true]]);
assert.equal(workedMinutes(b), 195);
assert.equal(dayBlocks({ working_sessions: [], open_break_start: t("12:30"), wfh_type: "Full" }, 780)[0].title, "Break");
console.log("dayBlocks ok");
