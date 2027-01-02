// Hand and eye control: reads camera pictures away from the page, so the portal stays smooth. Pictures are dropped right after reading.
// Each copy follows one hand: looking for two in one picture takes almost three times as long, and a slow reading makes the pointer lag.
// In:  { start: { hand, eyes } }, then { t, picture, hand, face, cover } one at a time. Out: { ready } | { hand, face } | { error }.
const FILES = "/vision/1.5.0";
/** Size of the palm, as a share of the picture height. Smaller hands are resting (folded arms) or someone else's. */
const MIN_HAND = 0.08;
/** Below this the sign is not trusted: 0.3% of hands making no sign get past it. */
const SURE = 0.8;
let handTask, faceTask, handSign, resting = null;
const sheet = new OffscreenCanvas(1, 1), pen = sheet.getContext("2d", { willReadFrequently: true });

async function start({ hand, eyes }) {
  const vision = await import(`${FILES}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(FILES, true);
  // The library uses its loader up each time it creates something, and a module is only run once, so hand the loader back each time.
  const { default: loader } = await import(`${FILES}/vision_wasm_module_internal.js`);
  // On the processor: the graphics card is a little faster per picture, but freezes the whole page for 6 to 9 seconds at the first one.
  const make = (maker, file, options) => {
    self.ModuleFactory = loader;
    return maker.createFromOptions(files, { baseOptions: { modelAssetPath: `${FILES}/${file}`, delegate: "CPU" }, runningMode: "VIDEO", ...options });
  };
  if (hand) {
    ({ handSign } = await import("/vision/hand-signs-1.mjs"));
    handTask = await make(vision.GestureRecognizer, "gesture_recognizer.task", { numHands: 1, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.5 });
  }
  if (eyes) faceTask = await make(vision.FaceLandmarker, "face_landmarker.task", { outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
}

function readHand(picture, t, cover) {
  const { width, height } = picture, aspect = width / height;
  let view = picture;
  if (resting && t > resting.until) resting = null;
  if (cover || resting) {
    // The other hand is painted over, so this copy cannot follow it by mistake.
    sheet.width = width; sheet.height = height;
    pen.drawImage(picture, 0, 0);
    pen.fillStyle = "#808080";
    if (cover) pen.fillRect(cover[0] * width, 0, (cover[1] - cover[0]) * width, height);
    if (resting) pen.fillRect(resting.x * width, resting.y * height, resting.w * width, resting.h * height);
    view = sheet;
  }
  const r = handTask.recognizeForVideo(view, t), lm = r.landmarks[0], who = r.handedness[0]?.[0];
  if (!lm || !who) return null;
  // The longest side of the palm: a thumb up or a tilted hand looks short from wrist to fingers.
  const size = Math.max(...[[0, 9], [0, 5], [0, 17], [5, 17]].map(([a, b]) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y)));
  if (size < MIN_HAND) {
    // Painted over for a second, or this copy would go on following it and miss the hand that is raised next.
    const xs = lm.map((p) => p.x), ys = lm.map((p) => p.y), x = Math.min(...xs) - 0.02, y = Math.min(...ys) - 0.02;
    resting = { x, y, w: Math.max(...xs) + 0.02 - x, h: Math.max(...ys) + 0.02 - y, until: t + 1000 };
    return null;
  }
  const s = handSign(lm, aspect);
  return { lm, gesture: s.score > SURE ? s.gesture : "None", score: s.score, label: who.categoryName === "Left" ? "L" : "R", sure: who.score };
}

function read({ picture, t, hand: wantHand, face: wantFace, cover }) {
  const hand = handTask && wantHand ? readHand(picture, t, cover) : null;
  let face = null;
  if (faceTask && wantFace && !hand) {
    const r = faceTask.detectForVideo(picture, t);
    const m = r.facialTransformationMatrixes[0]?.data;
    const shapes = r.faceBlendshapes[0]?.categories;
    if (m && shapes) {
      const s = (name) => shapes.find((c) => c.categoryName === name)?.score || 0;
      const deg = 180 / Math.PI;
      face = { yaw: -Math.atan2(m[8], m[10]) * deg, pitch: Math.atan2(m[9], Math.hypot(m[8], m[10])) * deg, blinkL: s("eyeBlinkLeft"), blinkR: s("eyeBlinkRight"), brow: s("browInnerUp") };
    }
  }
  return { hand, face };
}

onmessage = async ({ data }) => {
  try {
    if (data.start) { await start(data.start); postMessage({ ready: true }); return; }
    postMessage(read(data));
  } catch (e) {
    postMessage({ error: String((e && e.message) || e) });
  } finally {
    data.picture?.close();
  }
};
