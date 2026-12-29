// Run: node frontend/src/lib/dayMessage.check.mjs
import assert from "node:assert/strict";
import { dayMessage, expectedBy } from "./dayMessage.ts";

const at = (h, m = 0) => h * 60 + m;
assert.equal(expectedBy(at(9)), 0);
assert.equal(expectedBy(at(11, 30)), 120);
assert.equal(expectedBy(at(13)), 180); // break hour does not count
assert.equal(expectedBy(at(18, 30)), 480);
assert.equal(expectedBy(at(21)), 480);

const say = (done, now, req = 480) => dayMessage(done, req, now);
const good = (done, now, start) => { const r = say(done, now); assert.equal(r.tone, "good"); assert.ok(r.text.startsWith(start), r.text); };
good(119, at(11, 29), "You're off"); // on time, up to the last minute before 2h
good(120, at(11, 30), "Great progress");
good(240, at(14, 30), "You're halfway");
good(360, at(16, 30), "Almost there");
good(420, at(17, 30), "You're nearly");
good(479, at(18, 29), "You're nearly");
assert.equal(say(480, at(18, 30)).tone, "done");
assert.equal(say(500, at(20)).tone, "done");
// one hour's break, whenever it starts from 12:30 on, is never "behind"
for (const from of [at(12, 30), at(13), at(13, 30), at(14), at(15)]) for (let t = at(10); t < at(18, 30); t++) assert.equal(say(t - at(9, 30) - Math.min(60, Math.max(0, t - from)), t).tone, "good", `${from} ${t}`);
assert.equal(say(105, at(11, 30)).tone, "good"); // 9:45 arrival
assert.match(say(90, at(11, 30)).text, /30m behind/);
assert.match(say(30, at(11, 30)).text, /1h 30m behind/);
assert.match(say(0, at(11)).text, /first punch/);
assert.match(say(450, at(18, 30)).text, /Just 30m more/);
assert.match(say(300, at(19)).text, /3h is still open/);
assert.equal(say(0, at(12), 0), null); // holiday or leave
assert.equal(say(10, at(14, 40), 240).tone, "good"); // afternoon half day
assert.match(say(240, at(14), 240).text, /completed your 4h/);
console.log("dayMessage ok");
