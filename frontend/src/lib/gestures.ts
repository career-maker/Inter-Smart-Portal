/** Turns what the camera sees (hand points, head angle, eyelids) into portal actions. No DOM here, so it can be checked with plain numbers. */
export type Point = { x: number; y: number };
/** side: the person's own left or right hand. */
export type HandFrame = { lm: Point[]; gesture: string; score: number; side?: "L" | "R" };
export type FaceFrame = { yaw: number; pitch: number; blinkL: number; blinkR: number; brow: number };
export type Frame = { t: number; hands: HandFrame[]; face?: FaceFrame | null };
export type Command = "back" | "forward" | "top" | "bottom" | "search" | "home" | "escape" | "zoomReset" | "pause" | "resume";
export type Action =
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number; y: number }
  | { type: "rightClick"; x: number; y: number }
  | { type: "cursor"; on: boolean }
  /** Share of the screen height or width; positive goes further down or right. */
  | { type: "scroll"; dx: number; dy: number }
  /** The page runs on after a swipe and slows down by itself. Screen shares per second. */
  | { type: "fling"; vx: number; vy: number }
  /** A whole sideways swipe has ended: back or forward when nothing under it scrolls sideways. */
  | { type: "swipe"; name: "back" | "forward" }
  | { type: "zoom"; factor: number }
  | { type: "command"; name: Command }
  | { type: "hold"; name: Command; progress: number };

const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Gestures that must be held still for a moment, so passing hand movements do nothing. */
const HOLDS: Record<string, [Command, number]> = {
  Thumb_Up: ["top", 700],
  Thumb_Down: ["bottom", 700],
  Victory: ["search", 700],
  ILoveYou: ["home", 800],
  Closed_Fist: ["escape", 900],
  Open_Palm: ["pause", 1500],
};
const HAND_FIRST_MS = 600;
const CENTRE_FRAMES = 15;
/** The camera misses or misreads a hand now and then; that long, a sign goes on as if nothing happened. */
const GRACE_MS = 250;
/** Thumb tip to index tip, in palm lengths: closer than the first is a pinch, further than the second lets go. */
const PINCH_ON = 0.27, PINCH_OFF = 0.42;
/** The pointer stays this long after the left index finger was last seen pointing. */
const CURSOR_MS = 350;
/** An index finger bent for longer than this is a hand at rest, not a click. */
const TAP_MS = 700;
/** Screen shares scrolled per picture height the hand moves. */
const SCROLL_GAIN = 3.5;

/** One Euro filter (Casiez, CHI 2012): steady while the hand is still, quick when it moves. Works in screen shares per second. */
class Steady {
  private x = 0; private v = 0; private t = -1;
  private min: number; private beta: number;
  constructor(min: number, beta: number) { this.min = min; this.beta = beta; }
  reset() { this.t = -1; }
  next(x: number, t: number) {
    if (this.t < 0 || t - this.t > 400) { this.x = x; this.v = 0; this.t = t; return x; }
    const dt = Math.max(0.001, (t - this.t) / 1000); this.t = t;
    const k = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    this.v += ((x - this.x) / dt - this.v) * k(1);
    this.x += (x - this.x) * k(this.min + this.beta * Math.abs(this.v));
    return this.x;
  }
}

export class GestureEngine {
  paused = false;
  /** 0.6 (slow) to 1.6 (fast). */
  speed = 1;
  pointer: Point = { x: 0.5, y: 0.5 };
  /** Camera picture width / height: 4:3 on a computer, 3:4 on a phone held upright. */
  aspect = 4 / 3;
  private lastHandAt = -1e9;
  private lastHand: Point | null = null;
  private zoomFrom = 0;
  private waitRelease = false;
  private headAt = -1e9;
  private cursor = { on: false, seen: -1e9 };
  private tap = { base: 0, seen: -1e9, down: 0, two: false };
  private zoom = { mode: "" as "" | "in" | "out", still: "", since: 0, gap: 0, moved: 0 };
  private stroke = { on: false, t: -1, last: { x: 0, y: 0 }, anchor: { x: 0, y: 0 }, anchorAt: 0, dir: { x: 0, y: 0 }, way: { x: 0, y: 0 }, rail: "", slowAt: 0, endedAt: -1e9, back: false, fast: [] as { t: number; x: number; y: number }[] };
  /** Where the pointer was a moment ago: closing the fingers or the eyes moves it, and the click belongs to the place before that. */
  private past: { t: number; p: Point; ready: boolean }[] = [];
  private handX = new Steady(0.35, 8);
  private handY = new Steady(0.35, 8);
  private headX = new Steady(0.35, 8);
  private headY = new Steady(0.35, 8);
  private swipe = { t: -1e9, axis: "", sign: 0 };
  private held = { key: "", since: 0, seen: 0, at: { x: 0, y: 0 }, fired: false };
  private centre = { n: 0, yaw: 0, pitch: 0, brow: 0, blinkL: 0, blinkR: 0 };
  private eyes = { shutAt: 0, winkAt: 0, winkSide: "", winkFired: false, browAt: 0, browFired: false, edgeAt: 0, lastT: 0 };
  /** How shut this person's eyes look to the camera when they close them: 0.44 for one, 0.75 for the next. Learned from every blink. */
  shutLevel = 0.6;
  private blink = { on: false, peak: 0, t: 0 };

  recentre() { this.centre = { n: 0, yaw: 0, pitch: 0, brow: 0, blinkL: 0, blinkR: 0 }; this.headX.reset(); this.headY.reset(); }
  get centring() { return this.centre.n < CENTRE_FRAMES; }
  setPaused(on: boolean) { this.paused = on; this.dropHand(0, []); }

  step(f: Frame): Action[] {
    const out: Action[] = [];
    if (f.hands.length) {
      this.lastHandAt = f.t;
      this.handStep(f, out);
    } else {
      const gone = f.t - this.lastHandAt;
      if (gone > GRACE_MS) this.dropHand(f.t, out);
      // The hand wins while it is in view: blinking must not click then.
      if (f.face && gone > HAND_FIRST_MS) { this.headAt = f.t; this.faceStep(f.t, f.face, out); this.show(!this.paused && !this.centring, out); }
      else {
        this.eyes = { ...this.eyes, shutAt: 0, winkAt: 0, browAt: 0, edgeAt: 0 };
        if (gone > GRACE_MS && f.t - this.headAt > 500) this.show(false, out);
      }
    }
    return out;
  }

  private dist(a: Point, b: Point) { return Math.hypot((a.x - b.x) * this.aspect, a.y - b.y); }
  private palm(h: HandFrame) { return this.dist(h.lm[0], h.lm[9]) || 0.001; }
  private fingersOpen(h: HandFrame) { return [8, 12, 16, 20].every((tip) => this.dist(h.lm[tip], h.lm[0]) > this.dist(h.lm[tip - 2], h.lm[0]) * 1.12); }

  /** tip further from the wrist than the joint below it. */
  private out(h: HandFrame, tip: number) { return this.dist(h.lm[tip], h.lm[0]) > this.dist(h.lm[tip - 2], h.lm[0]) * 1.12; }
  private gap(h: HandFrame) { return this.dist(h.lm[4], h.lm[8]) / this.palm(h); }
  private pinching(h: HandFrame, was: boolean) {
    // The finger must reach forward: in a fist the thumb rests on the curled fingers, and that is no pinch.
    return (was || (h.gesture !== "Closed_Fist" && this.dist(h.lm[8], h.lm[0]) > this.dist(h.lm[5], h.lm[0]) * 1.1)) && this.gap(h) < (was ? PINCH_OFF : h.gesture === "Pinch" ? 0.36 : PINCH_ON);
  }
  private pointing(h: HandFrame) { return h.gesture === "Pointing_Up" || (h.gesture === "None" && this.out(h, 8) && !this.out(h, 12) && !this.out(h, 16)); }

  private show(on: boolean, out: Action[]) {
    if (this.cursor.on === on) return;
    this.cursor.on = on;
    out.push({ type: "cursor", on });
  }

  /** A hand that leaves the picture never finishes a click. */
  private dropHand(t: number, out: Action[]) {
    this.zoomFrom = 0; this.past = [];
    this.dropRight(t, out);
    this.handX.reset(); this.handY.reset();
    this.held = { ...this.held, key: "", fired: false };
    this.cursor.seen = -1e9;
  }
  private dropRight(t: number, out: Action[]) {
    if (this.stroke.on) this.endStroke(t, out);
    this.stroke.t = -1; this.stroke.back = false;
    this.tap.down = 0; this.tap.base = 0; this.zoom.mode = ""; this.zoom.still = "";
  }

  private moveTo(t: number, x: number, y: number, ready: boolean, out: Action[]) {
    // Two or three screen dots of shake are not a movement.
    if (Math.hypot(x - this.pointer.x, y - this.pointer.y) > 0.002) this.pointer = { x: clamp(x), y: clamp(y) };
    this.past = this.past.filter((q) => t - q.t < 450);
    this.past.push({ t, p: this.pointer, ready });
    out.push({ type: "move", ...this.pointer });
  }

  /** The last place aimed at before the fingers or eyelids began to close. */
  private aimed(out: Action[]) {
    const steady = this.past.filter((q) => q.ready).pop();
    if (steady) this.pointer = steady.p;
    this.past = [];
    out.push({ type: "move", ...this.pointer });
    return { ...this.pointer };
  }

  private hold(t: number, key: string, at: Point, out: Action[], rule?: [Command, number]) {
    const h = this.held;
    if (h.key !== key) {
      if (h.key && t - h.seen <= GRACE_MS) return;
      this.held = { key, since: t, seen: t, at, fired: false };
      return;
    }
    if (this.dist(h.at, at) > 0.12) { this.held = { key, since: t, seen: t, at, fired: h.fired }; return; }
    h.seen = t;
    if (h.fired || !rule) return;
    const progress = Math.min(1, (t - h.since) / rule[1]);
    if (progress < 1) { if (progress > 0.2) out.push({ type: "hold", name: rule[0], progress }); return; }
    h.fired = true;
    if (rule[0] === "pause" || rule[0] === "resume") this.paused = rule[0] === "pause";
    out.push({ type: "command", name: rule[0] });
  }

  /** The left hand points and holds signs. The right hand is the touchpad: tap, swipe, pinch. */
  private handStep(f: Frame, out: Action[]) {
    const { t, hands } = f;
    const left = hands.find((h) => h.side === "L"), right = hands.find((h) => h.side === "R");

    if (this.paused) {
      this.show(false, out);
      const h = hands.find((x) => x.gesture === "Open_Palm");
      this.hold(t, h ? "resume" : "", (h || hands[0]).lm[9], out, h ? ["resume", 1000] : undefined);
      return;
    }

    if (left && right) {
      // Pinch with both hands and pull apart or together.
      const was = this.zoomFrom > 0;
      if (this.pinching(left, was) && this.pinching(right, was)) {
        const d = this.dist(left.lm[8], right.lm[8]);
        if (was) out.push({ type: "zoom", factor: d / this.zoomFrom });
        this.zoomFrom = d; this.held.key = "";
        this.dropRight(t, out);
        return;
      }
      if (left.gesture === "Open_Palm" && right.gesture === "Open_Palm") {
        this.zoomFrom = 0;
        this.hold(t, "two-palms", left.lm[9], out, ["zoomReset", 1000]);
        return;
      }
    }
    this.zoomFrom = 0;

    if (left && this.pointing(left)) {
      this.cursor.seen = t;
      // The knuckle, not the fingertip: it shakes less. The left hand has the left part of the picture to itself.
      const k = left.lm[5], w = 0.5 / this.speed, v = 0.5 / this.speed;
      this.moveTo(t, this.handX.next(clamp((1 - k.x - 0.33) / w + 0.5), t), this.handY.next(clamp((k.y - 0.52) / v + 0.5), t), true, out);
    }
    this.show(t - this.cursor.seen < CURSOR_MS, out);

    // A right hand at rest is often a fist or an open palm, so those two count as signs on the left hand only.
    const signOf = (h: HandFrame | undefined, skip: string[]) => (h && h.score > 0.55 && HOLDS[h.gesture] && !skip.includes(h.gesture) ? h : undefined);
    const sign = signOf(left, []) || (this.cursor.on ? undefined : signOf(right, ["Closed_Fist", "Open_Palm"]));
    this.hold(t, sign ? sign.side + sign.gesture : "", (sign || hands[0]).lm[9], out, sign && HOLDS[sign.gesture]);

    if (right) this.rightStep(t, right, out); else if (this.stroke.t >= 0 && t - this.stroke.t > GRACE_MS) this.dropRight(t, out);
  }

  private rightStep(t: number, h: HandFrame, out: Action[]) {
    if (this.zoomStep(t, h, out)) { if (this.stroke.on) this.endStroke(t, out); this.stroke.t = t; this.stroke.last = this.spot(h); this.stroke.anchor = this.stroke.last; this.tap.down = 0; return; }
    this.tapStep(t, h, out);
    this.strokeStep(t, h, out);
  }

  /** One-hand pinch. Held shut and then spread: larger. Thumb and index held open and then brought together: smaller. */
  private zoomStep(t: number, h: HandFrame, out: Action[]) {
    const z = this.zoom, gap = this.gap(h);
    const shut = this.pinching(h, z.still === "shut" || z.mode === "in");
    const wide = gap > 1.35 && this.out(h, 8) && !this.out(h, 12) && !this.out(h, 16);
    const still = shut ? "shut" : wide ? "wide" : "";
    if (still !== z.still) { z.still = still; z.since = t; }
    // Coming back after a pinch is not a pinch the other way: it has to be held for a moment first.
    if (still && t - z.since >= 250) {
      const mode = still === "shut" ? "in" : "out";
      if (z.mode !== mode) { z.mode = mode; z.gap = mode === "in" ? gap : 0.7; }
      if (mode === "in") z.gap = Math.min(z.gap, gap);
      z.moved = t;
    }
    if (!z.mode) return shut;
    const more = z.mode === "in" ? gap > Math.max(z.gap, 0.35) : gap < z.gap;
    if (more) {
      const from = z.mode === "in" ? Math.max(z.gap, 0.35) : z.gap;
      out.push({ type: "zoom", factor: (Math.min(gap, 1.8) + 0.5) / (Math.min(from, 1.8) + 0.5) });
      z.gap = gap; z.moved = t;
    }
    if (t - z.moved > 600) z.mode = "";
    return z.mode === "in" || shut || gap < 0.5;
  }

  /** The index finger bends and straightens, as on a touchpad: a click. Index and middle finger together: a right click. */
  private tapStep(t: number, h: HandFrame, out: Action[]) {
    const p = this.tap, len = (tip: number) => this.dist(h.lm[tip], h.lm[tip - 3]) / this.palm(h);
    const index = len(8);
    if (this.out(h, 16) || this.out(h, 20)) { p.down = 0; p.base = 0; return; }
    if (p.down) {
      if (t - p.down > TAP_MS) { p.down = 0; p.base = 0; return; }
      if (p.two && len(12) > p.base * 0.8) p.two = index > p.base * 0.7; // only the index finger went down
      if (index < p.base * 0.82) return;
      p.down = 0; p.seen = t;
      if (this.cursor.on) out.push({ type: p.two ? "rightClick" : "click", ...this.pointer });
      return;
    }
    if (p.base && t - p.seen < 400 && index < p.base * 0.7) { p.down = t; return; }
    if (!this.out(h, 8)) return;
    p.base = Math.max(p.base * 0.98, index); p.seen = t; p.two = this.out(h, 12);
  }

  /** In picture heights, as the person sees it: right and down are positive. */
  private spot(h: HandFrame): Point { return { x: -h.lm[9].x * this.aspect, y: h.lm[9].y }; }

  /** The open right hand is two fingers on a touchpad. Closing it a little lifts them off. */
  private strokeStep(t: number, h: HandFrame, out: Action[]) {
    const s = this.stroke, at = this.spot(h), size = this.palm(h);
    const open = h.gesture === "Open_Palm" || (h.gesture === "None" && this.fingersOpen(h));
    if (!open) { if (s.on && t - s.t > 120) this.endStroke(t, out); if (!s.on) s.t = t; s.last = at; s.anchor = at; s.anchorAt = t; s.back = false; return; }
    if (s.t < 0 || t - s.t > 400) { s.on = false; s.last = at; s.anchor = at; s.anchorAt = t; s.t = t; return; }
    const d = { x: at.x - s.last.x, y: at.y - s.last.y }, sec = Math.max(0.001, (t - s.t) / 1000);
    s.t = t; s.last = at;
    const slow = Math.hypot(d.x, d.y) / size / sec < 0.6; // hands per second
    if (!slow) s.slowAt = 0; else if (!s.slowAt) s.slowAt = t;
    const rested = s.slowAt > 0 && t - s.slowAt >= 150;

    if (!s.on) {
      if (rested) { s.back = false; s.anchor = at; s.anchorAt = t; return; }
      const m = { x: at.x - s.anchor.x, y: at.y - s.anchor.y }, far = Math.hypot(m.x, m.y);
      if (far < size * 0.3) return;
      const dir = { x: m.x / far, y: m.y / far };
      // Bringing the hand back for the next swipe does not undo this one.
      if (t - s.endedAt < 500 && dir.x * s.dir.x + dir.y * s.dir.y < -0.3) s.back = true;
      if (s.back) { s.anchor = at; return; }
      s.on = true; s.dir = dir; s.way = { x: 0, y: 0 }; s.fast = [];
      s.rail = Math.abs(dir.y) > Math.abs(dir.x) * 2.5 ? "y" : Math.abs(dir.x) > Math.abs(dir.y) * 2.5 ? "x" : "";
      d.x = m.x; d.y = m.y;
    } else if (d.x * s.dir.x + d.y * s.dir.y < -size * 0.08) { this.endStroke(t, out); s.back = true; s.anchor = at; return; }
    else if (rested) { this.endStroke(t, out); s.anchor = at; return; }

    if (s.rail === "x") d.y = 0; else if (s.rail === "y") d.x = 0;
    s.way.x += d.x; s.way.y += d.y;
    const g = SCROLL_GAIN * this.speed, dx = (d.x / this.aspect) * g, dy = d.y * g;
    s.fast = [...s.fast.filter((v) => t - v.t < 600), { t, x: dx / sec, y: dy / sec }];
    out.push({ type: "scroll", dx, dy });
  }

  private endStroke(t: number, out: Action[]) {
    const s = this.stroke, fastest = Math.max(...s.fast.map((q) => Math.hypot(q.x, q.y)), 0);
    const v = s.fast.filter((q) => t - q.t < 600 && Math.hypot(q.x, q.y) > fastest / 3).sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
    s.on = false; s.endedAt = t;
    if (s.rail === "x" && Math.abs(s.way.x) > 0.2) out.push({ type: "swipe", name: s.way.x > 0 ? "back" : "forward" });
    // The middle of the quick part, not its peak: one misread picture must not send the page flying.
    const m = v[Math.floor(v.length / 2)];
    if (m && Math.hypot(m.x, m.y) > 0.5) out.push({ type: "fling", vx: Math.max(-2, Math.min(2, m.x / 2)), vy: Math.max(-2, Math.min(2, m.y / 2)) });
  }

  private learnBlink(t: number, f: FaceFrame, open: number) {
    const b = this.blink, now = Math.min(f.blinkL, f.blinkR);
    if (now > open + 0.14) { if (!b.on) { b.on = true; b.t = t; b.peak = now; } b.peak = Math.max(b.peak, now); return; }
    if (!b.on || now > open + 0.1) return;
    b.on = false;
    // A quick blink falls between two pictures and looks less shut than it was, so it counts for less.
    this.shutLevel = Math.min(0.8, Math.max(0.35, this.shutLevel + (b.peak - this.shutLevel) * (b.peak > this.shutLevel || t - b.t > 350 ? 0.5 : 0.15)));
  }

  private faceStep(t: number, f: FaceFrame, out: Action[]) {
    const e = this.eyes, c = this.centre;
    const dt = Math.min(200, t - e.lastT); e.lastT = t;

    if (c.n < CENTRE_FRAMES && !this.paused) {
      if (c.n > 2 && (Math.abs(f.yaw - c.yaw) > 5 || Math.abs(f.pitch - c.pitch) > 5)) this.recentre(); // still moving
      if (f.blinkL > 0.6 && f.blinkR > 0.6) return;
      const m = this.centre; m.n++;
      for (const k of ["yaw", "pitch", "brow", "blinkL", "blinkR"] as const) m[k] += (f[k] - m[k]) / m.n;
      return;
    }

    // 0 = as open as when this person looks at the screen, 1 = as shut as when they close their eyes.
    const lid = (now: number, open: number) => (now - open) / Math.max(0.15, this.shutLevel - open);
    const L = lid(f.blinkL, c.blinkL), R = lid(f.blinkR, c.blinkR);
    this.learnBlink(t, f, (c.blinkL + c.blinkR) / 2);
    const both = Math.min(f.blinkL, f.blinkR);
    // Open again once the lids are well above their lowest point: someone who then looks down has not kept them shut.
    const shut = e.shutAt ? L > 0.5 && R > 0.5 && both > c.blinkL + (this.blink.peak - c.blinkL) * 0.6 : L > 0.7 && R > 0.7;
    // Looking further down or up changes how open the eyes seem, so the open level follows slowly.
    if (L < 0.5 && R < 0.5) for (const k of ["blinkL", "blinkR"] as const) c[k] += (f[k] - c[k]) * Math.min(1, dt / 4000);

    if (shut) { if (!e.shutAt) e.shutAt = t; e.winkAt = 0; e.edgeAt = 0; return; }
    if (e.shutAt) {
      const ms = t - e.shutAt; e.shutAt = 0;
      if (ms >= 2000) { this.paused = !this.paused; out.push({ type: "command", name: this.paused ? "pause" : "resume" }); }
      else if (!this.paused && ms >= 400 && ms <= 1300) out.push({ type: "click", ...this.aimed(out) });
      return;
    }
    if (this.paused) return;

    const side = L > 0.75 && R < 0.45 ? "L" : R > 0.75 && L < 0.45 ? "R" : "";
    if (side) {
      if (e.winkSide !== side || !e.winkAt) { e.winkAt = t; e.winkSide = side; e.winkFired = false; }
      else if (!e.winkFired && t - e.winkAt > 550) { e.winkFired = true; out.push({ type: "command", name: side === "L" ? "back" : "forward" }); }
      return;
    }
    e.winkAt = 0;

    if (f.brow - c.brow > 0.45) {
      if (!e.browAt) { e.browAt = t; e.browFired = false; }
      else if (!e.browFired && t - e.browAt > 600) { e.browFired = true; out.push({ type: "command", name: "escape" }); }
    } else e.browAt = 0;

    if (L > 0.5 || R > 0.5) return; // lids on the way down pull the head angle along
    const xs = 30 / this.speed, ys = 20 / this.speed;
    let x = 0.5 + (f.yaw - c.yaw) / xs, y = 0.5 - (f.pitch - c.pitch) / ys;
    // Pushing past an edge moves the middle along, as with a mouse, so a changed sitting position corrects itself.
    if (x < -0.05 || x > 1.05) { const over = x - (x < 0 ? -0.05 : 1.05); c.yaw += over * xs; x -= over; }
    if (y < -0.1 || y > 1.1) { const over = y - (y < 0 ? -0.1 : 1.1); c.pitch -= over * ys; y -= over; }
    this.moveTo(t, this.headX.next(x, t), this.headY.next(y, t), L < 0.3 && R < 0.3, out);

    const py = this.pointer.y, dir = py > 0.96 ? 1 : py < 0.04 ? -1 : 0;
    if (!dir) e.edgeAt = 0;
    else if (!e.edgeAt) e.edgeAt = t;
    else if (t - e.edgeAt > 500) out.push({ type: "scroll", dx: 0, dy: dir * 0.0007 * dt });
  }
}

type Seen = HandFrame & { label: "L" | "R"; sure: number };
/** Two readers each follow one hand. This tells them which hand is whose, and where not to look. */
export class HandPair {
  private votes = { L: 0, R: 0 };
  private at: { L: [number, number] | null; R: [number, number] | null } = { L: null, R: null };

  /** The part of the picture, left to right, to hide from this reader: where the other hand is. */
  cover(side: "L" | "R"): [number, number] | null {
    const other = this.at[side === "L" ? "R" : "L"];
    // The picture is not mirrored: the person's right hand is on its left.
    return other && (side === "L" ? [0, other[1] + 0.02] : [other[0] - 0.02, 1]);
  }

  merge(l: Seen | null, r: Seen | null): HandFrame[] {
    const out: HandFrame[] = [];
    for (const [side, h] of [["L", l], ["R", r]] as const) {
      if (!h) { this.votes[side] = 0; this.at[side] = null; continue; }
      const own = side === "L" ? h.lm[9].x > 0.5 : h.lm[9].x < 0.5;
      // A single picture can name the wrong hand, mostly with a pointing finger, so the votes of the last ones are added up.
      this.votes[side] = Math.max(-2, Math.min(2, this.votes[side] * 0.85 + (h.label === side ? h.sure : -h.sure) + (own ? 0.15 : -0.15)));
    }
    if (l && r && Math.hypot(l.lm[9].x - r.lm[9].x, l.lm[9].y - r.lm[9].y) < 0.08) {
      if (this.votes.L > this.votes.R) r = null; else l = null; // both read the same hand
    }
    for (const [side, h] of [["L", l], ["R", r]] as const) {
      const mine = h && this.votes[side] > 0.3;
      const xs = mine ? h.lm.map((p) => p.x) : [];
      this.at[side] = mine ? [Math.min(...xs), Math.max(...xs)] : null;
      if (mine) out.push({ lm: h.lm, gesture: h.gesture, score: h.score, side });
    }
    return out;
  }
}
