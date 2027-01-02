// Run: node frontend/src/lib/gestures.check.mjs
import assert from "node:assert/strict";
import { GestureEngine, HandPair } from "./gestures.ts";
import { moveReader } from "../../public/vision/hand-moves-1.mjs";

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

// a pinch with either hand clicks where the left one points. Without the pointer nothing is clicked
const at = (side, x, y, gap) => H(...(side === "L" ? [index("L", x, y, { gap })] : [index("L", 0.7, 0.5), index("R", x, y, { gap })]));
const pinch = (side, n = 4, move = 0) => names(run(new GestureEngine(), [...rep(10, at(side, 0.6, 0.5, 1)), ...rep(n, (i) => at(side, 0.6, 0.5 + move * i, 0.1)), ...rep(4, at(side, 0.6, 0.5 + move * n, 1))]));
assert.deepEqual(pinch("R"), ["click"]);
assert.deepEqual(pinch("L"), ["click"]);
assert.deepEqual(names(run(new GestureEngine(), [...rep(8, H(index("R", 0.3, 0.5, { gap: 1 }))), ...rep(4, H(index("R", 0.3, 0.5, { gap: 0.1 }))), ...rep(4, H(index("R", 0.3, 0.5, { gap: 1 })))])), []);
assert.deepEqual(pinch("R", 25), ["rightClick"]); // held still
assert.deepEqual(names(run(new GestureEngine(), [...rep(20, at("R", 0.3, 0.5, 0.1)), ...rep(4, at("R", 0.3, 0.5, 1))])), []); // fingers that were never apart: a hand at rest
assert.deepEqual(names(run(new GestureEngine(), [...rep(8, (i) => at("R", 0.3, 0.2 + i * 0.04, 1)), ...rep(4, at("R", 0.3, 0.52, 0.1)), ...rep(4, at("R", 0.3, 0.52, 1))])), []); // a hand on its way
// pinched, held for a moment and then moved: the page goes along, runs on, and nothing is clicked
a = run(new GestureEngine(), [...rep(10, at("R", 0.3, 0.3, 1)), ...rep(6, at("R", 0.3, 0.3, 0.1)), ...rep(8, (i) => at("R", 0.3 - i * 0.02, 0.3 + i * 0.03, 0.1)), ...rep(4, at("R", 0.16, 0.51, 1))]);
assert.ok(scrolled(a)[1] > 0.2 && scrolled(a)[0] > 0.1, String(scrolled(a)));
assert.ok(a.some((q) => q.type === "fling" && q.vy > 0) && !names(a).includes("click"));
// both hands pinched, moving apart; letting go does not click
a = run(new GestureEngine(), [...rep(8, H(index("R", 0.4, 0.5, { gap: 1 }), index("L", 0.6, 0.5, { gap: 1 }))), ...rep(6, (i) => H(index("R", 0.4 - i * 0.03, 0.5, { gap: 0.1 }), index("L", 0.6 + i * 0.03, 0.5, { gap: 0.1 }))), ...rep(4, H(index("R", 0.25, 0.5, { gap: 1 }), index("L", 0.75, 0.5, { gap: 1 })))]);
assert.ok(zoomed(a) > 1.5 && !names(a).includes("click"));

// one swipe moves the page once, the way the hand went; the hand coming back does nothing; sideways it can also mean back or forward
const swipe = (...moves) => run(new GestureEngine(), [...rep(5, null), ...moves, ...rep(3, null)].map((m) => H({ ...R(0.3, 0.5), move: m && { sure: m[2] ?? 0.97, x: m[0], y: m[1] } })));
const flings = (b) => b.filter((q) => q.type === "fling").map((q) => [Math.sign(q.vx), Math.sign(q.vy)]);
assert.deepEqual(flings(swipe(...rep(6, [0, 0.95]), ...rep(3, [0, 0, 0.1]), ...rep(4, [0, -0.95]))), [[0, 1]]);
assert.deepEqual(flings(swipe(...rep(6, [0, 0.95]), ...rep(12, [0, 0, 0.1]), ...rep(4, [0, -0.95]))), [[0, 1], [0, -1]]);
assert.deepEqual(flings(swipe(...rep(5, [0.5, 0.45]))), [[1, 1]]);
assert.deepEqual(flings(swipe([0, 0.95], [0, 0, 0.1], [0, 0.95])), []); // one misread picture
assert.deepEqual(swipe(...rep(5, [0.95, 0.05])).filter((q) => q.type === "swipe").map((q) => q.name), ["back"]);
assert.deepEqual(swipe(...rep(5, [-0.95, 0.05])).filter((q) => q.type === "swipe").map((q) => q.name), ["forward"]);
assert.deepEqual(names(run(new GestureEngine(), rep(60, H(R(0.3, 0.5, { gesture: "Open_Palm", open: true }))))), []); // at rest

// the trained reader itself: a real open hand that slides, in the camera picture (not mirrored), at 25 and at 12 pictures a second
const PALM = [[57, 86], [44, 81], [37, 68], [36, 57], [32, 48], [45, 50], [44, 36], [44, 27], [45, 19], [53, 49], [51, 33], [51, 23], [51, 14], [60, 50], [59, 35], [58, 26], [57, 17], [68, 54], [67, 43], [66, 35], [64, 29]];
const slide = (dx, dy, dt) => {
  const read = moveReader(), eng = new GestureEngine(), b = [];
  for (let t = 0; t < 2600; t += dt) {
    const k = Math.min(1, Math.max(0, (t - 1200) / 350)), s = k * k * (3 - 2 * k);
    const lm = PALM.map(([x, y]) => ({ x: (1 - x / 100) * 0.3 + 0.35 + dx * s, y: (y / 100) * 0.4 + 0.3 + dy * s }));
    b.push(...eng.step({ t, hands: [{ lm, gesture: "Open_Palm", score: 0.9, side: "R", move: read(lm, 4 / 3, t) }] }));
  }
  return flings(b);
};
for (const dt of [40, 80]) {
  assert.deepEqual(slide(0, 0.3, dt), [[0, 1]], "down " + dt);
  assert.deepEqual(slide(0, -0.3, dt), [[0, -1]], "up " + dt);
  assert.deepEqual(slide(-0.25, 0, dt), [[1, 0]], "to the person's right " + dt);
  assert.deepEqual(slide(0.25, 0, dt), [[-1, 0]], "to the person's left " + dt);
  assert.deepEqual(slide(-0.2, 0.25, dt), [[1, 1]], "diagonal " + dt);
  assert.deepEqual(slide(0, 0.03, dt), [], "hardly moved " + dt);
}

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
assert.deepEqual(names(run(e, rep(8, H({ ...R(0.3, 0.5), move: { sure: 0.97, x: 0, y: 0.95 } })), 3000)), []);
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
