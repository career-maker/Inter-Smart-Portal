// Run: node frontend/src/lib/gestures.check.mjs
import assert from "node:assert/strict";
import { GestureEngine } from "./gestures.ts";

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
const names = (a) => a.filter((x) => x.type !== "move" && x.type !== "hold").map((x) => x.name ?? x.type);
const H = (...hands) => ({ hands });

// pointer: hand to the user's right (left of the camera picture) moves right
let e = new GestureEngine();
run(e, rep(20, H(hand(0.3, 0.52))));
assert.ok(e.pointer.x > 0.7);

// pinch and let go = one click where the pointer was; middle finger = right click
let a = run(e, [...rep(4, H(hand(0.3, 0.52, { pinch: "index" }))), H(hand(0.3, 0.52))], 1000);
assert.deepEqual(names(a), ["click"]);
a = run(e, [...rep(4, H(hand(0.3, 0.52, { pinch: "middle" }))), H(hand(0.3, 0.52))], 2000);
assert.deepEqual(names(a), ["rightClick"]);

// pointing with the thumb resting on the curled middle finger still moves the pointer and clicks nothing
e = new GestureEngine();
a = run(e, rep(15, () => { const h = hand(0.3, 0.52, { gesture: "Pointing_Up" }); h.lm[8] = { x: 0.33, y: 0.3 }; h.lm[4] = { ...h.lm[12] }; return H(h); }));
assert.deepEqual(names(a), []);
assert.ok(e.pointer.x > 0.7);

// pinch and move = scroll, no click; hand up goes further down the page
a = run(e, [...rep(10, (i) => H(hand(0.3, 0.6 - i * 0.03, { pinch: "index" }))), H(hand(0.3, 0.33))], 3000);
assert.ok(a.filter((x) => x.type === "scroll").reduce((s, x) => s + x.dy, 0) > 0.3);
assert.ok(!names(a).includes("click"));

// a hand that vanishes mid-pinch does not click
e = new GestureEngine();
a = run(e, [...rep(4, H(hand(0.5, 0.5, { pinch: "index" }))), ...rep(10, {}), H(hand(0.5, 0.5))]);
assert.deepEqual(names(a), []);

// a phone held upright gives a 3:4 picture; the same gestures work
e = new GestureEngine(); e.aspect = 3 / 4;
a = run(e, [...rep(20, H(hand(0.3, 0.52))), ...rep(4, H(hand(0.3, 0.52, { pinch: "index" }))), H(hand(0.3, 0.52))]);
assert.ok(e.pointer.x > 0.7);
assert.deepEqual(names(a), ["click"]);

// both hands pinched, moving apart = zoom in, and letting go does not click
e = new GestureEngine();
a = run(e, [...rep(6, (i) => H(hand(0.4 - i * 0.03, 0.5, { pinch: "index" }), hand(0.6 + i * 0.03, 0.5, { pinch: "index" }))), H(hand(0.25, 0.5)), H(hand(0.25, 0.5))]);
assert.ok(a.filter((x) => x.type === "zoom").reduce((s, x) => s * x.factor, 1) > 1.5);
assert.ok(!names(a).includes("click"));

// swipes, and the hand coming back is ignored
const palmAt = (x, y) => H(hand(x, y, { gesture: "Open_Palm", open: true }));
const swipe = (from, to) => names(run(new GestureEngine(), [...rep(6, (i) => palmAt(from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5)), ...rep(8, (i) => palmAt(to[0] + ((from[0] - to[0]) * i) / 7, to[1] + ((from[1] - to[1]) * i) / 7))]));
assert.deepEqual(swipe([0.7, 0.5], [0.3, 0.5]), ["back"]);
assert.deepEqual(swipe([0.3, 0.5], [0.7, 0.5]), ["forward"]);
assert.deepEqual(swipe([0.5, 0.75], [0.5, 0.35]), ["scroll"]);

// held signs fire once
for (const [g, c] of [["Thumb_Up", "top"], ["Thumb_Down", "bottom"], ["Victory", "search"], ["ILoveYou", "home"], ["Closed_Fist", "escape"]])
  assert.deepEqual(names(run(new GestureEngine(), rep(60, H(hand(0.5, 0.5, { gesture: g }))))), [c]);
assert.deepEqual(names(run(new GestureEngine(), rep(6, H(hand(0.5, 0.5, { gesture: "Victory" }))))), []); // too short

// palm pauses; nothing works until the palm is shown again
e = new GestureEngine();
assert.deepEqual(names(run(e, rep(40, palmAt(0.5, 0.5)))), ["pause"]);
assert.deepEqual(names(run(e, [...rep(4, H(hand(0.5, 0.5, { pinch: "index" }))), H(hand(0.5, 0.5))], 3000)), []);
assert.deepEqual(names(run(e, rep(40, palmAt(0.5, 0.5)), 4000)), ["resume"]);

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

// a relaxed hand (fingers stretched, no sign) moves the pointer too, and moving it fast is no swipe
e = new GestureEngine();
a = run(e, rep(12, (i) => H(hand(0.7 - i * 0.036, 0.52, { open: true }))));
assert.ok(e.pointer.x > 0.7);
assert.deepEqual(names(a), []);
// a sign the camera loses for one or two pictures still counts
assert.deepEqual(names(run(new GestureEngine(), rep(20, (i) => H(hand(0.5, 0.5, { gesture: i % 4 === 3 ? "None" : "Thumb_Up" }))))), ["top"]);
// the click lands where the pointer was before the fingers closed, even if closing them moved the hand
e = new GestureEngine();
run(e, rep(25, H(hand(0.4, 0.5))));
const aim = { ...e.pointer };
const closing = [0.1, 0.07, 0.045].map((g, i) => { const h = hand(0.4 + i * 0.01, 0.5 + i * 0.01); h.lm[8] = { x: h.lm[5].x, y: 0.42 }; h.lm[12] = { x: 0.3, y: 0.4 }; h.lm[4] = { x: h.lm[8].x + g, y: 0.42 }; return H(h); });
a = run(e, [...closing, ...rep(3, H(hand(0.42, 0.52, { pinch: "index" }))), H(hand(0.42, 0.52))], 1250);
const hit = a.find((x) => x.type === "click");
assert.ok(hit && Math.hypot(hit.x - aim.x, hit.y - aim.y) < 0.01, JSON.stringify([hit, aim]));
// fingers that rest together for long are no click
assert.deepEqual(names(run(new GestureEngine(), [...rep(5, H(hand(0.5, 0.5))), ...rep(40, H(hand(0.5, 0.5, { pinch: "index" }))), H(hand(0.5, 0.5))])), []);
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
