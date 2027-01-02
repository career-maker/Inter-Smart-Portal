"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Check } from "lucide-react";
import type { Action, FaceFrame, GestureEngine, HandFrame } from "@/lib/gestures";

/** What the camera saw in one picture, and what it would do. */
export type GuideFrame = { hands: HandFrame[]; face?: FaceFrame | null; actions: Action[]; engine: GestureEngine; aspect: number };

/** Right hands as their owner sees them in a mirror; a left hand is the same drawing turned over. Drawn from real people's hands (HaGRIDv2), 21 points each on a 100 by 100 sheet. */
const POSES = {
  palm: [[57,86],[44,81],[37,68],[36,57],[32,48],[45,50],[44,36],[44,27],[45,19],[53,49],[51,33],[51,23],[51,14],[60,50],[59,35],[58,26],[57,17],[68,54],[67,43],[66,35],[64,29]],
  point: [[50,86],[40,78],[35,66],[39,56],[45,49],[39,48],[39,32],[40,22],[41,14],[49,50],[50,42],[47,54],[45,61],[57,55],[56,50],[52,63],[51,68],[65,60],[62,56],[58,65],[57,68]],
  pinch: [[58,86],[46,79],[38,72],[30,66],[25,59],[51,52],[40,44],[33,48],[29,54],[56,48],[50,33],[46,23],[44,14],[61,49],[62,34],[62,23],[61,14],[66,54],[71,42],[74,34],[75,27]],
  bent: [[56,77],[44,69],[33,54],[34,38],[44,30],[39,36],[37,23],[38,39],[39,44],[48,36],[47,25],[46,44],[47,46],[57,38],[56,27],[55,46],[56,49],[67,41],[65,32],[63,45],[64,48]],
  spread: [[67,86],[54,81],[42,72],[30,67],[20,67],[52,49],[50,33],[50,23],[50,14],[61,50],[61,43],[61,57],[61,65],[71,54],[71,48],[69,61],[67,68],[80,58],[80,52],[76,60],[74,65]],
  thumb: [[75,75],[67,55],[57,39],[51,26],[50,15],[37,50],[25,54],[31,55],[38,54],[36,63],[27,64],[33,64],[40,64],[37,75],[31,74],[36,74],[43,74],[40,85],[34,83],[40,83],[46,82]],
};
const FINGERS = [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

function Hand({ points, size = 9 }: { points: number[][]; size?: number }) {
  const line = (ids: number[]) => ids.map((i) => points[i].join(",")).join(" ");
  return (
    <g strokeWidth={size} strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" fill="none">
      <polygon points={line([0, 1, 5, 9, 13, 17])} fill="currentColor" />
      {FINGERS.map((f) => <polyline key={f[0]} points={line(f)} />)}
    </g>
  );
}

function Face({ turn = 0, nod = 0, shut = false }: { turn?: number; nod?: number; shut?: boolean }) {
  const x = 50 + turn, y = 46 - nod;
  return (
    <g stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" fill="none">
      <ellipse cx={50} cy={50} rx={27} ry={34} />
      {[-11, 11].map((d) => shut ? <path key={d} d={`M${x + d - 5} ${y}q5 4 10 0`} /> : <circle key={d} cx={x + d} cy={y} r={2.6} fill="currentColor" />)}
      <path d={`M${x - 7} ${y + 21}q7 5 14 0`} />
    </g>
  );
}

type Pose = keyof typeof POSES;
/** One hand of a drawing. Two poses take turns. */
type Drawn = { side: "L" | "R"; pose: Pose; then?: Pose; motion?: "side" | "down" };
type Step = {
  part: "hands" | "eyes"; title: string; text: string; tip: string;
  hands?: Drawn[]; face?: "look" | "turn" | "shut";
  /** Ring targets to reach, a button to press, or something that is counted from the camera. */
  task?: "targets" | "button";
  /** Share of the step done, added up picture by picture. */
  count?: (f: GuideFrame) => number;
};
const did = (f: GuideFrame, name: string) => f.actions.some((a) => a.type === "command" && a.name === name);

const STEPS: Step[] = [
  { part: "hands", hands: [{ side: "L", pose: "palm" }, { side: "R", pose: "palm" }], title: "Show both hands", text: "Sit about an arm's length from the camera and raise both hands, palms to the screen.", tip: "Keep them apart, each on its own side. Light on your hands helps.", count: (f) => (f.hands.length > 1 ? 0.1 : 0) },
  { part: "hands", hands: [{ side: "L", pose: "point", motion: "side" }], title: "Left hand: pointer", text: "Point with your left index finger. The ring appears. Move your hand to bring it onto each circle.", tip: "Lower the finger and the pointer goes away.", task: "targets" },
  { part: "hands", hands: [{ side: "L", pose: "point" }, { side: "R", pose: "point", then: "bent" }], title: "Right hand: click", text: "Keep the ring on the button with your left hand. Raise your right index finger, bend it and straighten it.", tip: "Like tapping a touchpad. Index and middle finger together is a right click.", task: "button" },
  { part: "hands", hands: [{ side: "R", pose: "palm", motion: "down" }], title: "Scroll", text: "Swipe your open right hand down, then up. The page goes the same way. Sideways and diagonal work too.", tip: "Close your hand a little to lift it off, like fingers from a touchpad.", count: (f) => f.actions.reduce((n, a) => n + (a.type === "scroll" ? (Math.abs(a.dy) + Math.abs(a.dx)) * 0.5 : 0), 0) },
  { part: "hands", hands: [{ side: "R", pose: "pinch", then: "spread" }], title: "Zoom", text: "Hold your right thumb and index finger together for a moment, then spread them. Bring them together again to zoom out.", tip: "Hold still for a moment before each one.", count: (f) => f.actions.reduce((n, a) => n + (a.type === "zoom" ? Math.abs(a.factor - 1) * 2.5 : 0), 0) },
  { part: "hands", hands: [{ side: "R", pose: "palm", motion: "side" }], title: "Go back or forward", text: "Swipe your open right hand to the right to go back, or to the left to go forward.", tip: "One clear swipe. Bringing your hand back does nothing.", count: (f) => (f.actions.some((a) => a.type === "swipe") ? 1 : 0) },
  { part: "hands", hands: [{ side: "L", pose: "thumb" }], title: "Hold a sign", text: "Hold a thumb up, still, until the step is done. It takes you to the top of the page.", tip: "Every sign works this way: hold it still for about a second.", count: (f) => (did(f, "top") ? 1 : 0) },
  { part: "hands", hands: [{ side: "L", pose: "palm" }], title: "Take a break", text: "Hold your open left palm still. That pauses everything, and the same sign starts it again.", tip: "Use it when you talk to someone or drink your coffee.", count: (f) => (did(f, "pause") ? 1 : 0) },
  { part: "eyes", face: "look", title: "Look at the middle", text: "Put your hands down. Look at the middle of the screen and keep your head still.", tip: "This is how the portal learns where straight ahead is for you.", count: (f) => (f.face && !f.engine.centring ? 1 : 0) },
  { part: "eyes", face: "turn", title: "Point with your head", text: "Turn your head slightly, as if your nose were the pointer. Bring the ring onto each circle.", tip: "A few degrees are enough. Keep your eyes on the screen.", task: "targets" },
  { part: "eyes", face: "shut", title: "Click with your eyes", text: "Close both eyes, count “one”, then open them. Do it twice.", tip: "Ordinary blinks are ignored. The portal learns how your eyes look when shut.", count: (f) => (f.actions.some((a) => a.type === "click") ? 0.5 : 0) },
];
const TARGETS: CSSProperties[] = [{ left: "18%", top: "50%" }, { left: "82%", top: "30%" }];

export function GestureGuide({ feedRef, hands, eyes, ready, onDone }: {
  /** The camera loop calls this for every picture while the guide is open. */
  feedRef: RefObject<((f: GuideFrame) => void) | null>;
  hands: boolean; eyes: boolean; ready: boolean; onDone: () => void;
}) {
  const steps = STEPS.filter((s) => (s.part === "hands" ? hands : eyes));
  const [{ at, share }, setNow] = useState({ at: -1, share: 0 }); // -1: welcome
  const [live, setLive] = useState<GuideFrame | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const begun = useRef(-1);
  const last = at >= steps.length;
  const step = steps[at] as Step | undefined;
  const done = share >= 1;

  const go = (n: number) => setNow({ at: n, share: 0 });
  /** A picture read for the step before does not count for the next one. */
  const add = (from: number, more: number) => setNow((s) => (s.at === from ? { at: from, share: Math.min(1, s.share + more) } : s));

  useEffect(() => {
    feedRef.current = (f) => {
      if (!step || done) { if (f.engine.paused) f.engine.setPaused(false); setLive(f); return; }
      if (begun.current !== at) {
        begun.current = at;
        if (step.face === "look") { f.engine.recentre(); return; }
      }
      setLive(f);
      if (step.count) { const more = step.count(f); if (more) add(at, more); }
      else if (step.task === "targets" && field.current) {
        const spot = field.current.querySelector("[data-next]")?.getBoundingClientRect();
        const p = f.engine.pointer;
        if (spot && Math.hypot(p.x * innerWidth - spot.x - spot.width / 2, p.y * innerHeight - spot.y - spot.height / 2) < 44) add(at, 0.17);
      }
      // Practising the pause sign must not leave everything paused.
      if (f.engine.paused) f.engine.setPaused(false);
    };
    return () => { feedRef.current = null; };
  }, [feedRef, step, at, done]);

  // A finished step shows its tick for a moment, then the next one comes by itself.
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => go(at + 1), 1100);
    return () => clearTimeout(timer);
  }, [done, at]);

  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => { if (before instanceof HTMLElement) before.focus({ preventScroll: true }); };
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onDone(); return; }
    if (e.key !== "Tab") return;
    const all = Array.from(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") || []);
    const edge = e.shiftKey ? all[0] : all[all.length - 1];
    if (document.activeElement === edge || document.activeElement === box.current) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0])?.focus(); }
  };

  const seen = live?.hands || [], face = live?.face;
  const inView = step?.hands ? seen.length >= step.hands.length : !!face;
  const reached = step?.task === "targets" ? Math.floor(share * TARGETS.length + 0.001) : 0;

  return (
    <div className="gc-guide-back">
      <div ref={box} className="gc-guide" role="dialog" aria-modal="true" aria-labelledby="gc-guide-title" tabIndex={-1} onKeyDown={onKeyDown}>
        <header>
          <p>{step ? `Step ${at + 1} of ${steps.length}` : last ? "All done" : "First time here"}</p>
          {!last && <button type="button" className="gc-quiet" onClick={onDone}>Skip guide</button>}
        </header>

        {!step ? (
          <>
            <h2 id="gc-guide-title">{last ? "You are ready" : "Learn the gestures in two minutes"}</h2>
            {last ? (
              <ul>
                {hands && <><li><b>Left hand</b>: point to move the pointer, hold an open palm to pause</li><li><b>Right hand</b>: tap your index finger to click, swipe to scroll, pinch to zoom</li></>}
                {eyes && <><li><b>Turn your head</b> to move, <b>close both eyes</b> for a moment to click</li><li>Pointer off centre? Press the cross-hair button in the bar below</li></>}
                <li>The full list is behind the settings button in the bar below</li>
              </ul>
            ) : (
              <ul>
                <li>You try each gesture here. Nothing on the page is clicked or changed while you practise</li>
                <li>A drawing of what the camera sees shows you if your {hands ? "hands are" : "face is"} in view</li>
                <li>The camera picture is read on this device only. It is never saved or sent</li>
              </ul>
            )}
            <footer>
              {last && <button type="button" className="gc-quiet" onClick={() => go(0)}>Practise again</button>}
              <button type="button" className="gc-main" disabled={!last && !ready} onClick={() => (last ? onDone() : go(0))}>{last ? "Start using it" : ready ? "Start" : "Starting the camera"}</button>
            </footer>
          </>
        ) : (
          <>
            <h2 id="gc-guide-title">{step.title}</h2>
            <p className="gc-guide-text">{step.text}</p>
            <div className="gc-guide-two">
              <figure>
                <svg viewBox={step.hands?.length === 2 ? "0 0 190 100" : "0 0 100 100"} aria-hidden="true">
                  {step.hands ? step.hands.map((d, i) => (
                    <g key={i} transform={`translate(${i * 90} 0)`}>
                      <g data-motion={d.motion}>
                        <g transform={d.side === "L" ? "translate(100 0) scale(-1 1)" : undefined}>
                          {d.then ? <><g className="gc-open"><Hand points={POSES[d.pose]} /></g><g className="gc-shut"><Hand points={POSES[d.then]} /></g></> : <Hand points={POSES[d.pose]} />}
                        </g>
                      </g>
                    </g>
                  )) : step.face === "shut" ? <><g className="gc-open"><Face /></g><g className="gc-shut"><Face shut /></g></>
                    : <Face turn={step.face === "turn" ? 9 : 0} />}
                </svg>
                <figcaption>{step.hands ? (step.hands.length === 2 ? "Both hands" : step.hands[0].side === "L" ? "Left hand" : "Right hand") : "Do this"}</figcaption>
              </figure>
              <figure data-seen={inView ? "1" : ""}>
                <svg viewBox={`0 0 ${Math.round(100 * (live?.aspect || 4 / 3))} 100`} aria-hidden="true">
                  {step.hands ? seen.map((h) => <Hand key={h.side} size={4} points={h.lm.map((p) => [(1 - p.x) * 100 * (live?.aspect || 1), p.y * 100])} />)
                    : face && live && <g transform={`translate(${50 * live.aspect - 50} 0)`}><Face turn={Math.max(-14, Math.min(14, face.yaw * 0.8))} nod={Math.max(-12, Math.min(12, face.pitch * 0.6))} shut={Math.min(face.blinkL, face.blinkR) > live.engine.shutLevel * 0.75} /></g>}
                </svg>
                <figcaption>{inView ? "What the camera sees" : !step.hands ? "No face in view yet" : seen.length ? `Only your ${seen[0].side === "L" ? "left" : "right"} hand in view` : "No hand in view yet"}</figcaption>
              </figure>
            </div>

            {step.task === "targets" && (
              <div ref={field} className="gc-field" aria-hidden="true">
                {TARGETS.map((pos, i) => <span key={i} style={pos} data-next={i === reached ? "" : undefined} data-done={i < reached ? "1" : ""}>{i < reached && <Check />}</span>)}
              </div>
            )}
            {step.task === "button" && <div className="gc-field"><button type="button" className="gc-main gc-try" data-done={done ? "1" : ""} onClick={() => add(at, 1)}>{done ? "Clicked" : "Click me"}</button></div>}

            <div className="gc-progress" role="progressbar" aria-label={step.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><i style={{ width: `${share * 100}%` }} /></div>
            <p className="gc-guide-tip" role="status">{done ? <><Check aria-hidden="true" /> Well done</> : step.tip}</p>
            <footer>
              {at > 0 && <button type="button" className="gc-quiet" onClick={() => go(at - 1)}>Back</button>}
              <button type="button" className="gc-quiet" onClick={() => go(at + 1)}>Skip this step</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
