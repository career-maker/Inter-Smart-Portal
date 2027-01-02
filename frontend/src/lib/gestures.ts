/** Turns what the camera sees (hand points, head angle, eyelids) into portal actions. No DOM here, so it can be checked with plain numbers. */
export type Point = { x: number; y: number };
export type HandFrame = { lm: Point[]; gesture: string; score: number };
export type FaceFrame = { yaw: number; pitch: number; blinkL: number; blinkR: number; brow: number };
export type Frame = { t: number; hands: HandFrame[]; face?: FaceFrame | null };
export type Command = "back" | "forward" | "top" | "bottom" | "search" | "home" | "escape" | "zoomReset" | "pause" | "resume";
export type Action =
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number; y: number }
  | { type: "rightClick"; x: number; y: number }
  /** Share of the screen height or width; positive goes further down or right. */
  | { type: "scroll"; dx: number; dy: number; smooth?: boolean }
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
/** Thumb tip to fingertip, in palm lengths: closer than the first is a pinch, further than the second lets go. */
const PINCH_ON = 0.27, PINCH_OFF = 0.42;
/** A pinch held still for longer than this is a resting hand, not a click. */
const PINCH_CLICK_MS = 1500;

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
  private pinch: { kind: "index" | "middle"; t: number; at: Point; from: Point; last: Point; dragging: boolean } | null = null;
  private zoomFrom = 0;
  private waitRelease = false;
  private trail: { t: number; p: Point; palm: boolean }[] = [];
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
  setPaused(on: boolean) { this.paused = on; this.dropHand(); }

  step(f: Frame): Action[] {
    const out: Action[] = [];
    if (f.hands.length) {
      this.lastHandAt = f.t;
      this.handStep(f, out);
    } else {
      if (f.t - this.held.seen > 250) this.dropHand();
      // The hand wins while it is in view: blinking must not click then.
      if (f.face && f.t - this.lastHandAt > HAND_FIRST_MS) this.faceStep(f.t, f.face, out);
      else this.eyes = { ...this.eyes, shutAt: 0, winkAt: 0, browAt: 0, edgeAt: 0 };
    }
    return out;
  }

  private dist(a: Point, b: Point) { return Math.hypot((a.x - b.x) * this.aspect, a.y - b.y); }
  private palm(h: HandFrame) { return this.dist(h.lm[0], h.lm[9]) || 0.001; }
  private fingersOpen(h: HandFrame) { return [8, 12, 16, 20].every((tip) => this.dist(h.lm[tip], h.lm[0]) > this.dist(h.lm[tip - 2], h.lm[0]) * 1.12); }

  /** A hand that leaves the picture never finishes a click. */
  private dropHand() {
    this.pinch = null; this.zoomFrom = 0; this.waitRelease = false; this.trail = []; this.lastHand = null; this.past = [];
    this.handX.reset(); this.handY.reset();
    this.held = { ...this.held, key: "", fired: false };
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

  private handStep(f: Frame, out: Action[]) {
    const { t, hands } = f;
    // Stay with the same hand when a second one appears.
    const near = this.lastHand;
    const h = near ? [...hands].sort((a, b) => this.dist(a.lm[9], near) - this.dist(b.lm[9], near))[0]
      : [...hands].sort((a, b) => this.palm(b) - this.palm(a))[0];
    const centre = h.lm[9];
    this.lastHand = centre;
    const palmShown = h.gesture === "Open_Palm" && h.score > 0.55;

    if (this.paused) {
      this.hold(t, palmShown ? "resume" : "", centre, out, palmShown ? ["resume", 1000] : undefined);
      return;
    }

    // The finger must reach forward: while pointing, the thumb rests on the curled middle finger, and that is no pinch.
    const gap = (x: HandFrame, tip: number) => this.dist(x.lm[4], x.lm[tip]) / this.palm(x);
    const pinching = (x: HandFrame, tip: number, was: boolean) =>
      (was || (x.gesture !== "Closed_Fist" && this.dist(x.lm[tip], x.lm[0]) > this.dist(x.lm[tip - 3], x.lm[0]) * 1.1)) && gap(x, tip) < (was ? PINCH_OFF : tip === 8 && x.gesture === "Pinch" ? 0.36 : PINCH_ON);

    // Two hands: pinch with both and pull apart or together.
    if (hands.length > 1) {
      const both = hands.slice(0, 2).every((x) => pinching(x, 8, this.zoomFrom > 0));
      if (both) {
        const d = this.dist(hands[0].lm[8], hands[1].lm[8]);
        if (this.zoomFrom) out.push({ type: "zoom", factor: d / this.zoomFrom });
        this.zoomFrom = d; this.pinch = null; this.waitRelease = true;
        this.held.key = "";
        return;
      }
      this.zoomFrom = 0;
      if (hands.slice(0, 2).every((x) => x.gesture === "Open_Palm")) {
        this.trail = [];
        this.hold(t, "two-palms", centre, out, ["zoomReset", 1000]);
        return;
      }
    } else this.zoomFrom = 0;

    const index = pinching(h, 8, this.pinch?.kind === "index" || this.waitRelease);
    const middle = !index && pinching(h, 12, this.pinch?.kind === "middle");
    if (this.waitRelease) { if (index || middle) return; this.waitRelease = false; }

    if (this.pinch) {
      const p = this.pinch;
      if (p.kind === "index" ? index : middle) {
        if (p.kind === "index") {
          if (!p.dragging && this.dist(p.from, centre) > Math.max(0.03, this.palm(h) * 0.35)) p.dragging = true;
          if (p.dragging) out.push({ type: "scroll", dx: (centre.x - p.last.x) * 2 * this.speed, dy: (p.last.y - centre.y) * 2.5 * this.speed });
        }
        p.last = centre;
        this.held.seen = t;
        return;
      }
      this.pinch = null;
      if (!p.dragging && t - p.t < PINCH_CLICK_MS) out.push({ type: p.kind === "index" ? "click" : "rightClick", ...p.at });
      return;
    }
    if ((index || middle) && !palmShown) {
      this.pinch = { kind: index ? "index" : "middle", t, at: this.aimed(out), from: centre, last: centre, dragging: false };
      this.trail = []; this.held.key = ""; this.held.seen = t;
      return;
    }

    if (palmShown || this.fingersOpen(h)) this.swipeStep(t, centre, palmShown, this.palm(h), out); else this.trail = [];

    const rule = h.score > 0.55 ? HOLDS[h.gesture] : undefined;
    this.hold(t, rule ? h.gesture : "", centre, out, rule);
    if (rule) return;
    // The knuckle, not the fingertip: it stays put while the fingers close for a click.
    const k = h.lm[5];
    const w = 0.62 / this.speed, v = 0.5 / this.speed;
    const ready = Math.min(gap(h, 8), gap(h, 12)) > 0.6;
    this.moveTo(t, this.handX.next(clamp((1 - k.x - 0.5) / w + 0.5), t), this.handY.next(clamp((k.y - 0.52) / v + 0.5), t), ready, out);
  }

  private swipeStep(t: number, p: Point, palm: boolean, size: number, out: Action[]) {
    this.trail = this.trail.filter((q) => t - q.t < 450);
    this.trail.push({ t, p, palm });
    if (t - this.swipe.t < 500) { this.trail = [{ t, p, palm }]; return; }
    // A relaxed hand on its way somewhere is not a swipe: the open palm must be seen for most of it.
    if (this.trail.filter((q) => q.palm).length * 2 < this.trail.length) return;
    const a = this.trail[0].p;
    const dx = -(p.x - a.x) * this.aspect, dy = p.y - a.y; // mirrored: the user's right is +
    const axis = Math.abs(dx) > Math.abs(dy) * 1.6 ? "x" : Math.abs(dy) > Math.abs(dx) * 1.6 ? "y" : "";
    // Measured in hands, so it is the same movement near the camera and far from it.
    if (!axis || Math.abs(axis === "x" ? dx : dy) < Math.min(0.3, Math.max(0.12, size * 1.3))) return;
    const sign = Math.sign(axis === "x" ? dx : dy);
    this.trail = [{ t, p, palm }];
    // Bringing the hand back after a swipe is not a swipe the other way.
    if (this.swipe.axis === axis && this.swipe.sign === -sign && t - this.swipe.t < 1300) return;
    this.swipe = { t, axis, sign };
    this.held.key = "";
    if (axis === "y") out.push({ type: "scroll", dx: 0, dy: -sign * 0.8, smooth: true });
    else out.push({ type: "command", name: sign > 0 ? "back" : "forward" }); // like a touchpad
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
