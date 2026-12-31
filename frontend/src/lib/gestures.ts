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

export class GestureEngine {
  paused = false;
  /** 0.6 (slow) to 1.6 (fast). */
  speed = 1;
  pointer: Point = { x: 0.5, y: 0.5 };
  /** Camera picture width / height: 4:3 on a computer, 3:4 on a phone held upright. */
  aspect = 4 / 3;
  private lastHandAt = -1e9;
  private lastHand: Point | null = null;
  private pinch: { kind: "index" | "middle"; at: Point; from: Point; last: Point; dragging: boolean } | null = null;
  private zoomFrom = 0;
  private waitRelease = false;
  private trail: { t: number; p: Point }[] = [];
  private swipe = { t: -1e9, axis: "", sign: 0 };
  private held = { key: "", since: 0, seen: 0, at: { x: 0, y: 0 }, fired: false };
  private centre = { n: 0, yaw: 0, pitch: 0, brow: 0 };
  private eyes = { shutAt: 0, winkAt: 0, winkSide: "", winkFired: false, browAt: 0, browFired: false, edgeAt: 0, lastT: 0 };

  recentre() { this.centre = { n: 0, yaw: 0, pitch: 0, brow: 0 }; }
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
    this.pinch = null; this.zoomFrom = 0; this.waitRelease = false; this.trail = []; this.lastHand = null;
    this.held = { ...this.held, key: "", fired: false };
  }

  private moveTo(x: number, y: number, out: Action[]) {
    const p = this.pointer;
    const d = Math.hypot(x - p.x, y - p.y);
    const k = Math.min(0.85, 0.12 + d * 5); // small shakes are smoothed away, big moves follow at once
    this.pointer = { x: clamp(p.x + (x - p.x) * k), y: clamp(p.y + (y - p.y) * k) };
    out.push({ type: "move", ...this.pointer });
  }

  private hold(t: number, key: string, at: Point, out: Action[], rule?: [Command, number]) {
    const h = this.held;
    if (h.key !== key || this.dist(h.at, at) > 0.09) { this.held = { key, since: t, seen: t, at, fired: false }; return; }
    h.seen = t;
    if (h.fired || !rule) return;
    const progress = Math.min(1, (t - h.since) / rule[1]);
    if (progress < 1) { if (progress > 0.25) out.push({ type: "hold", name: rule[0], progress }); return; }
    h.fired = true;
    if (rule[0] === "pause" || rule[0] === "resume") this.paused = rule[0] === "pause";
    out.push({ type: "command", name: rule[0] });
  }

  private handStep(f: Frame, out: Action[]) {
    const { t, hands } = f;
    // Stay with the same hand when a second one appears.
    const near = this.lastHand;
    const h = near ? [...hands].sort((a, b) => this.dist(a.lm[9], near) - this.dist(b.lm[9], near))[0] : hands[0];
    const centre = h.lm[9];
    this.lastHand = centre;
    const palmShown = h.gesture === "Open_Palm" && h.score > 0.55;

    if (this.paused) {
      this.hold(t, palmShown ? "resume" : "", centre, out, palmShown ? ["resume", 1000] : undefined);
      return;
    }

    // The finger must reach forward: while pointing, the thumb rests on the curled middle finger, and that is no pinch.
    const pinching = (x: HandFrame, tip: number, was: boolean) =>
      x.gesture !== "Closed_Fist" && this.dist(x.lm[tip], x.lm[0]) > this.dist(x.lm[tip - 3], x.lm[0]) * 1.1 && this.dist(x.lm[4], x.lm[tip]) / this.palm(x) < (was ? 0.37 : 0.27);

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
          if (!p.dragging && this.dist(p.from, centre) > 0.05) p.dragging = true;
          if (p.dragging) out.push({ type: "scroll", dx: (centre.x - p.last.x) * 2 * this.speed, dy: (p.last.y - centre.y) * 2.5 * this.speed });
        }
        p.last = centre;
        this.held.seen = t;
        return;
      }
      this.pinch = null;
      if (!p.dragging) out.push({ type: p.kind === "index" ? "click" : "rightClick", ...p.at });
      return;
    }
    if ((index || middle) && !palmShown) {
      this.pinch = { kind: index ? "index" : "middle", at: { ...this.pointer }, from: centre, last: centre, dragging: false };
      this.trail = []; this.held.key = ""; this.held.seen = t;
      return;
    }

    if (this.fingersOpen(h)) this.swipeStep(t, centre, out); else this.trail = [];

    const rule = h.score > 0.55 ? HOLDS[h.gesture] : undefined;
    this.hold(t, rule ? h.gesture : "", centre, out, rule);
    if (!rule && !this.fingersOpen(h)) {
      // The knuckle, not the fingertip: it stays put while the fingers close for a click.
      const k = h.lm[5];
      const w = 0.62 / this.speed, v = 0.5 / this.speed;
      this.moveTo((1 - k.x - 0.5) / w + 0.5, (k.y - 0.52) / v + 0.5, out);
    }
  }

  private swipeStep(t: number, p: Point, out: Action[]) {
    this.trail = this.trail.filter((q) => t - q.t < 400);
    this.trail.push({ t, p });
    if (t - this.swipe.t < 500) { this.trail = [{ t, p }]; return; }
    const a = this.trail[0].p;
    const dx = -(p.x - a.x) * this.aspect, dy = p.y - a.y; // mirrored: the user's right is +
    const axis = Math.abs(dx) > Math.abs(dy) * 1.6 ? "x" : Math.abs(dy) > Math.abs(dx) * 1.6 ? "y" : "";
    if (!axis || Math.abs(axis === "x" ? dx : dy) < 0.22) return;
    const sign = Math.sign(axis === "x" ? dx : dy);
    this.trail = [{ t, p }];
    // Bringing the hand back after a swipe is not a swipe the other way.
    if (this.swipe.axis === axis && this.swipe.sign === -sign && t - this.swipe.t < 1300) return;
    this.swipe = { t, axis, sign };
    this.held.key = "";
    if (axis === "y") out.push({ type: "scroll", dx: 0, dy: -sign * 0.8, smooth: true });
    else out.push({ type: "command", name: sign > 0 ? "back" : "forward" }); // like a touchpad
  }

  private faceStep(t: number, f: FaceFrame, out: Action[]) {
    const e = this.eyes, c = this.centre;
    const dt = Math.min(200, t - e.lastT); e.lastT = t;
    const shut = f.blinkL > 0.5 && f.blinkR > 0.5;

    if (shut) { if (!e.shutAt) e.shutAt = t; e.winkAt = 0; e.edgeAt = 0; return; }
    if (e.shutAt) {
      const ms = t - e.shutAt; e.shutAt = 0;
      if (ms >= 2000) { this.paused = !this.paused; out.push({ type: "command", name: this.paused ? "pause" : "resume" }); }
      else if (!this.paused && ms >= 350 && ms <= 1200) out.push({ type: "click", ...this.pointer });
      return;
    }
    if (this.paused) return;

    if (c.n < CENTRE_FRAMES) {
      c.n++; c.yaw += (f.yaw - c.yaw) / c.n; c.pitch += (f.pitch - c.pitch) / c.n; c.brow += (f.brow - c.brow) / c.n;
      return;
    }

    const side = f.blinkL > 0.5 && f.blinkR < 0.3 ? "L" : f.blinkR > 0.5 && f.blinkL < 0.3 ? "R" : "";
    if (side) {
      if (e.winkSide !== side || !e.winkAt) { e.winkAt = t; e.winkSide = side; e.winkFired = false; }
      else if (!e.winkFired && t - e.winkAt > 450) { e.winkFired = true; out.push({ type: "command", name: side === "L" ? "back" : "forward" }); }
      return;
    }
    e.winkAt = 0;

    if (f.brow - c.brow > 0.45) {
      if (!e.browAt) { e.browAt = t; e.browFired = false; }
      else if (!e.browFired && t - e.browAt > 600) { e.browFired = true; out.push({ type: "command", name: "escape" }); }
    } else e.browAt = 0;

    if (f.blinkL > 0.35 || f.blinkR > 0.35) return; // lids on the way down pull the head angle along
    this.moveTo(0.5 + ((f.yaw - c.yaw) / 30) * this.speed, 0.5 - ((f.pitch - c.pitch) / 20) * this.speed, out);

    const y = this.pointer.y, dir = y > 0.96 ? 1 : y < 0.04 ? -1 : 0;
    if (!dir) e.edgeAt = 0;
    else if (!e.edgeAt) e.edgeAt = t;
    else if (t - e.edgeAt > 500) out.push({ type: "scroll", dx: 0, dy: dir * 0.0007 * dt });
  }
}
