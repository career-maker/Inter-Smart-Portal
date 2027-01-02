"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { Crosshair, Pause, Play, Settings2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GestureEngine, HandPair, type Action, type Command, type FaceFrame } from "@/lib/gestures";
import { GestureGuide, type GuideFrame } from "./GestureGuide";

/** Hand and head control through the webcam or the phone's front camera. Pictures are read inside the browser and never saved or sent. */

/** At most one picture in this time: a webcam gives about 30 a second. */
const FRAME_MS = 30;

/** shut: how this person's closed eyes look to the camera, learned while they use it. */
type Prefs = { hands: boolean; eyes: boolean; speed: number; shut?: number };
type Status = "off" | "loading" | "on" | "error";
type Reply = { ready?: boolean; error?: string; hand?: Parameters<HandPair["merge"]>[0]; face?: FaceFrame | null };

const LEFT_GUIDE = [
  ["Point with your left index finger", "The pointer appears and follows your hand"],
  ["Lower that finger", "The pointer goes away"],
  ["Pinch: thumb and index finger together and apart", "Click (the right hand can do this too)"],
  ["Hold a fist", "Close the open window or menu"],
  ["Hold an open palm still for two seconds", "Pause; do it again to resume"],
];
const RIGHT_GUIDE = [
  ["Pinch: thumb and index finger together and apart", "Click where the left hand points (twice quickly: double click)"],
  ["Pinch and hold still for a second", "Right click"],
  ["Swipe down, up, sideways or diagonally", "The page goes that way, runs on and slows down"],
  ["Pinch, hold and move your hand", "Scroll slowly and exactly, in any direction"],
  ["Swipe right or left where nothing scrolls sideways", "Go back or forward"],
];
const BOTH_GUIDE = [
  ["Pinch with both hands, then move them apart or together", "Zoom in or out"],
  ["Show both open palms", "Zoom back to normal"],
  ["Thumb up / thumb down", "Top / bottom of the page"],
  ["Victory sign", "Open search"],
  ["Thumb, index and little finger up", "Go to the dashboard"],
];
const EYE_GUIDE = [
  ["Turn your head slightly", "Move the pointer"],
  ["Close both eyes for half a second", "Click"],
  ["Point at the very top or bottom edge", "Scroll"],
  ["Wink your left / right eye", "Go back / forward"],
  ["Raise your eyebrows", "Close the open window or menu"],
  ["Close both eyes for two seconds", "Pause; do it again to resume"],
];
const SAY: Record<Command, string> = {
  back: "Back", forward: "Forward", top: "Top of page", bottom: "Bottom of page", search: "Search", home: "Dashboard",
  escape: "Close", zoomReset: "Normal zoom", pause: "Paused", resume: "Resumed",
};

const cameraError = (e: unknown) => {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return "The camera is blocked. Allow it in the browser's address bar, then start again.";
  if (name === "NotFoundError") return "No camera was found on this device.";
  if (name === "NotReadableError") return "Another program is using the camera, for example a video meeting. Close it, then start again.";
  return "Hand and eye control could not start. Refresh the page, then try again.";
};

const CLICKABLE = "a[href], button, input, select, textarea, label, summary, [role='button'], [role='menuitem'], [role='tab'], [role='option'], [role='switch'], [role='checkbox']";
/** A hand or head is never as exact as a mouse, so a click just beside a button counts as on it. */
const NEAR = [10, 20].flatMap((d) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4) * d, Math.sin((k * Math.PI) / 4) * d]));
function aim(x: number, y: number) {
  for (const [dx, dy] of [[0, 0], ...NEAR]) if (at(x + dx, y + dy)?.closest(CLICKABLE)) return { x: x + dx, y: y + dy, hit: true };
  return { x, y, hit: false };
}

const at = (x: number, y: number) => document.elementFromPoint(Math.max(0, Math.min(x, innerWidth - 1)), Math.max(0, Math.min(y, innerHeight - 1)));

/** What can still scroll that way under the pointer, as with a mouse wheel. */
function scrollerFor(el: Element | null, axis: "x" | "y", way: number): Element | null {
  const root = document.scrollingElement || document.documentElement;
  for (let n: Element | null = el; n; n = n.parentElement) {
    const [now, size, view] = axis === "y" ? [n.scrollTop, n.scrollHeight, n.clientHeight] : [n.scrollLeft, n.scrollWidth, n.clientWidth];
    if (size <= view + 1 || (way < 0 ? now <= 0 : now >= size - view - 1)) continue;
    const s = getComputedStyle(n), flow = axis === "y" ? s.overflowY : s.overflowX;
    if (n === root ? flow !== "hidden" : /auto|scroll/.test(flow)) return n;
  }
  return null;
}

function press(x: number, y: number, right: boolean, double: boolean) {
  const el = at(x, y);
  if (!el) return null;
  const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window, button: right ? 2 : 0, detail: 1 };
  const pointer = { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true };
  const held = right ? 2 : 1;
  el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: held }));
  if (el.dispatchEvent(new MouseEvent("mousedown", { ...base, buttons: held }))) {
    const f = el.closest<HTMLElement>("a[href], button, input, textarea, select, [tabindex], [contenteditable='true']");
    if (f) f.focus({ preventScroll: true }); else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  if (right) el.dispatchEvent(new MouseEvent("contextmenu", base));
  el.dispatchEvent(new PointerEvent("pointerup", pointer));
  el.dispatchEvent(new MouseEvent("mouseup", base));
  if (right) return el;
  el.dispatchEvent(new MouseEvent("click", base));
  if (double) el.dispatchEvent(new MouseEvent("dblclick", { ...base, detail: 2 }));
  return el;
}

export function GestureControl({ userId, open, onClose, onSearch }: { userId: number | string; open: boolean; onClose: () => void; onSearch: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const prefKey = `gesture_control_${userId}`;
  const [prefs, setPrefs] = useState<Prefs>({ hands: true, eyes: false, speed: 1 });
  const [wanted, setWanted] = useState(false);
  const [status, setStatus] = useState<Status>("off");
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [note, setNote] = useState("");
  const [seen, setSeen] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [list, setList] = useState<{ el: HTMLSelectElement; x: number; y: number } | null>(null);
  const [guideOn, setGuideOn] = useState(false);
  const feed = useRef<((f: GuideFrame) => void) | null>(null);
  const engine = useRef<GestureEngine | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const pointerOn = useRef(false);
  /** Scrolling still to be done, and the run-on after a swipe, spread over the screen's own frames. */
  const flow = useRef({ x: 0, y: 0, vx: 0, vy: 0, last: 0, frame: 0, sideways: false });
  const typed = useRef(false);
  const lastClick = useRef({ t: 0, el: null as Element | null });
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Choices belong to this person on this computer. The camera comes back after a reload of the same tab only, never by itself in a new one.
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) || "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is not there while the server renders
      setPrefs({ hands: p.hands !== false, eyes: p.eyes === true, speed: Math.min(1.6, Math.max(0.6, Number(p.speed) || 1)), shut: Number(p.shut) || undefined });
      setGuideOn(localStorage.getItem(`gesture_guide_${userId}`) !== "3");
      setWanted(sessionStorage.getItem("gesture_control_on") === String(userId));
    } catch {}
  }, [prefKey, userId]);
  const savePrefs = (p: Prefs) => {
    setPrefs(p);
    try { localStorage.setItem(prefKey, JSON.stringify(p)); } catch {}
  };
  const endGuide = () => {
    setGuideOn(false);
    try { localStorage.setItem(`gesture_guide_${userId}`, "3"); } catch {}
  };
  const turn = useCallback((on: boolean) => {
    setWanted(on);
    setError("");
    if (!on) { setZoom(1); setList(null); }
    try { if (on) sessionStorage.setItem("gesture_control_on", String(userId)); else sessionStorage.removeItem("gesture_control_on"); } catch {}
  }, [userId]);

  // Going back by accident would lose what was typed, so back, forward and home stop once something is typed on a page.
  useEffect(() => {
    typed.current = false;
    const onInput = () => { typed.current = true; };
    document.addEventListener("input", onInput, true);
    return () => document.removeEventListener("input", onInput, true);
  }, [pathname]);

  const say = (text: string) => {
    setNote(text);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 1600);
  };

  /** Scrolling goes to what is under the pointer, or to the middle of the screen while there is none. */
  const focusPoint = () => {
    const p = pointerOn.current && engine.current ? engine.current.pointer : { x: 0.5, y: 0.45 };
    return at(p.x * innerWidth, p.y * innerHeight);
  };
  const run = (now: number) => {
    const f = flow.current, dt = Math.min(50, now - f.last);
    f.last = now;
    const part = 1 - Math.exp(-dt / 50);
    const x = f.x * part + f.vx * dt, y = f.y * part + f.vy * dt;
    f.x -= f.x * part; f.y -= f.y * part;
    const slower = Math.exp(-dt / 325); // the run-on of a touchpad
    f.vx *= slower; f.vy *= slower;
    const el = focusPoint();
    for (const [axis, by] of [["x", x], ["y", y]] as const) {
      if (Math.abs(by) < 0.05) continue;
      const target = scrollerFor(el, axis, by);
      if (target) { target.scrollBy({ [axis === "x" ? "left" : "top"]: by, behavior: "instant" }); if (axis === "x") f.sideways = true; }
    }
    if (Math.abs(f.x) + Math.abs(f.y) > 0.5 || Math.hypot(f.vx, f.vy) > 0.02) f.frame = requestAnimationFrame(run);
    else { f.frame = 0; f.x = f.y = f.vx = f.vy = 0; }
  };
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  const startFlow = () => {
    const f = flow.current;
    if (!f.frame) { f.last = performance.now(); f.frame = requestAnimationFrame((n) => runRef.current(n)); }
  };
  useEffect(() => { const f = flow.current; return () => cancelAnimationFrame(f.frame); }, []);

  const act = (a: Action) => {
    const ring = cursor.current;
    const e = engine.current;
    if (!ring || !e) return;
    if (a.type === "cursor") {
      pointerOn.current = a.on;
      ring.dataset.on = a.on ? "1" : "";
    } else if (a.type === "move") {
      ring.style.transform = `translate(${a.x * innerWidth}px, ${a.y * innerHeight}px)`;
      ring.dataset.hit = aim(a.x * innerWidth, a.y * innerHeight).hit ? "1" : "";
    } else if (a.type === "click" || a.type === "rightClick") {
      const { x, y } = aim(a.x * innerWidth, a.y * innerHeight), now = performance.now();
      const under = at(x, y);
      ring.animate([{ scale: "1" }, { scale: ".6" }, { scale: "1" }], 220);
      const el = press(x, y, a.type === "rightClick", now - lastClick.current.t < 600 && lastClick.current.el === under);
      lastClick.current = { t: now, el: under };
      // A browser opens its own drop-down list only for a real mouse, so show the options ourselves.
      const select = a.type === "click" ? el?.closest("select") : null;
      if (select && !select.disabled && !select.multiple) setList({ el: select, x, y });
      else if (!el?.closest("[data-gesture-list]")) setList(null);
      if (a.type === "click" && el?.closest("input[type='file']")) say("Choose files with the mouse");
    } else if (a.type === "scroll") {
      const f = flow.current;
      f.vx = f.vy = 0;
      f.x += a.dx * innerWidth; f.y += a.dy * innerHeight;
      startFlow();
    } else if (a.type === "fling") {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const f = flow.current;
      f.vx = (a.vx * innerWidth) / 1000; f.vy = (a.vy * innerHeight) / 1000;
      startFlow();
    } else if (a.type === "swipe") {
      const moved = flow.current.sideways;
      flow.current.sideways = false;
      if (!moved && !scrollerFor(focusPoint(), "x", a.name === "back" ? 1 : -1)) actRef.current({ type: "command", name: a.name });
    } else if (a.type === "zoom") {
      setZoom((z) => Math.min(2, Math.max(0.6, z * a.factor)));
    } else if (a.type === "hold") {
      setNote(`Hold: ${SAY[a.name]}`);
      clearTimeout(noteTimer.current);
      noteTimer.current = setTimeout(() => setNote(""), 400);
    } else {
      const name = a.name;
      if (typed.current && (name === "back" || name === "forward" || name === "home")) { say("Stayed here: you have typed on this page"); return; }
      say(SAY[name]);
      if (name === "back") router.back();
      else if (name === "forward") router.forward();
      else if (name === "home") router.push("/dashboard");
      else if (name === "search") onSearch();
      else if (name === "zoomReset") setZoom(1);
      else if (name === "pause" || name === "resume") setPaused(name === "pause");
      else if (name === "escape") {
        setList(null);
        (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      } else {
        const s = scrollerFor(focusPoint(), "y", name === "top" ? -1 : 1);
        s?.scrollTo({ top: name === "top" ? 0 : s.scrollHeight });
      }
    }
  };
  const actRef = useRef(act);
  useEffect(() => { actRef.current = act; });

  useEffect(() => { if (engine.current) engine.current.speed = prefs.speed; }, [prefs.speed]);

  const { hands, eyes } = prefs;
  useEffect(() => {
    if (!wanted || (!hands && !eyes)) return;
    const el = video.current, ring = cursor.current;
    if (!el) return;
    let live = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    // One reader for each hand; the first one also reads the face, which is looked at only while no hand is up.
    const workers: Worker[] = [];
    const pair = new HandPair();
    const eng = new GestureEngine();
    eng.speed = prefs.speed;
    if (prefs.shut) eng.shutLevel = Math.min(0.8, Math.max(0.35, prefs.shut));
    engine.current = eng;

    const fail = (e: unknown) => {
      if (!live) return;
      console.error("Hand and eye control", e);
      setError(cameraError(e));
      setStatus("error");
      setWanted(false);
      try { sessionStorage.removeItem("gesture_control_on"); } catch {}
    };
    // Nobody touches a phone used this way, so it would lock itself. Not every browser can stop that.
    let awake: WakeLockSentinel | undefined;
    const stayAwake = () => navigator.wakeLock?.request("screen").then((w) => { if (live) awake = w; else w.release(); }).catch(() => {});
    const closeCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
    const openCamera = async () => {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 30 }, facingMode: "user" }, audio: false });
      if (!live || document.hidden) { s.getTracks().forEach((t) => t.stop()); return; }
      closeCamera();
      stream = s;
      s.getVideoTracks()[0].onended = () => fail(new DOMException("", "NotReadableError"));
      el.srcObject = s;
      await el.play();
      stayAwake();
    };

    // One picture at a time: the next is taken when the worker has read the last one.
    let lastFrame = -1, sentAt = 0, label = "", turn = 0, handAt = -1e9, waiting = 0;
    const sides = hands ? (["L", "R"] as const) : (["L"] as const);
    let replies: Reply[] = [], busy = [true, true];
    const next = async () => {
      if (!live) return;
      if (stream && el.readyState >= 2 && el.currentTime !== lastFrame) {
        lastFrame = el.currentTime;
        try {
          const face = eyes && performance.now() - handAt > 500;
          // With no hand about, looking for one in every third picture leaves the time to the head and eyes.
          const hand = hands && (!face || turn % 3 === 0);
          // The readers share the graphics card. One that has no hand looks only now and then, so the hand that is up is read twice as often.
          const all = !busy.some(Boolean) || turn % 4 === 0;
          const ask = sides.map((_, i) => i).filter((i) => all || busy[i] || (face && i === 0));
          turn++;
          const pictures = await Promise.all(ask.map(() => createImageBitmap(el)));
          if (!live || workers.length < sides.length) { pictures.forEach((p) => p.close()); return; }
          sentAt = performance.now();
          waiting = ask.length; replies = [];
          ask.forEach((i, k) => workers[i].postMessage({ t: sentAt, picture: pictures[k], hand, face: face && i === 0, cover: pair.cover(sides[i]) }, [pictures[k]]));
          return;
        } catch { /* the camera was just closed; look again shortly */ }
      }
      timer = setTimeout(next, FRAME_MS);
    };
    const onReply = (i: number, data: Reply) => {
      if (!live) return;
      if (data.error) { fail(new Error(data.error)); return; }
      replies[i] = data;
      if (--waiting) return;
      if (data.ready) {
        // One after the other: the second reader then finds everything the browser has prepared for the first.
        if (workers.length < sides.length) { begin(workers.length); return; }
        setStatus("on");
      }
      else {
        const found = hands ? pair.merge(replies[0]?.hand || null, replies[1]?.hand || null) : [], face = replies[0]?.face;
        busy = sides.map((side) => found.some((h) => h.side === side));
        if (replies.some((q) => q?.hand)) handAt = sentAt;
        if (el.videoHeight) eng.aspect = el.videoWidth / el.videoHeight;
        const actions = eng.step({ t: sentAt, hands: found, face });
        // While practising, only the guide itself can be clicked and nothing else happens on the page.
        const practice = feed.current;
        for (const a of actions) {
          if (!practice || a.type === "move" || a.type === "cursor") actRef.current(a);
          else if (a.type === "click" && at(a.x * innerWidth, a.y * innerHeight)?.closest(".gc-guide")) actRef.current(a);
        }
        practice?.({ hands: found, face, actions, engine: eng, aspect: eng.aspect });
        const text = found.length > 1 ? "Both hands seen" : found.length ? (found[0].side === "L" ? "Left hand seen" : "Right hand seen") : face ? (eng.centring ? "Look at the middle of the screen" : "Face seen") : hands ? (eyes ? "Show your hands or face" : "Show your hands") : "Face not seen";
        if (text !== label) { label = text; setSeen(text); }
      }
      timer = setTimeout(next, Math.max(0, (eng.paused ? 200 : FRAME_MS) - (performance.now() - sentAt)));
    };

    const begin = (i: number) => {
      const w = new Worker("/gesture-worker.js?v=3", { type: "module" });
      workers.push(w);
      w.onmessage = ({ data }: MessageEvent<Reply>) => onReply(i, data);
      w.onerror = (e) => fail(new Error(e.message || "worker"));
      waiting = 1; replies = [];
      w.postMessage({ start: { hand: hands, eyes: eyes && i === 0 } });
    };

    // The camera is let go while the tab is hidden, so its light goes off and other programs can use it.
    const onVisible = () => {
      if (document.hidden) closeCamera();
      else if (!stream) openCamera().catch(fail);
    };

    (async () => {
      setStatus("loading");
      setError("");
      setPaused(false);
      try {
        if (!navigator.mediaDevices) throw new DOMException("", "NotFoundError");
        await openCamera();
        if (!live) return;
        begin(0);
        document.addEventListener("visibilitychange", onVisible);
      } catch (e) { fail(e); }
    })();

    return () => {
      live = false;
      if (eyes) {
        try { localStorage.setItem(prefKey, JSON.stringify({ ...JSON.parse(localStorage.getItem(prefKey) || "{}"), shut: +eng.shutLevel.toFixed(2) })); } catch {}
      }
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      closeCamera();
      workers.forEach((w) => w.terminate());
      pointerOn.current = false;
      if (ring) ring.dataset.on = "";
      awake?.release().catch(() => {});
      engine.current = null;
      setStatus((s) => (s === "error" ? s : "off"));
    };
    // The speed is applied by its own effect; restarting the camera for it would be slow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, hands, eyes]);

  const togglePause = () => {
    const next = !paused;
    engine.current?.setPaused(next);
    setPaused(next);
  };

  const choice = hands && eyes ? "both" : eyes ? "eyes" : "hands";
  const CHOICES = [
    ["hands", "Hands", "Left hand points, pinch to click, right hand scrolls"],
    ["eyes", "Head and eyes", "Turn your head to point, close your eyes to click"],
    ["both", "Both together", "Head and eyes take over while no hand is up"],
  ] as const;
  const guide = (title: string, rows: string[][]) => (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-slate-800">{title}</h3>
      <dl className="divide-y divide-slate-200 text-sm">
        {rows.map(([how, what]) => <div key={how} className="grid grid-cols-[3fr_2fr] gap-3 py-1.5"><dt className="text-slate-700">{how}</dt><dd className="font-medium text-slate-800">{what}</dd></div>)}
      </dl>
    </section>
  );
  const running = wanted && (hands || eyes);

  return (
    <>
      <Dialog open={open || settingsOpen} onOpenChange={(o) => { if (!o) { onClose(); setSettingsOpen(false); } }}>
        <DialogContent className="max-w-none gap-0 sm:max-w-[min(720px,94vw)]">
          <DialogHeader>
            <DialogTitle>Hand and eye control</DialogTitle>
            <DialogDescription>Use the portal through your camera, without touching it</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-4 overflow-y-auto p-1">
            <p className="text-sm text-slate-700">The camera picture is read on this device only. It is never recorded, saved or sent anywhere. The camera switches off when you leave this tab.</p>
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-800">Control with</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {CHOICES.map(([value, label, hint]) => (
                  <label key={value} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 has-checked:border-[var(--portal-primary-color)] has-checked:ring-1 has-checked:ring-[var(--portal-primary-color)]">
                    <input type="radio" name="gesture-choice" value={value} checked={choice === value} onChange={() => savePrefs({ ...prefs, hands: value !== "eyes", eyes: value !== "hands" })} className="mt-0.5 size-4 accent-[var(--portal-primary-color)]" />
                    <span><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="block text-xs text-slate-600">{hint}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-3 text-sm font-medium text-slate-800">
              Pointer speed
              <input type="range" min={0.6} max={1.6} step={0.1} value={prefs.speed} onChange={(e) => savePrefs({ ...prefs, speed: Number(e.target.value) })} className="flex-1 accent-[var(--portal-primary-color)]" />
            </label>
            <button type="button" onClick={() => { turn(!running); if (!running) { onClose(); setSettingsOpen(false); } }}
              className="h-10 cursor-pointer rounded-lg bg-[var(--portal-primary-color)] px-5 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)] disabled:cursor-not-allowed disabled:opacity-50">
              {running ? "Turn off" : "Turn on"}
            </button>
            <button type="button" onClick={() => { setGuideOn(true); if (!running) turn(true); onClose(); setSettingsOpen(false); }}
              className="ml-2 h-10 cursor-pointer rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)] disabled:cursor-not-allowed disabled:opacity-50">
              Practise with the guide
            </button>
            {hands && <>{guide("Left hand: pointer", LEFT_GUIDE)}{guide("Right hand: touchpad", RIGHT_GUIDE)}{guide("Either hand, or both", BOTH_GUIDE)}</>}
            {eyes && guide("Head and eyes", EYE_GUIDE)}
            <p className="text-xs text-slate-600">Typing, choosing files and picking dates in the calendar still need your hands on the device. Face the light, about an arm&apos;s length from the camera. On a phone, stand it upright against something; it uses more battery, and the first start downloads about 26 MB, so use Wi-Fi.</p>
          </div>
        </DialogContent>
      </Dialog>

      {(running || status === "error") && createPortal(
        <div className="gc-root">
          {running && <style>{`main{zoom:${zoom.toFixed(3)}}main,main[data-phone-dock]{padding-bottom:120px!important}@media(max-width:767px){main,main[data-phone-dock]{padding-bottom:210px!important}}`}</style>}
          {running && <div ref={cursor} className="gc-cursor" aria-hidden="true"><span /></div>}
          <section className="gc-panel" aria-label="Hand and eye control">
            {running && <video ref={video} muted playsInline aria-hidden="true" />}
            <p role="status">{status === "error" ? error : note || (status !== "on" ? "Getting ready. The first time takes up to half a minute" : paused ? "Paused" : zoom !== 1 ? `${seen} · ${Math.round(zoom * 100)}%` : seen || "Starting the camera")}</p>
            <div className="gc-actions">
              {running && status === "on" && <button type="button" className="gc-btn" onClick={togglePause} aria-label={paused ? "Resume" : "Pause"} title={paused ? "Resume" : "Pause"}>{paused ? <Play /> : <Pause />}</button>}
              {running && eyes && <button type="button" className="gc-btn" onClick={() => engine.current?.recentre()} aria-label="Re-centre the pointer" title="Look at the middle of the screen, then press"><Crosshair /></button>}
              <button type="button" className="gc-btn" onClick={() => setSettingsOpen(true)} aria-label="Gestures and settings" title="Gestures and settings"><Settings2 /></button>
              <button type="button" className="gc-btn" onClick={() => { turn(false); setStatus("off"); }} aria-label="Turn off" title="Turn off"><X /></button>
            </div>
          </section>
          {running && guideOn && !open && !settingsOpen && <GestureGuide feedRef={feed} hands={hands} eyes={eyes} ready={status === "on"} onDone={endGuide} />}
          {list && (
            <div data-gesture-list role="listbox" aria-label="Options" className="gc-list" style={{ left: Math.min(list.x, innerWidth - 270), top: Math.max(8, Math.min(list.y, innerHeight - 330)) }}>
              {Array.from(list.el.options).map((o, i) => (
                <button key={i} type="button" role="option" aria-selected={o.selected} disabled={o.disabled} onClick={() => {
                  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(list.el, o.value);
                  list.el.dispatchEvent(new Event("input", { bubbles: true }));
                  list.el.dispatchEvent(new Event("change", { bubbles: true }));
                  setList(null);
                }}>{o.text}</button>
              ))}
            </div>
          )}
        </div>, document.body)}
    </>
  );
}
