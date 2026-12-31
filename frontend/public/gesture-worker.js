// Hand and eye control: reads camera pictures away from the page, so the portal stays smooth. Pictures are dropped right after reading.
// In:  { start: { hands, eyes } }, then { t, picture } one at a time. Out: { ready } | { hands, face } | { error }.
const FILES = "/vision/1.5.0";
const HAND_FIRST_MS = 500;
/** Wrist to middle knuckle, as a share of the picture height. Smaller hands are resting (folded arms) or someone else's. */
const MIN_HAND = 0.08;
let handTask, faceTask, lastHand = -1e9;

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
  if (hands) handTask = await make(vision.GestureRecognizer, "gesture_recognizer.task", { numHands: 2 });
  if (eyes) faceTask = await make(vision.FaceLandmarker, "face_landmarker.task", { outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
}

function read(picture, t) {
  let hands = [], face = null;
  if (handTask) {
    const r = handTask.recognizeForVideo(picture, t);
    hands = r.landmarks.map((lm, i) => ({ lm, gesture: r.gestures[i]?.[0]?.categoryName || "None", score: r.gestures[i]?.[0]?.score || 0 }))
      .filter(({ lm }) => Math.hypot((lm[0].x - lm[9].x) * (picture.width / picture.height), lm[0].y - lm[9].y) > MIN_HAND);
    if (hands.length) lastHand = t;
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
