/** Turns what the camera sees (hand points, head angle, eyelids) into portal actions. No DOM here, so it can be checked with plain numbers. */
export type Point = { x: number; y: number; z?: number };
/** What the last second of movement looks like (public/vision/hand-moves-1.mjs): how sure it is of a swipe, and the swipe's direction. */
export type Move = { sure: number; x: number; y: number };
/** side: the person's own left or right hand. */
export type HandFrame = { lm: Point[]; gesture: string; score: number; side?: "L" | "R"; move?: Move | null };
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
  Closed_Fist: ["escape", 1100],
  Open_Palm: ["pause", 1500],
};
const HAND_FIRST_MS = 600;
const CENTRE_FRAMES = 15;
/** The camera misses or misreads a hand now and then; that long, a sign goes on as if nothing happened. */
const GRACE_MS = 250;
/** Thumb tip to index tip, in palm lengths with depth: closer than the first is a pinch, further than the second lets go. */
const PINCH_ON = 0.3, PINCH_OFF = 0.45;
/** A pinch counts only when the fingers were this far apart just before: a relaxed hand also rests with them together. */
const WIDE = 0.55;
/** And the tips must come this close, with the hand nearly still (palm lengths in 300 ms). Measured on 148 recordings: six out of seven false clicks go away. */
const TOUCH = 0.25, STILL = 0.4;
/** The pointer stays this long after the left index finger was last seen pointing. */
const CURSOR_MS = 350;
/** Thumb and index finger shut and open again within the first time: a click. Kept shut and still for the second: a right click. */
const TAP_MS = 600, LONG_MS = 900;
/** A pinching hand that moves this far, in palm lengths, is dragging the page and not clicking. */
const DRAG = 0.35;
/** The wind-up of a swipe often looks like a short moving pinch, so dragging starts only after this long. */
const DRAG_MS = 250;
/** Screen shares scrolled per picture height a pinching hand moves. */
const SCROLL_GAIN = 3.5;
/** A swipe moves the page about three quarters of the screen: speed in screens per second, which fades as on a touchpad. An open palm is clearly meant, so less is enough. */
const SWIPE_SPEED = 2.4, SWIPE_SURE = 0.9, PALM_SURE = 0.65;
/** After a swipe the hand comes back; that long, nothing else counts as one. */
const SWIPE_REST_MS = 450;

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
  private headAt = -1e9;
  private cursor = { on: false, seen: -1e9 };
  private pinch = { L: this.noPinch(), R: this.noPinch() };
  private flick = { armed: true, calmAt: 0, at: -1e9, sure: 0 };
  /** Where the pointer was a moment ago: closing the fingers or the eyes moves it, and the click belongs to the place before that. */
  private past: { t: number; p: Point; ready: boolean }[] = [];
  private handX = new Steady(0.35, 8);
  private handY = new Steady(0.35, 8);
  private headX = new Steady(0.35, 8);
  private headY = new Steady(0.35, 8);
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
  private dist3(a: Point, b: Point) { return Math.hypot((a.x - b.x) * this.aspect, a.y - b.y, ((a.z || 0) - (b.z || 0)) * this.aspect); }
  private noPinch() { return { at: 0, wideAt: -1e9, from: { x: 0, y: 0 }, last: { x: 0, y: 0 }, t: 0, min: 9, trail: [] as { t: number; at: Point }[], state: "" as "" | "tap" | "drag" | "dead", fast: [] as { t: number; x: number; y: number }[] }; }
  private palm(h: HandFrame) { return this.dist(h.lm[0], h.lm[9]) || 0.001; }

  /** tip further from the wrist than the joint below it. */
  private out(h: HandFrame, tip: number) { return this.dist(h.lm[tip], h.lm[0]) > this.dist(h.lm[tip - 2], h.lm[0]) * 1.12; }
  private gap(h: HandFrame) { return this.dist3(h.lm[4], h.lm[8]) / (this.dist3(h.lm[0], h.lm[9]) || 0.001); }
  private pinching(h: HandFrame, was: boolean) {
    // The finger must reach forward: in a fist the thumb rests on the curled fingers, and that is no pinch.
    return (was || (h.gesture !== "Closed_Fist" && this.dist(h.lm[8], h.lm[0]) > this.dist(h.lm[5], h.lm[0]) * 1.1)) && this.gap(h) < (was ? PINCH_OFF : PINCH_ON);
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
    this.dropPinch(t, "L", out); this.dropPinch(t, "R", out);
    this.handX.reset(); this.handY.reset();
    this.held = { ...this.held, key: "", fired: false };
    this.cursor.seen = -1e9;
  }
  private dropPinch(t: number, side: "L" | "R", out: Action[]) {
    if (this.pinch[side].state === "drag") this.endDrag(t, side, out);
    this.pinch[side] = this.noPinch();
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

  /** The left hand points and holds signs. The right hand scrolls by moving. Either one clicks with a pinch, and both together zoom. */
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
      const was = this.zoomFrom > 0;
      if (this.pinching(left, was || !!this.pinch.L.state) && this.pinching(right, was || !!this.pinch.R.state)) {
        const d = this.dist(left.lm[8], right.lm[8]);
        if (was) out.push({ type: "zoom", factor: d / this.zoomFrom });
        this.zoomFrom = d; this.held.key = "";
        // Letting go of one hand first must not click or scroll.
        for (const side of ["L", "R"] as const) this.pinch[side] = { ...this.noPinch(), at: t, state: "dead" };
        if (this.cursor.on) this.cursor.seen = t;
        return;
      }
      if (left.gesture === "Open_Palm" && right.gesture === "Open_Palm") {
        this.zoomFrom = 0;
        this.hold(t, "two-palms", left.lm[9], out, ["zoomReset", 1000]);
        return;
      }
    }
    this.zoomFrom = 0;

    const pinched = left ? this.pinchStep(t, left, "L", out) : false;
    if (left && !pinched && this.pointing(left)) {
      this.cursor.seen = t;
      // The knuckle, not the fingertip: it shakes less. The left hand has the left part of the picture to itself.
      const k = left.lm[5], w = 0.5 / this.speed, v = 0.5 / this.speed;
      this.moveTo(t, this.handX.next(clamp((1 - k.x - 0.33) / w + 0.5), t), this.handY.next(clamp((k.y - 0.52) / v + 0.5), t), this.gap(left) > PINCH_OFF * 1.3, out);
    } else if (pinched && this.cursor.on) this.cursor.seen = t;
    this.show(t - this.cursor.seen < CURSOR_MS, out);

    // A right hand at rest is often a fist or an open palm, so those two count as signs on the left hand only.
    const signOf = (h: HandFrame | undefined, skip: string[]) => (h && h.score > 0.55 && HOLDS[h.gesture] && !skip.includes(h.gesture) ? h : undefined);
    const sign = signOf(left, []) || (this.cursor.on ? undefined : signOf(right, ["Closed_Fist", "Open_Palm"]));
    this.hold(t, sign ? sign.side + sign.gesture : "", (sign || hands[0]).lm[9], out, sign && HOLDS[sign.gesture]);

    if (!left) this.forget(t, "L", out);
    if (right) { this.pinchStep(t, right, "R", out); this.swipeStep(t, right, out); } else this.forget(t, "R", out);
  }

  /** The left hand moves the pointer a little as it pinches; the right hand does not touch it. */
  private target(side: "L" | "R", out: Action[]) { return side === "L" ? this.aimed(out) : { ...this.pointer }; }

  /** In picture heights, as the person sees it: right and down are positive. */
  private spot(h: HandFrame): Point { return { x: -h.lm[9].x * this.aspect, y: h.lm[9].y }; }

  /** A hand missed in one or two pictures goes on where it was. */
  private forget(t: number, side: "L" | "R", out: Action[]) { if (this.pinch[side].state && t - this.pinch[side].t > GRACE_MS) this.dropPinch(t, side, out); }

  /** Thumb and index finger together and apart again on one spot: a click where the pointer is. Together and moving: the page moves along. True while shut. */
  private pinchStep(t: number, h: HandFrame, side: "L" | "R", out: Action[]) {
    const p = this.pinch[side], at = this.spot(h), gap = this.gap(h), size = this.palm(h);
    const moved = (from: Point) => Math.hypot(at.x - from.x, at.y - from.y) / size;
    p.trail = [...p.trail.filter((q) => t - q.t < 300), { t, at }];
    if (!this.pinching(h, !!p.state)) {
      if (p.state === "drag") this.endDrag(t, side, out);
      else if (p.state === "tap" && t - p.at <= TAP_MS && p.min < TOUCH && this.cursor.on) out.push({ type: "click", ...this.target(side, out) });
      p.state = ""; p.t = t;
      if (gap > WIDE) p.wideAt = t;
      return false;
    }
    if (!p.state) Object.assign(p, { state: t - p.wideAt < 400 && moved(p.trail[0].at) < STILL ? "tap" : "dead", at: t, from: at, min: gap, fast: [] });
    const d = { x: at.x - p.last.x, y: at.y - p.last.y }, sec = Math.max(0.001, (t - p.t) / 1000);
    p.t = t; p.last = at; p.min = Math.min(p.min, gap);
    if (p.state === "tap") {
      if (moved(p.from) > DRAG) p.state = t - p.at < DRAG_MS ? "dead" : "drag";
      else if (t - p.at > LONG_MS) { p.state = "dead"; if (this.cursor.on) out.push({ type: "rightClick", ...this.target(side, out) }); }
    } else if (p.state === "drag") {
      const g = SCROLL_GAIN * this.speed, dx = (d.x / this.aspect) * g, dy = d.y * g;
      p.fast = [...p.fast.filter((v) => t - v.t < 200), { t, x: dx / sec, y: dy / sec }];
      out.push({ type: "scroll", dx, dy });
    }
    return true;
  }

  /** Let go while moving: the page runs on. */
  private endDrag(t: number, side: "L" | "R", out: Action[]) {
    const v = this.pinch[side].fast.filter((q) => t - q.t < 200).sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
    // The middle one, not the fastest: one misread picture must not send the page flying.
    const m = v[Math.floor(v.length / 2)], most = (n: number) => Math.max(-SWIPE_SPEED, Math.min(SWIPE_SPEED, n));
    if (m && Math.hypot(m.x, m.y) > 0.3) out.push({ type: "fling", vx: most(m.x), vy: most(m.y) });
  }

  /** The right hand swipes: the page goes the way the hand went. */
  private swipeStep(t: number, h: HandFrame, out: Action[]) {
    const f = this.flick, m = h.move, sure = m?.sure || 0, was = f.sure, need = h.gesture === "Open_Palm" ? PALM_SURE : SWIPE_SURE;
    f.sure = sure;
    if (sure < 0.4) { if (!f.calmAt) f.calmAt = t; if (t - f.calmAt >= 80 && t - f.at > SWIPE_REST_MS) f.armed = true; } else f.calmAt = 0;
    // Two pictures in a row must agree.
    if (!m || !f.armed || h.gesture === "Pointing_Up" || sure < need || was < need || this.pinch.R.state === "drag") return;
    f.armed = false; f.at = t; f.calmAt = 0;
    this.pinch.R.state = this.pinch.R.state && "dead";
    // Nearly straight is straight; the rest goes diagonally.
    const x = Math.abs(m.x) < Math.abs(m.y) * 0.4 ? 0 : m.x, y = Math.abs(m.y) < Math.abs(m.x) * 0.4 ? 0 : m.y, n = Math.hypot(x, y) || 1;
    out.push({ type: "fling", vx: (x / n) * SWIPE_SPEED, vy: (y / n) * SWIPE_SPEED });
    if (!y) out.push({ type: "swipe", name: x > 0 ? "back" : "forward" });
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
      if (mine) out.push({ lm: h.lm, gesture: h.gesture, score: h.score, side, move: h.move });
    }
    return out;
  }
}
