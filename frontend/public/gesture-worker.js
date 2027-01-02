// Hand and eye control: reads camera pictures away from the page, so the portal stays smooth. Pictures are dropped right after reading.
// In:  { start: { hands, eyes } }, then { t, picture } one at a time. Out: { ready } | { hands, face } | { error }.
const FILES = "/vision/1.5.0";
const HAND_FIRST_MS = 500;
/** Size of the palm, as a share of the picture height. Smaller hands are resting (folded arms) or someone else's. */
const MIN_HAND = 0.08;
/** Below this the sign is not trusted: 0.3% of hands making no sign get past it. */
const SURE = 0.8;
let handTask, twoHandTask, faceTask, handSign, lastHand = -1e9, turn = 0, two = false, near = false;

async function start({ hands, eyes }) {
  const vision = await import(`${FILES}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(FILES, true);
  // The library uses its loader up each time it creates something, and a module is only run once, so hand the loader back each time.
  const { default: loader } = await import(`${FILES}/vision_wasm_module_internal.js`);
  // On the processor: the graphics card is a little faster per picture, but freezes the whole page for 6 to 9 seconds at the first one.
  const make = (maker, file, options) => {
    self.ModuleFactory = loader;
    return maker.createFromOptions(files, { baseOptions: { modelAssetPath: `${FILES}/${file}`, delegate: "CPU" }, runningMode: "VIDEO", ...options });
  };
  if (hands) {
    ({ handSign } = await import("/vision/hand-signs-1.mjs"));
    // Looking for a second hand takes almost three times as long per picture, and a slow reading makes the pointer lag. So one hand is
    // followed, and the other is looked for only when two can mean something.
    const sure = { minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6 };
    handTask = await make(vision.GestureRecognizer, "gesture_recognizer.task", { numHands: 1, ...sure });
    twoHandTask = await make(vision.GestureRecognizer, "gesture_recognizer.task", { numHands: 2, ...sure });
  }
  if (eyes) faceTask = await make(vision.FaceLandmarker, "face_landmarker.task", { outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
}

function readHands(task, picture, t) {
  const aspect = picture.width / picture.height;
  const all = task.recognizeForVideo(picture, t).landmarks;
  // The longest side of the palm: a thumb up or a tilted hand looks short from wrist to fingers.
  const size = (lm) => Math.max(...[[0, 9], [0, 5], [0, 17], [5, 17]].map(([a, b]) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y)));
  const found = all.filter((lm) => size(lm) > MIN_HAND)
    .map((lm) => { const s = handSign(lm, aspect); return { lm, gesture: s.score > SURE ? s.gesture : "None", score: s.score }; });
  return { found, resting: all.length > found.length };
}

/** A pinch or an open palm: the signs that mean something else with two hands. */
const mayBeTwo = ({ lm, gesture }) => gesture === "Open_Palm" || gesture === "Pinch" || Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) < 0.4 * Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y);

function read(picture, t) {
  let hands = [], face = null;
  turn++;
  // With no hand about, looking for one in every third picture leaves the time to the head and eyes.
  if (handTask && (near || two || !faceTask || turn % 3 === 0)) {
    if (!two) {
      const one = readHands(handTask, picture, t);
      hands = one.found;
      two = turn % 6 === 0 && (hands.length ? mayBeTwo(hands[0]) : one.resting);
    }
    if (two) {
      const both = readHands(twoHandTask, picture, t).found;
      if (both.length) hands = both;
      two = both.length > 1;
    }
    near = hands.length > 0;
    if (near) lastHand = t;
  }
  if (faceTask && t - lastHand > HAND_FIRST_MS) {
    const r = faceTask.detectForVideo(picture, t);
    const m = r.facialTransformationMatrixes[0]?.data;
    const shapes = r.faceBlendshapes[0]?.categories;
    if (m && shapes) {
      const s = (name) => shapes.find((c) => c.categoryName === name)?.score || 0;
      const deg = 180 / Math.PI;
      face = { yaw: -Math.atan2(m[8], m[10]) * deg, pitch: Math.atan2(m[9], Math.hypot(m[8], m[10])) * deg, blinkL: s("eyeBlinkLeft"), blinkR: s("eyeBlinkRight"), brow: s("browInnerUp") };
    }
  }
  return { hands, face };
}

onmessage = async ({ data }) => {
  try {
    if (data.start) { await start(data.start); postMessage({ ready: true }); return; }
    postMessage(read(data.picture, data.t));
  } catch (e) {
    postMessage({ error: String((e && e.message) || e) });
  } finally {
    data.picture?.close();
  }
};
