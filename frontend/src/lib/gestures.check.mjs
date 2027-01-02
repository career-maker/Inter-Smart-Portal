// Run: node frontend/src/lib/gestures.check.mjs
import assert from "node:assert/strict";
import { GestureEngine, HandPair } from "./gestures.ts";

// A hand with its palm centre at x,y. pinch: "index" | "middle" | "". open: fingers stretched.
const hand = (x, y, { gesture = "None", pinch = "", open = false } = {}) => {
  const lm = Array.from({ length: 21 }, () => ({ x, y }));
  lm[0] = { x, y: y + 0.2 };
  lm[5] = { x: x + 0.03, y };
  for (const [tip, dx] of [[8, 0.03], [12, 0], [16, -0.03], [20, -0.06]]) {
    lm[tip - 2] = { x: x + dx, y: y - 0.06 };
    lm[tip] = { x: x + dx, y: open ? y - 0.16 : y + 0.02 };
  }
  if (pinch) lm[pinch === "index" ? 8 : 12].y = y - 0.08;
  lm[4] = pinch ? { ...lm[pinch === "index" ? 8 : 12] } : { x: x + 0.16, y };
  if (pinch === "index") lm[12] = { x: x - 0.1, y: y - 0.1 };
  if (pinch === "middle") lm[8] = { x: x + 0.12, y: y - 0.12 };
  return { lm, gesture, score: 0.9 };
};
const run = (e, frames, t0 = 0, dt = 50) => frames.flatMap((f, i) => e.step({ t: t0 + i * dt, hands: [], ...f }));
const rep = (n, f) => Array.from({ length: n }, (_, i) => (typeof f === "function" ? f(i) : f));
const names = (a) => a.filter((x) => !["move", "hold", "cursor"].includes(x.type)).map((x) => x.name ?? x.type);
const H = (...hands) => ({ hands });

const L = (...a) => ({ ...hand(...a), side: "L" }), R = (...a) => ({ ...hand(...a), side: "R" });
// a pointing hand: index finger out, the others curled, thumb beside them. bend: 0 straight, 1 folded. gap: thumb to index tip, in palms
const index = (side, x, y, { bend = 0, two = false, gap } = {}) => {
  const h = { ...hand(x, y), side };
  h.lm[5] = { x: h.lm[5].x, y };
  for (const tip of two ? [8, 12] : [8]) { h.lm[tip - 2] = { x: h.lm[tip].x, y: y - 0.09 + bend * 0.05 }; h.lm[tip] = { x: h.lm[tip].x, y: y - 0.19 + bend * 0.14 }; h.lm[tip - 3] = { x: h.lm[tip].x, y }; }
  h.lm[4] = gap === undefined ? { x: x - 0.02, y: y + 0.04 } : { x: h.lm[8].x + (gap * 0.2 * 3) / 4, y: h.lm[8].y };
  return h;
};
const scrolled = (a) => a.filter((q) => q.type === "scroll").reduce((n, q) => [n[0] + q.dx, n[1] + q.dy], [0, 0]);
const zoomed = (a) => a.filter((q) => q.type === "zoom").reduce((n, q) => n * q.factor, 1);

// the pointer shows for the left index finger only, follows it, and goes away with it
let e = new GestureEngine();
let a = run(e, rep(25, H(index("R", 0.3, 0.5))));
assert.ok(!a.some((q) => q.type === "cursor" && q.on) && !a.some((q) => q.type === "move"));
e = new GestureEngine();
a = run(e, rep(25, H(index("L", 0.5, 0.52))));
assert.ok(a.some((q) => q.type === "cursor" && q.on) && e.pointer.x > 0.7);
a = run(e, rep(12, H(L(0.5, 0.52))), 1250);
assert.deepEqual(a.filter((q) => q.type === "cursor").map((q) => q.on), [false]);
run(e, rep(5, H(index("L", 0.5, 0.52))), 2000);
a = run(e, rep(12, {}), 2250);
assert.deepEqual(a.filter((q) => q.type === "cursor").map((q) => q.on), [false]);

// left points, the right index finger taps: a click where the pointer is. Without the pointer nothing is clicked
const taps = (left, two = false, n = 3) => names(run(new GestureEngine(), [...rep(8, H(...left, index("R", 0.3, 0.5, { two }))), ...rep(n, H(...left, index("R", 0.3, 0.5, { two, bend: 1 }))), ...rep(4, H(...left, index("R", 0.3, 0.5, { two })))]));
assert.deepEqual(taps([index("L", 0.7, 0.5)]), ["click"]);
assert.deepEqual(taps([index("L", 0.7, 0.5)], true), ["rightClick"]);
assert.deepEqual(taps([]), []);
assert.deepEqual(taps([index("L", 0.7, 0.5)], false, 20), []); // a finger left bent

// the open right hand scrolls the way it goes, runs on, and bringing it back does not scroll back
const open = (x, y) => R(x, y, { gesture: "Open_Palm", open: true });
const path = (pts, n = 6) => pts.slice(1).flatMap((p, k) => rep(n, (i) => H(open(pts[k][0] + ((p[0] - pts[k][0]) * (i + 1)) / n, pts[k][1] + ((p[1] - pts[k][1]) * (i + 1)) / n))));
const swipe = (...pts) => run(new GestureEngine(), [...rep(4, H(open(...pts[0]))), ...path(pts), ...rep(6, H(open(...pts.at(-1))))]);
a = swipe([0.3, 0.35], [0.3, 0.7], [0.3, 0.35]);
assert.ok(scrolled(a)[1] > 0.8 && scrolled(a)[0] === 0, String(scrolled(a)));
assert.ok(a.some((q) => q.type === "fling" && q.vy > 0));
assert.ok(scrolled(swipe([0.3, 0.7], [0.3, 0.35], [0.3, 0.7]))[1] < -0.8);
const [dx, dy] = scrolled(swipe([0.5, 0.35], [0.25, 0.65]));
assert.ok(dx > 0.4 && dy > 0.4); // diagonal, down and to the person's right
assert.deepEqual(swipe([0.6, 0.5], [0.3, 0.5]).filter((q) => q.type === "swipe").map((q) => q.name), ["back"]);
assert.deepEqual(swipe([0.3, 0.5], [0.6, 0.5]).filter((q) => q.type === "swipe").map((q) => q.name), ["forward"]);
// after a rest the other way is meant
a = run(new GestureEngine(), [...rep(4, H(open(0.3, 0.35))), ...path([[0.3, 0.35], [0.3, 0.7]]), ...rep(14, H(open(0.3, 0.7))), ...path([[0.3, 0.7], [0.3, 0.35]]), ...rep(6, H(open(0.3, 0.35)))]);
assert.ok(a.some((q) => q.type === "scroll" && q.dy < 0) && Math.abs(scrolled(a)[1]) < 0.3);
// a closed hand or the left hand does not scroll; an open right palm at rest does not pause
assert.deepEqual(names(run(new GestureEngine(), rep(10, (i) => H(R(0.3, 0.3 + i * 0.04))))), []);
assert.ok(!names(run(new GestureEngine(), rep(10, (i) => H(L(0.3, 0.3 + i * 0.04, { gesture: "Open_Palm", open: true }))))).includes("scroll"));
assert.deepEqual(names(run(new GestureEngine(), rep(60, H(open(0.3, 0.5))))), []);

// one-hand pinch: held shut and spread = in, held wide and closed = out, and no click comes of it
const pinch = (...gaps) => run(new GestureEngine(), gaps.flatMap((g, k) => [...(k ? rep(5, (i) => H(index("L", 0.7, 0.5), index("R", 0.3, 0.5, { gap: gaps[k - 1] + ((g - gaps[k - 1]) * (i + 1)) / 5 }))) : []), ...rep(8, H(index("L", 0.7, 0.5), index("R", 0.3, 0.5, { gap: g })))]));
assert.ok(zoomed(pinch(0.1, 1.6)) > 1.5, String(zoomed(pinch(0.1, 1.6))));
assert.ok(zoomed(pinch(1.6, 0.1)) < 0.75, String(zoomed(pinch(1.6, 0.1))));
assert.ok(!names(pinch(0.1, 1.6)).includes("click") && !names(pinch(1.6, 0.1)).includes("click"));
// both hands pinched, moving apart
a = run(new GestureEngine(), rep(6, (i) => H(R(0.4 - i * 0.03, 0.5, { pinch: "index" }), L(0.6 + i * 0.03, 0.5, { pinch: "index" }))));
assert.ok(zoomed(a) > 1.5);

// held signs fire once, and survive a picture or two in which the camera misreads them
for (const [g, c] of [["Thumb_Up", "top"], ["Thumb_Down", "bottom"], ["Victory", "search"], ["ILoveYou", "home"], ["Closed_Fist", "escape"]])
  assert.deepEqual(names(run(new GestureEngine(), rep(60, H(L(0.5, 0.5, { gesture: g }))))), [c]);
assert.deepEqual(names(run(new GestureEngine(), rep(60, H(R(0.5, 0.5, { gesture: "Closed_Fist" }))))), []); // a resting right hand
assert.deepEqual(names(run(new GestureEngine(), rep(6, H(L(0.5, 0.5, { gesture: "Victory" }))))), []); // too short
assert.deepEqual(names(run(new GestureEngine(), rep(20, (i) => H(L(0.5, 0.5, { gesture: i % 4 === 3 ? "None" : "Thumb_Up" }))))), ["top"]);

// left palm pauses; nothing works until a palm is shown again
const palm = H(L(0.7, 0.5, { gesture: "Open_Palm", open: true }));
e = new GestureEngine();
assert.deepEqual(names(run(e, rep(40, palm))), ["pause"]);
assert.deepEqual(names(run(e, path([[0.3, 0.3], [0.3, 0.45]], 4), 3000)), []);
assert.deepEqual(names(run(e, rep(40, palm), 4000)), ["resume"]);

// which hand is whose: one wrong picture does not change it, and both readers on the same hand count once
const sees = (x, label) => ({ lm: hand(x, 0.5).lm, gesture: "None", score: 0.9, label, sure: 0.95 });
let pair = new HandPair();
for (let i = 0; i < 5; i++) assert.deepEqual(pair.merge(sees(0.7, "L"), sees(0.3, "R")).map((h) => h.side), ["L", "R"]);
assert.deepEqual(pair.merge(sees(0.7, "L"), sees(0.3, "L")).map((h) => h.side), ["L", "R"]);
assert.ok(pair.cover("L")[1] < 0.6 && pair.cover("R")[0] > 0.5);
pair = new HandPair();
for (let i = 0; i < 4; i++) assert.deepEqual(pair.merge(sees(0.3, "R"), sees(0.3, "R")).map((h) => h.side), ["R"]);

// face
const face = (o = {}) => ({ face: { yaw: 0, pitch: 0, blinkL: 0.1, blinkR: 0.1, brow: 0.1, ...o } });
const shut = { blinkL: 0.8, blinkR: 0.8 };
const ready = () => { const g = new GestureEngine(); run(g, rep(20, face())); return g; };
e = ready(); run(e, rep(30, face({ yaw: 10, pitch: 6 })), 1000);
assert.ok(e.pointer.x > 0.75 && e.pointer.y < 0.3);
const blink = (n) => names(run(ready(), [...rep(n, face(shut)), face()], 1000));
assert.deepEqual(blink(3), []); // an ordinary blink
assert.deepEqual(blink(11), ["click"]);
assert.deepEqual(blink(30), []);
assert.deepEqual(blink(45), ["pause"]);
assert.deepEqual(names(run(ready(), rep(20, face({ blinkL: 0.8 })), 1000)), ["back"]);
assert.deepEqual(names(run(ready(), rep(20, face({ brow: 0.8 })), 1000)), ["escape"]);
assert.ok(run(ready(), rep(60, face({ pitch: -15 })), 1000).some((x) => x.type === "scroll" && x.dy > 0));
// a hand in view switches blink clicks off
assert.deepEqual(names(run(ready(), [...rep(11, { ...face(shut), ...H(hand(0.5, 0.5)) }), face()], 1000)), []);

// someone whose shut eyes read only 0.44: after a few blinks the engine knows, and looking down after a blink is no click
e = ready();
let t = 1000;
for (let i = 0; i < 12; i++) { run(e, [...rep(3, face({ blinkL: 0.44, blinkR: 0.44 })), ...rep(6, face())], t); t += 450; }
assert.deepEqual(names(run(e, [...rep(12, face({ blinkL: 0.44, blinkR: 0.44 })), face()], t)), ["click"]);
assert.deepEqual(names(run(ready(), [...rep(3, face(shut)), ...rep(12, face({ blinkL: 0.4, blinkR: 0.4 })), face()], 1000)), []);
// sitting differently after a while: pushing past the edge brings the middle along
e = ready(); run(e, rep(30, face({ yaw: 25 })), 1000); run(e, rep(30, face({ yaw: 10 })), 2500);
assert.ok(e.pointer.x < 0.75);
console.log("gestures OK");
