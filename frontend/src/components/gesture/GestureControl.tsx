"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { Crosshair, Pause, Play, Settings2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { GestureEngine, type Action, type Command, type FaceFrame, type HandFrame } from "@/lib/gestures";
import { GestureGuide, type GuideFrame } from "./GestureGuide";

/** Hand and head control through the webcam or the phone's front camera. Pictures are read inside the browser and never saved or sent. */

const FRAME_MS = 40;

/** shut: how this person's closed eyes look to the camera, learned while they use it. */
type Prefs = { hands: boolean; eyes: boolean; speed: number; shut?: number };
type Status = "off" | "loading" | "on" | "error";
type Reply = { ready?: boolean; error?: string; hands?: HandFrame[]; face?: FaceFrame | null };

const HAND_GUIDE = [
  ["Point with your index finger and move your hand", "Move the pointer"],
  ["Touch thumb and index finger, then let go", "Click (twice quickly: double click)"],
  ["Touch thumb and middle finger, then let go", "Right click"],
  ["Hold thumb and index finger together and move", "Drag the page to scroll"],
  ["Pinch with both hands, move them apart or together", "Zoom in or out"],
  ["Show both open palms", "Zoom back to normal"],
  ["Swipe an open hand up or down", "Scroll one screen"],
  ["Swipe an open hand right or left", "Go back or forward"],
  ["Thumb up / thumb down", "Top / bottom of the page"],
  ["Victory sign", "Open search"],
  ["Thumb, index and little finger up", "Go to the dashboard"],
  ["Hold a fist", "Close the open window or menu"],
  ["Hold an open palm still for two seconds", "Pause; do it again to resume"],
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

function scrollerFor(el: Element | null, dx: number, dy: number): Element {
  for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (dy && n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(s.overflowY)) return n;
    if (Math.abs(dx) > Math.abs(dy) && n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) return n;
  }
  return document.scrollingElement || document.documentElement;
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
  const typed = useRef(false);
  const lastClick = useRef({ t: 0, el: null as Element | null });
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Choices belong to this person on this computer. The camera comes back after a reload of the same tab only, never by itself in a new one.
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) || "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is not there while the server renders
      setPrefs({ hands: p.hands !== false, eyes: p.eyes === true, speed: Math.min(1.6, Math.max(0.6, Number(p.speed) || 1)), shut: Number(p.shut) || undefined });
      setGuideOn(localStorage.getItem(`gesture_guide_${userId}`) !== "1");
      setWanted(sessionStorage.getItem("gesture_control_on") === String(userId));
    } catch {}
  }, [prefKey, userId]);
  const savePrefs = (p: Prefs) => {
    setPrefs(p);
    try { localStorage.setItem(prefKey, JSON.stringify(p)); } catch {}
  };
  const endGuide = () => {
    setGuideOn(false);
    try { localStorage.setItem(`gesture_guide_${userId}`, "1"); } catch {}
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

  const act = (a: Action) => {
    const ring = cursor.current;
    const e = engine.current;
    if (!ring || !e) return;
    if (a.type === "move") {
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
      const target = scrollerFor(at(e.pointer.x * innerWidth, e.pointer.y * innerHeight), a.dx, a.dy);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollBy({ left: a.dx * innerWidth, top: a.dy * innerHeight, behavior: a.smooth && !calm ? "smooth" : "instant" });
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
        const s = scrollerFor(at(e.pointer.x * innerWidth, e.pointer.y * innerHeight), 0, 1);
        s.scrollTo({ top: name === "top" ? 0 : s.scrollHeight });
      }
    }
  };
  const actRef = useRef(act);
  useEffect(() => { actRef.current = act; });

  useEffect(() => { if (engine.current) engine.current.speed = prefs.speed; }, [prefs.speed]);

  const { hands, eyes } = prefs;
  useEffect(() => {
    if (!wanted || (!hands && !eyes)) return;
    const el = video.current;
    if (!el) return;
    let live = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let worker: Worker | null = null;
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
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
      if (!live || document.hidden) { s.getTracks().forEach((t) => t.stop()); return; }
      closeCamera();
      stream = s;
      s.getVideoTracks()[0].onended = () => fail(new DOMException("", "NotReadableError"));
      el.srcObject = s;
      await el.play();
      stayAwake();
    };

    // One picture at a time: the next is taken when the worker has read the last one.
    let lastFrame = -1, sentAt = 0, label = "";
    const next = async () => {
      if (!live) return;
      if (stream && el.readyState >= 2 && el.currentTime !== lastFrame) {
        lastFrame = el.currentTime;
        try {
          const picture = await createImageBitmap(el);
          if (!live || !worker) { picture.close(); return; }
          sentAt = performance.now();
          worker.postMessage({ t: sentAt, picture }, [picture]);
          return;
        } catch { /* the camera was just closed; look again shortly */ }
      }
      timer = setTimeout(next, FRAME_MS);
    };
    const onReply = ({ data }: MessageEvent<Reply>) => {
      if (!live) return;
      if (data.error) { fail(new Error(data.error)); return; }
      if (data.ready) setStatus("on");
      else {
        const found = data.hands || [], face = data.face;
        if (el.videoHeight) eng.aspect = el.videoWidth / el.videoHeight;
        const actions = eng.step({ t: sentAt, hands: found, face });
        // While practising, only the guide itself can be clicked and nothing else happens on the page.
        const practice = feed.current;
        for (const a of actions) {
          if (!practice || a.type === "move") actRef.current(a);
          else if (a.type === "click" && at(a.x * innerWidth, a.y * innerHeight)?.closest(".gc-guide")) actRef.current(a);
        }
        practice?.({ hands: found, face, actions, engine: eng, aspect: eng.aspect });
        const text = found.length ? "Hand seen" : face ? (eng.centring ? "Look at the middle of the screen" : "Face seen") : hands ? "Show your hand" : "Face not seen";
        if (text !== label) { label = text; setSeen(text); }
      }
      timer = setTimeout(next, Math.max(0, (eng.paused ? 200 : FRAME_MS) - (performance.now() - sentAt)));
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
        worker = new Worker("/gesture-worker.js", { type: "module" });
        worker.onmessage = onReply;
        worker.onerror = (e) => fail(new Error(e.message || "worker"));
        worker.postMessage({ start: { hands, eyes } });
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
      worker?.terminate();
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

  const row = (label: string, hint: string, key: "hands" | "eyes") => (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-3">
      <span><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="block text-xs text-slate-600">{hint}</span></span>
      <Switch aria-label={label} checked={prefs[key]} onCheckedChange={(on) => savePrefs({ ...prefs, [key]: on })} />
    </div>
  );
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
            <div className="grid gap-3 sm:grid-cols-2">
              {row("Hand gestures", "Point, pinch, swipe and signs", "hands")}
              {row("Head and eyes", "Turn your head to point, blink to click", "eyes")}
            </div>
            <label className="flex items-center gap-3 text-sm font-medium text-slate-800">
              Pointer speed
              <input type="range" min={0.6} max={1.6} step={0.1} value={prefs.speed} onChange={(e) => savePrefs({ ...prefs, speed: Number(e.target.value) })} className="flex-1 accent-[var(--portal-primary-color)]" />
            </label>
            <button type="button" disabled={!hands && !eyes} onClick={() => { turn(!running); if (!running) { onClose(); setSettingsOpen(false); } }}
              className="h-10 cursor-pointer rounded-lg bg-[var(--portal-primary-color)] px-5 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)] disabled:cursor-not-allowed disabled:opacity-50">
              {running ? "Turn off" : "Turn on"}
            </button>
            <button type="button" disabled={!hands && !eyes} onClick={() => { setGuideOn(true); if (!running) turn(true); onClose(); setSettingsOpen(false); }}
              className="ml-2 h-10 cursor-pointer rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)] disabled:cursor-not-allowed disabled:opacity-50">
              Practise with the guide
            </button>
            {hands && guide("Hand gestures", HAND_GUIDE)}
            {eyes && guide("Head and eyes", EYE_GUIDE)}
            <p className="text-xs text-slate-600">Typing, choosing files and picking dates in the calendar still need your hands on the device. Face the light, about an arm&apos;s length from the camera. On a phone, stand it upright against something; it uses more battery, and the first start downloads about 26 MB, so use Wi-Fi.</p>
          </div>
        </DialogContent>
      </Dialog>

      {(running || status === "error") && createPortal(
        <div className="gc-root">
          {running && <style>{`main{zoom:${zoom.toFixed(3)}}main,main[data-phone-dock]{padding-bottom:120px!important}@media(max-width:767px){main,main[data-phone-dock]{padding-bottom:210px!important}}`}</style>}
          {running && <div ref={cursor} className="gc-cursor" data-paused={paused || status !== "on" ? "1" : ""} aria-hidden="true"><span /></div>}
          <section className="gc-panel" aria-label="Hand and eye control">
            {running && <video ref={video} muted playsInline aria-hidden="true" />}
            <p role="status">{status === "error" ? error : note || (status !== "on" ? "Starting the camera" : paused ? "Paused" : zoom !== 1 ? `${seen} · ${Math.round(zoom * 100)}%` : seen || "Starting the camera")}</p>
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
