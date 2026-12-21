// SmartSnagFix public web app: the Android app's public mode (MainActivity, Public.java) in a phone browser.
// ZIP, then point and speak (or a photo and a tap), then the photo read with up to 2 follow-up questions, the safety
// line, the warranty question, the builder, and the fixers near the ZIP to call or email. No sign-in and no install.
// The JSON comes from this Worker's /public/* routes on the same origin. Nothing is stored here but the ZIP.
import { choose, MAX_MS, sharpness, TIP, type Sample } from './point';
import { placeDots, RING_MILES } from '../../src/core/proofmap';
import { encodeUnder, fitSize, lookPayload, mailBody, markLine, markRadius, MAX_ROUNDS, LABEL, month, subject, an, validZip, type QA } from './look';

type Read = { seen: string; trade: string; tradeLabel: string; hazard: string; safety: string; question?: string; choices?: string[] };
type FixerRow = { name: string; trades: string[]; miles?: number; bearing?: number; licence: string; licenceState: string; licenseUrl?: string; phone?: string; email?: string; since?: string; fictional?: true };
type Mark = { at: number; short: string; words: string; cite: string; url?: string; from: 'claim' | 'offer' | 'acceptance' | 'handover' };
type Rights = { state: string; due: { at: number; words: string }; days: Mark[]; years: Mark[]; footer: string };
type AskStep = { stepNo: number; words: string; proof: string; icon: 'camera' | 'ruler' | 'wrench'; critical: boolean };
type Fixers = { zip: string; trade: string; tradeLabel: string; fixers: FixerRow[]; note: string; mapsUrl?: string; licenceUrl?: string; rights?: Rights; rightsNote?: string; ask?: { title: string; steps: AskStep[] }; /** Builders near the ZIP, with their own help center's report and join forms. */ builders?: { name: string; reportUrl: string; joinUrl?: string }[] };
type Screen = 'start' | 'camera' | 'words' | 'trade' | 'read' | 'warranty' | 'builder' | 'fixers';

const NO_FINGER = 'The app did not see a pointing finger, so tap where the problem is.';
const TAP = 'Tap the photo where the problem is.';
const NO_SPEECH = 'Could not listen, so type it.';
/** The trades the Worker knows (src/core/fixer.ts), for a fixer search when the read is not there. */
const TRADES: [string, string][] = [['plumber', 'Plumber'], ['electrician', 'Electrician'], ['roofer', 'Roofer'], ['hvac', 'HVAC'], ['general-contractor', 'General contractor'],
  ['drywall-painter', 'Drywall and painting'], ['mold-water', 'Mold and water damage'], ['structural-engineer', 'Structural engineer']];
const MP = '/mediapipe/';
const PIN_RED = '#B3261E';

// ---------- state ----------
let zip = '';
try { zip = localStorage.getItem('ssf.zip') ?? ''; } catch { /* private mode: the ZIP is asked each visit */ }
let screen: Screen = 'start';
let photo: { blob: Blob; url: string; bmp: ImageBitmap } | null = null;
let px = -1, py = -1;
let words = '';
let read: Read | null = null, firstSeen: string | null = null;
const answers: QA[] = [];
let lookBlob: Blob | null = null;
let looking = false, lookError: string | null = null;
let fixers: Fixers | null = null, fixersError: string | null = null;
let status = '';
let chosenTrade: string | null = null; // picked by the person when the read failed or is used up
let answerDraft = '';

const app = document.getElementById('app')!;

// ---------- tiny DOM helpers ----------
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (k in e && typeof v !== 'string') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const btn = (label: string, kind: 'fill' | 'line' | 'text', onclick: () => void, extra: Record<string, unknown> = {}) => h('button', { type: 'button', class: `b ${kind}`, onclick, ...extra }, label);
const statusLine = (s: string) => h('p', { class: 'status', role: 'status', 'aria-live': 'polite' }, s);
function page(back: boolean, ...kids: (Node | string | null | undefined | false)[]) {
  app.className = 'page';
  app.replaceChildren(h('div', { class: 'col' }, back ? btn('Back', 'text', () => history.back(), { class: 'b text back' }) : null, ...kids));
  window.scrollTo(0, 0);
}

function show(s: Screen, push = true) {
  if (screen === 'camera' && s !== 'camera') stopCamera();
  if (push && s !== screen) history.pushState({ s }, '');
  screen = s;
  ({ start: showStart, camera: showCamera, words: showWords, trade: showTrade, read: showRead, warranty: showWarranty, builder: showBuilder, fixers: showFixers } as const)[s]();
}
window.addEventListener('popstate', (e) => {
  const s = (e.state?.s ?? 'start') as Screen;
  if (looking) { history.pushState({ s: screen }, ''); return; }
  // Back from the words screen is Retake: the camera again, the photo dropped.
  show((s === 'words' || s === 'read') && !photo ? 'start' : s, false);
});

// ---------- 1. start and ZIP ----------
function showStart() {
  const field = h('input', { id: 'zip', inputmode: 'numeric', autocomplete: 'postal-code', maxlength: '5', pattern: '[0-9]*', placeholder: '78701', value: zip, class: 'field' });
  const msg = statusLine('');
  const save = () => {
    const t = field.value.trim();
    if (!validZip(t)) { msg.textContent = 'Type the 5 digits of your ZIP code, like 78701.'; field.focus(); return; }
    zip = t;
    try { localStorage.setItem('ssf.zip', t); } catch { /* kept for this visit only */ }
    fixers = null;
    show(read || chosenTrade ? 'fixers' : 'camera');
  };
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  page(false,
    h('h1', { class: 'display' }, 'Point at a problem at home, say what is wrong, and see who nearby can fix it.'),
    h('p', { class: 'lead' }, 'No account and no sign-in.'),
    h('label', { for: 'zip', class: 'label' }, 'Your ZIP code'),
    field,
    h('p', { class: 'small' }, 'Your ZIP is saved on this phone. It goes with each photo read and fixer search, and we do not keep it.'),
    msg,
    btn(validZip(zip) && !read && !chosenTrade ? 'Get help with a problem at home' : 'Save my ZIP', 'fill', save, { 'data-testid': 'zip-save' }));
}

// ---------- 2. camera: point and speak ----------
let stream: MediaStream | null = null;
let timer = 0, recording = false, recStart = 0, downAt = 0, finishing = false;
let samples: Sample[] = [], frames: Promise<Blob | null>[] = [];
let heard = '';
let speechFailed = false;
let rec: SpeechRec | null = null;

type HandsTask = { detectForVideo(src: CanvasImageSource, t: number): { landmarks: { x: number; y: number }[][] } };
let handsP: Promise<HandsTask | null> | null = null;

/** Any iPhone or iPad, whatever the browser (they all run WebKit), and an iPad that says it is a Mac. */
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function gpuOk(): boolean {
  // shortcut: GPU only where WebGL2 starts and the device is not an iPhone or iPad (WebKit's WebGL path has been the unreliable one); else CPU.
  if (isIOS()) return false;
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

/** MediaPipe's hand landmarker, loaded the first time the camera opens (never on the ZIP screen); null when it cannot run. */
function loadHands(): Promise<HandsTask | null> {
  handsP ??= (async () => {
    try {
      const url = MP + 'vision_bundle.mjs';
      const mp = await import(/* the vendored loader, not bundled */ url);
      // shortcut: only the SIMD build is vendored (every iPhone on iOS 16.4+ and Chrome 91+ has SIMD); others tap.
      if (!(await mp.FilesetResolver.isSimdSupported())) return null;
      const fileset = { wasmLoaderPath: MP + 'vision_wasm_internal.js', wasmBinaryPath: MP + 'vision_wasm_internal.wasm' };
      const make = (delegate: 'CPU' | 'GPU') => mp.HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MP + 'hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 1 });
      if (gpuOk()) { try { return await make('GPU'); } catch { /* CPU below */ } }
      return await make('CPU');
    } catch (e) {
      console.warn('SmartSnagFix: the hand finder could not start, so the person taps', e);
      return null;
    }
  })();
  return handsP;
}
let hands: HandsTask | null = null;

function showCamera() {
  app.className = 'cam';
  status = '';
  const video = h('video', { autoplay: true, muted: true, playsinline: true, 'aria-hidden': 'true' }) as HTMLVideoElement;
  video.muted = true;
  const tip = h('div', { class: 'tip', hidden: true });
  const say = h('p', { class: 'stamp', role: 'status', 'aria-live': 'polite' }, SR ? 'Hold the button, point at the problem and say what is wrong.' : 'Hold the button and point at the problem. You type what is wrong after.');
  const shutter = h('button', { type: 'button', class: 'shutter', 'aria-label': 'Record. Point at the problem and say what is wrong. Tap again to stop.', 'data-testid': 'shutter' });
  const pick = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'sr', id: 'pick', 'data-testid': 'pick' }) as HTMLInputElement;
  pick.addEventListener('change', () => { const f = pick.files?.[0]; if (f) void usePicked(f, setSay); });
  const pickLabel = h('label', { for: 'pick', class: 'stamp side' }, 'Take a photo');
  const back = btn('Back', 'text', () => history.back(), { class: 'stamp top' });
  app.replaceChildren(video, tip, back, say, h('div', { class: 'row-cam' }, pickLabel, shutter, h('span', { class: 'side' })), pick);

  const setSay = (s: string) => { say.textContent = s; };
  // Hold to record and let go to stop, or tap to start and tap to stop (easier in gloves), as on Android.
  shutter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { shutter.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    if (recording) void stop(); else { downAt = performance.now(); start(); }
  });
  shutter.addEventListener('pointerup', () => { if (recording && performance.now() - downAt > 600) void stop(); });
  // A call, a system gesture or a scroll took the finger: end the clip as if let go.
  shutter.addEventListener('pointercancel', () => { if (recording) void stop(); });
  shutter.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (recording) stop(); else start(); } });

  if (!navigator.mediaDevices?.getUserMedia) { noCamera(); return; }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    .then((s) => {
      if (screen !== 'camera') { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      video.srcObject = s;
      void video.play().catch(() => undefined);
      void loadHands().then((t) => { hands = t; document.documentElement.dataset.hands = t ? 'ready' : 'off'; });
    })
    .catch(() => noCamera());

  function noCamera() {
    setSay('The camera did not start. Allow the camera for this site, or take a photo.');
    shutter.hidden = true;
    pickLabel.classList.add('wide');
  }

  const big = document.createElement('canvas'), small = document.createElement('canvas');
  const bctx = big.getContext('2d', { willReadFrequently: false })!, sctx = small.getContext('2d', { willReadFrequently: true })!;

  function start() {
    if (recording || finishing || !stream || !video.videoWidth) { if (!stream) setSay('The camera is starting.'); return; }
    recording = true;
    recStart = performance.now();
    samples = [];
    frames = [];
    heard = '';
    speechFailed = false;
    shutter.classList.add('on');
    shutter.setAttribute('aria-label', 'Recording. Tap to stop.');
    setSay(hands ? (SR ? 'Recording. Point at the problem and say what is wrong.' : 'Recording. Point at the problem.')
      : SR ? 'Recording. Say what is wrong. You can tap the spot after.' : 'Recording. You can tap the spot after.');
    rec = listen((final) => { heard = (heard + ' ' + final).trim(); setSay(heard); }, (interim) => setSay((heard + ' ' + interim).trim()), true,
      (code) => { if (code !== 'no-speech' && code !== 'aborted') speechFailed = true; });
    if (SR && !rec) speechFailed = true;
    timer = window.setInterval(sample, 200);
  }

  /** About 5 frames a second at 800 px: the hand, the sharpness, and the frame kept as a fresh JPEG. */
  function sample() {
    const t = performance.now() - recStart;
    if (t > MAX_MS) { stop(); return; }
    const s = 800 / Math.max(video.videoWidth, video.videoHeight);
    big.width = Math.round(video.videoWidth * s);
    big.height = Math.round(video.videoHeight * s);
    bctx.drawImage(video, 0, 0, big.width, big.height);
    let hand: number[] | null = null;
    try {
      const lm = hands?.detectForVideo(big, performance.now()).landmarks?.[0];
      if (lm && lm.length >= 21) hand = lm.flatMap((p) => [p.x, p.y]);
    } catch (e) { console.warn('SmartSnagFix: hand finder failed on a frame', e); hands = null; document.documentElement.dataset.hands = 'failed'; }
    showTip(hand);
    small.width = 160;
    small.height = Math.max(1, Math.round((160 * big.height) / big.width));
    sctx.drawImage(big, 0, 0, small.width, small.height);
    const px4 = sctx.getImageData(0, 0, small.width, small.height).data;
    const gray = new Uint8Array(small.width * small.height);
    for (let i = 0; i < gray.length; i++) gray[i] = (px4[4 * i] * 299 + px4[4 * i + 1] * 587 + px4[4 * i + 2] * 114) / 1000;
    samples.push({ t, hand, sharp: sharpness(gray, small.width, small.height) });
    frames.push(new Promise((ok) => big.toBlob(ok, 'image/jpeg', 0.85)));
  }

  /** The fingertip as a ring on the live view, mapped through the video's cover fit. */
  function showTip(hand: number[] | null) {
    if (!hand) { tip.hidden = true; return; }
    const W = video.clientWidth, H = video.clientHeight, sc = Math.max(W / video.videoWidth, H / video.videoHeight);
    const dw = video.videoWidth * sc, dh = video.videoHeight * sc;
    tip.style.transform = `translate(${(W - dw) / 2 + hand[2 * TIP] * dw}px, ${(H - dh) / 2 + hand[2 * TIP + 1] * dh}px)`;
    tip.hidden = false;
  }

  async function stop() {
    if (!recording) return;
    recording = false;
    finishing = true;
    clearInterval(timer);
    shutter.classList.remove('on');
    tip.hidden = true;
    setSay('Finding where you pointed.');
    const done = rec ? rec.stopSoon(2500) : Promise.resolve(); // the last words, if the recognizer is slow
    rec = null;
    const c = choose(samples), sawHands = !!hands;
    const blob = c ? await frames[c.index] : null;
    await done;
    finishing = false;
    if (screen !== 'camera') return; // the person left while the clip was being read
    if (!c || !blob) { setSay('Nothing was recorded. Hold the button a little longer.'); return; }
    await setPhoto(blob);
    if (screen !== 'camera') return;
    px = c.px; py = c.py;
    words = heard;
    // No finger seen by a working hand finder, or no hand finder at all (still loading, or it failed): a tap.
    status = [c.found ? '' : sawHands ? NO_FINGER : TAP, speechFailed ? NO_SPEECH : ''].filter(Boolean).join(' ');
    resetRead();
    show('words');
  }
}

function stopCamera() {
  clearInterval(timer);
  recording = false;
  rec?.cancel();
  rec = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

async function setPhoto(blob: Blob) {
  if (photo) { URL.revokeObjectURL(photo.url); photo.bmp.close(); }
  photo = { blob, url: URL.createObjectURL(blob), bmp: await createImageBitmap(blob) };
}

function resetRead() { read = null; firstSeen = null; answers.length = 0; fixers = null; fixersError = null; lookError = null; lookBlob = null; chosenTrade = null; answerDraft = ''; }

/** A photo from the phone's camera app or library: pinned by a tap, like a clip with no point. */
async function usePicked(f: File, say: (s: string) => void) {
  try { await setPhoto(f); } catch { say('That photo could not be opened, so try another one.'); return; }
  if (screen !== 'camera') return;
  px = py = -1;
  words = '';
  status = '';
  resetRead();
  show('words');
}

// ---------- speech: the browser's own recognizer, on its own (no microphone track next to the camera) ----------
type SpeechRec = { stopSoon(ms: number): Promise<void>; cancel(): void };
type SRCtor = new () => { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const SR = ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as SRCtor | undefined;

function listen(onFinal: (s: string) => void, onInterim: (s: string) => void, continuous: boolean, onError?: (code: string) => void): SpeechRec | null {
  if (!SR) return null;
  let r: InstanceType<SRCtor>;
  try { r = new SR(); } catch { return null; }
  let ended = false, endWait: (() => void) | null = null, keep = continuous;
  r.lang = 'en-US';
  r.continuous = continuous;
  r.interimResults = true;
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) onFinal(res[0].transcript.trim()); else interim += res[0].transcript;
    }
    if (interim) onInterim(interim.trim());
  };
  r.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') keep = false; onError?.(e.error); };
  // A pause mid-clip ends some recognizers: start again while the clip runs.
  r.onend = () => { if (keep && !endWait) { try { r.start(); return; } catch { /* ended */ } } ended = true; endWait?.(); };
  try { r.start(); } catch { return null; }
  return {
    stopSoon: (ms) => new Promise<void>((ok) => {
      keep = false;
      if (ended) { ok(); return; }
      endWait = ok;
      try { r.stop(); } catch { ok(); }
      setTimeout(ok, ms);
    }),
    cancel: () => { keep = false; endWait = () => undefined; try { r.abort(); } catch { /* gone */ } },
  };
}

/** The talk button under a text box: hold to talk, or tap to start and it stops at a pause. Hidden where speech is missing. */
function talkButton(box: HTMLTextAreaElement, msg: HTMLElement): HTMLElement | null {
  if (!SR) return null;
  let r: SpeechRec | null = null, at = 0;
  const b = btn('Hold to talk', 'line', () => undefined, { class: 'b line talk' });
  const idle = () => { r = null; b.textContent = 'Hold to talk'; };
  const add = (s: string) => { box.value = (box.value.trim() + ' ' + s).trim(); };
  const begin = () => {
    msg.textContent = '';
    r = listen(add, () => undefined, false, (code) => {
      msg.textContent = code === 'no-speech' ? 'Did not catch that. Hold to talk and try again, or type it.' : code === 'network' ? 'Talking needs a signal here, so type it.' : NO_SPEECH;
      idle();
    });
    if (!r) { msg.textContent = NO_SPEECH; return; }
    b.textContent = 'Listening. Let go when done.';
    void r.stopSoon(60_000).then(idle);
  };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (r) void r.stopSoon(1500); else { at = performance.now(); begin(); } });
  b.addEventListener('pointerup', () => { if (r && performance.now() - at > 600) void r.stopSoon(1500); });
  b.addEventListener('click', (e) => { if (e.detail === 0) { if (r) void r.stopSoon(1500); else begin(); } }); // keyboard and screen readers
  return b;
}

// ---------- the photo with its mark ----------
function pinPhoto(pinnable: boolean, onPin?: () => void): HTMLElement {
  const img = h('img', { src: photo!.url, alt: pinnable ? (px < 0 ? 'Photo: tap where the problem is.' : 'Photo with the problem marked. Tap again to move the mark.') : 'Your photo, with the problem marked', draggable: 'false' });
  const mark = h('span', { class: 'mark', 'aria-hidden': 'true' }, h('b', {}, '1'));
  const box = h('div', { class: `photo${pinnable ? ' pinnable' : ''}`, 'data-testid': 'photo' }, img, mark);
  const place = () => { mark.hidden = px < 0; mark.style.left = `${px * 100}%`; mark.style.top = `${py * 100}%`; };
  place();
  if (pinnable) {
    let down = false;
    const at = (e: PointerEvent) => {
      const r = img.getBoundingClientRect();
      px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      place();
    };
    box.addEventListener('pointerdown', (e) => { down = true; box.setPointerCapture(e.pointerId); at(e); e.preventDefault(); });
    box.addEventListener('pointermove', (e) => { if (down) at(e); });
    box.addEventListener('pointerup', (e) => { if (!down) return; down = false; at(e); img.alt = 'Photo with the problem marked. Tap again to move the mark.'; onPin?.(); });
  }
  return box;
}

// ---------- 3. the photo, the mark and the words ----------
function showWords() {
  if (!photo) { show('camera', false); return; }
  const box = h('textarea', { id: 'words', class: 'field', rows: '3', placeholder: 'For example: water stain on the ceiling under the bathroom', autocapitalize: 'sentences' }) as HTMLTextAreaElement;
  box.value = words;
  box.addEventListener('input', () => { words = box.value; });
  const msg = statusLine(lookError ?? status);
  const hint = h('p', { class: 'small' }, px < 0 ? TAP : 'The mark is where you pointed. Drag it if it is off.');
  const go = btn(looking ? 'Looking' : 'Look at it', 'fill', () => void firstLook(), { disabled: looking, 'data-testid': 'look' });
  page(true,
    pinPhoto(true, () => { status = ''; lookError = null; msg.textContent = ''; hint.textContent = 'The mark is where you pointed. Drag it if it is off.'; }),
    hint,
    h('label', { for: 'words', class: 'label' }, 'What is wrong'),
    box,
    msg,
    lookError && !looking ? btn('Find a fixer without the read', 'line', () => show('trade'), { 'data-testid': 'no-read' }) : null,
    talkButton(box, msg),
    h('p', { class: 'small' }, 'Look at it sends the photo, your words and your ZIP for the read. Nothing is kept.'),
    h('div', { class: 'pair pinned' }, btn('Retake', 'line', () => { if (!looking) history.back(); }), go));

  async function firstLook() {
    if (looking) return;
    words = box.value.trim();
    if (px < 0) { msg.textContent = TAP; return; }
    if (words.length < 3) { msg.textContent = 'Say or type what is wrong, in a few words.'; box.focus(); return; }
    answers.length = 0;
    await lookRound(async () => {
      lookBlob = await forLook(photo!.bmp, px, py);
      return lookPayload(await dataUrl(lookBlob), px, py, null, words, zip, 1, answers);
    });
  }
}

/** The photo for the look: 768 px at most, the mark drawn where the finger pointed, a fresh JPEG under the cap. */
async function forLook(b: ImageBitmap, x: number, y: number): Promise<Blob> {
  const { w, h: hh } = fitSize(b.width, b.height);
  const c = document.createElement('canvas');
  c.width = w; c.height = hh;
  const g = c.getContext('2d')!;
  g.drawImage(b, 0, 0, w, hh);
  if (x >= 0 && y >= 0) {
    g.strokeStyle = PIN_RED;
    g.lineWidth = markLine(w);
    g.beginPath();
    g.arc(x * w, y * hh, markRadius(w), 0, Math.PI * 2);
    g.stroke();
  }
  return encodeUnder((q) => new Promise((ok, no) => c.toBlob((bl) => (bl ? ok(bl) : no(new Error('encode'))), 'image/jpeg', q)));
}
const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(b); });

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('No connection, so try again.'); }
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error || 'SmartSnagFix could not answer just now, so try again.');
  return j as T;
}

/** One round of the read; the screen stays as it was if it fails, with the reason. */
async function lookRound(make: () => Promise<Record<string, unknown>>) {
  looking = true;
  lookError = null;
  show(screen, false);
  try {
    const got = await call<Read>('POST', '/public/look', await make());
    looking = false;
    if (answers.length === 0) firstSeen = got.seen;
    read = got;
    chosenTrade = null;
    answerDraft = '';
    fixers = null;
    show('read', screen !== 'read');
  } catch (e) {
    looking = false;
    if (screen === 'read' && answers.length) answers.pop();
    lookError = (e as Error).message;
    show(screen, false);
  }
}

// ---------- 4. the read ----------
function showRead() {
  if (!read) { show('words', false); return; }
  const r = read;
  const ask = !!r.question && answers.length < MAX_ROUNDS - 1;
  const msg = statusLine(lookError ?? '');
  let answerBits: (HTMLElement | null)[] = [];
  if (ask) {
    const box = h('textarea', { id: 'answer', class: 'field', rows: '2', placeholder: 'Type your answer' }) as HTMLTextAreaElement;
    box.value = answerDraft; // kept when a round fails
    box.addEventListener('input', () => { answerDraft = box.value; });
    answerBits = [
      h('p', { class: 'question' }, r.question!),
      ...(r.choices ?? []).slice(0, 3).map((c) => btn(c, 'line', () => answer(c), { disabled: looking, 'aria-label': `Answer: ${c}` })),
      h('label', { for: 'answer', class: 'label' }, 'Or say or type your answer'),
      box,
      talkButton(box, msg),
      btn(looking ? 'Looking' : 'Send my answer', 'line', () => { const a = box.value.trim(); answerDraft = box.value; if (a.length < 2) msg.textContent = 'Say or type your answer.'; else answer(a); }, { disabled: looking }),
    ];
  }
  page(true,
    r.safety ? h('p', { class: 'safety', role: 'alert' }, h('span', { class: 'sq', 'aria-hidden': 'true' }), r.safety) : null,
    photo ? h('div', { class: 'photo-small' }, pinPhoto(false)) : null,
    h('h1', { class: 'seen', 'data-testid': 'seen' }, `${LABEL}: ${r.seen}`),
    h('p', { class: 'body subtle' }, `Who fixes it: ${r.tradeLabel}.`),
    ...answerBits,
    msg,
    btn('Find a fixer', 'fill', () => show('warranty'), { class: 'b fill pinned', disabled: looking, 'aria-label': `Find a fixer near ${zip}`, 'data-testid': 'find' }));
}

function answer(a: string) {
  if (looking || !read) return;
  answers.push({ q: read.question ?? '', a });
  const round = answers.length + 1, sofar = [...answers], seen = firstSeen ?? read.seen;
  void lookRound(async () => lookPayload(null, -1, -1, seen, words, zip, round, sofar));
}

// ---------- 3b. no read (it failed, or is used up for today): the person picks the trade ----------
function showTrade() {
  page(true,
    h('h1', { class: 'display' }, 'Who do you need for this?'),
    h('p', { class: 'lead' }, 'Pick the trade, and we list the fixers near you.'),
    ...TRADES.map(([key, label]) => btn(label, 'line', () => { chosenTrade = key; fixers = null; show('warranty'); })));
}

// ---------- 5. warranty, and the builder ----------
function showWarranty() {
  page(true,
    h('h1', { class: 'display' }, 'Is the home under a builder warranty?'),
    h('p', { class: 'lead' }, 'A new home often is, for the first year or longer.'),
    btn('Yes', 'line', () => show('builder')),
    btn('No', 'line', () => show('fixers')),
    btn('Not sure', 'line', () => show('fixers')));
}

function showBuilder() {
  const msg = statusLine('');
  const share = async () => {
    const subj = 'A problem in my home under warranty', body = mailBody('builder', words, read?.seen ?? null, answers, zip);
    const file = lookBlob ? new File([lookBlob], 'problem.jpg', { type: 'image/jpeg' }) : null;
    try {
      if (file && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: subj, text: body }); return; }
      if (navigator.share) { await navigator.share({ title: subj, text: body }); return; }
    } catch (e) { if ((e as Error).name === 'AbortError') return; }
    // No share sheet: a mail the person addresses to their builder themselves.
    location.href = `mailto:?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
  };
  // The builder's own report form when a builder near this ZIP published one; else the phone's share sheet.
  if (!fixers && !fixersError) void loadFixers();
  const builder = fixers?.builders?.[0];
  // The builder's form opens with the words filled in (summary and description); the photo cannot travel in a link,
  // so it stays here as a thumbnail the person saves and attaches on the form.
  const said = (read?.seen ?? words).trim() || 'A problem at home';
  const prefill = builder ? `${builder.reportUrl}?${new URLSearchParams({ summary: said.slice(0, 120), description: mailBody(builder.name, words, read?.seen ?? null, answers, zip) })}` : '';
  const pic = lookBlob ?? photo?.blob ?? null;
  const picUrl = builder && pic ? URL.createObjectURL(pic) : '';
  page(true,
    h('h1', { class: 'display' }, 'Report it to your builder first'),
    h('p', { class: 'lead ink' }, 'The builder fixes defects under the warranty at no cost to you. Send them the photo and what you saw.'),
    picUrl
      ? h('figure', { class: 'attach', 'data-testid': 'builder-photo' },
        h('img', { src: picUrl, alt: 'Your photo of the problem' }),
        h('figcaption', {}, h('a', { href: picUrl, download: 'problem.jpg', 'data-testid': 'builder-photo-save' }, 'Save it, then attach this photo on the form')))
      : null,
    builder
      ? h('a', { class: 'b fill', href: prefill, target: '_blank', rel: 'noopener', 'data-testid': 'builder-report', 'aria-label': `Report it on the ${builder.name} help center. Opens in the browser.` }, `Report it to ${builder.name}`)
      : btn('Send the photo to my builder', 'fill', () => void share(), { 'data-testid': 'builder-share' }),
    builder ? btn('Send the photo another way', 'line', () => void share()) : null,
    btn(`See fixers near ${zip} anyway`, 'line', () => show('fixers')),
    msg);
}

// ---------- 6. fixers near the ZIP ----------
function showFixers() {
  const msg = statusLine(fixersError ?? '');
  const head = [
    h('h1', { class: 'display' }, `Who can fix this near ${zip}`),
    btn('Change ZIP', 'text', () => show('start'), { 'aria-label': `Change ZIP code, now ${zip}` }),
    msg,
  ];
  if (!fixers) {
    if (fixersError) page(true, ...head, btn('Try again', 'fill', () => { fixersError = null; show('fixers', false); }));
    else { page(true, ...head, h('p', { class: 'body' }, `Loading the fixers near ${zip}.`)); void loadFixers(); }
    return;
  }
  const f = fixers;
  const trade = f.tradeLabel || read?.tradeLabel || '';
  const again = () => { resetRead(); words = ''; show('camera'); };
  page(true, ...head,
    h('p', { class: 'small' }, f.note),
    f.fixers.length ? null : h('p', { class: 'title-s' }, `No fixer who joined SmartSnagFix covers ${zip} for this yet.`),
    f.fixers.some((x) => x.bearing !== undefined) ? rings(f.fixers) : null,
    h('ul', { class: 'fixers', 'data-testid': 'fixers' }, ...f.fixers.map((x, i) => fixerRow(x, trade, i + 1))),
    !f.fixers.length && f.licenceUrl ? h('a', { class: 'b line', href: f.licenceUrl, target: '_blank', rel: 'noopener' }, 'Check a license with the state board') : null,
    // A fixer here who is not listed yet: the builder's join form, so the next person finds them.
    !f.fixers.length && f.builders?.find((b) => b.joinUrl) ? h('a', { class: 'b line', href: f.builders.find((b) => b.joinUrl)!.joinUrl, target: '_blank', rel: 'noopener', 'data-testid': 'join-fixer' }, 'Join as a fixer') : null,
    f.mapsUrl ? h('a', { class: 'b line', href: f.mapsUrl, target: '_blank', rel: 'noopener', 'aria-label': `Search on a map for ${an(trade)} near ${zip}. Opens in the browser.` }, 'Search on a map') : null,
    f.rights ? rightsLine(f.rights, f.rightsNote ?? '') : null,
    f.ask ? askRail(f.ask) : null,
    btn('Report another problem', 'text', again, { 'data-testid': 'again' }));
}

// ---------- 7. ask the fixer for these, and your rights here (rules and the procedure library, never the model) ----------
const SVG = 'http://www.w3.org/2000/svg';
/** The same strokes as the app's icons (static/building/src/icons.tsx). */
const ICON: Record<AskStep['icon'], string> = {
  camera: 'M2.5 6.5H6L7.5 4h5L14 6.5h3.5V16h-15z M14.5 9h1',
  ruler: 'M2 7h16v6H2z M5 7v2.5M8 7v3.5M11 7v2.5M14 7v3.5',
  wrench: 'M2.5 16l6.8-6.8-.8-3 3.2-3.2 2.5.3L12 5.5 14.5 8l2.2-2.2.3 2.5-3.2 3.2-3-.8L4 17.5z',
};
function icon(name: AskStep['icon']): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 20 20');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICON[name]);
  s.append(p);
  if (name === 'camera') {
    const c = document.createElementNS(SVG, 'circle');
    c.setAttribute('cx', '10'); c.setAttribute('cy', '11'); c.setAttribute('r', '3');
    s.append(c);
  }
  return s;
}

/** A rail of step icons with the step's own words; what counts as proof opens under the rail. */
function askRail(ask: NonNullable<Fixers['ask']>): HTMLElement {
  const proof = h('p', { class: 'ask-proof', 'data-testid': 'ask-proof', hidden: true });
  const steps = ask.steps.map((s) => {
    const b = h('button', { type: 'button', class: `ask-step${s.critical ? ' critical' : ''}`, 'aria-expanded': 'false', 'data-testid': `ask-step-${s.stepNo}` }, h('span', { class: 'dot' }, icon(s.icon)), h('span', { class: 'w' }, s.words));
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') !== 'true';
      for (const x of rail.querySelectorAll('.ask-step')) x.setAttribute('aria-expanded', 'false');
      b.setAttribute('aria-expanded', String(open));
      proof.hidden = !open;
      proof.textContent = open ? `${s.proof}.${s.critical ? ' The fixer films this step.' : ''} ${ask.title}, step ${s.stepNo}.` : '';
    });
    return h('li', {}, b);
  });
  const rail = h('ol', { class: 'ask-rail' }, ...steps);
  return h('section', { class: 'part', 'data-testid': 'ask-fixer', 'aria-label': 'Ask the fixer for these' },
    h('h2', { class: 'title-s strong' }, 'Ask the fixer for these'),
    h('p', { class: 'small' }, 'So you are not charged for a step nobody did.'),
    rail, proof);
}

const FROM: Record<Mark['from'], string> = { claim: 'after your written claim', offer: 'after the builder offers', acceptance: 'after you accept', handover: 'from handover' };

/** The state's days and years as two lines of marks; each mark opens its rule and its citation. */
function rightsLine(r: Rights, note: string): HTMLElement {
  const cite = h('div', { class: 'rl-cite', 'data-testid': 'rights-cite', hidden: true });
  const all: HTMLButtonElement[] = [];
  const open = (b: HTMLButtonElement, m: Mark, unit: string) => {
    const on = b.getAttribute('aria-expanded') !== 'true';
    for (const x of all) x.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-expanded', String(on));
    cite.hidden = !on;
    cite.replaceChildren(...(on ? [h('p', {}, `${m.at} ${unit} ${FROM[m.from]}: ${m.words}.`), m.url ? h('a', { class: 'mono', href: m.url, target: '_blank', rel: 'noopener' }, m.cite) : h('p', { class: 'mono' }, m.cite)] : []));
  };
  const line = (cap: string, marks: Mark[], max: number, unit: string, testid: string) => h('div', { class: 'rl', 'data-testid': testid },
    h('span', { class: 'rl-cap' }, cap),
    h('div', { class: 'rl-track' }, ...marks.map((m) => {
      const b = h('button', { type: 'button', class: 'rl-mark', 'aria-expanded': 'false', 'aria-label': `${m.at} ${unit}: ${m.words}`, 'data-testid': `rights-${unit[0]}${m.at}-${m.from}` }, h('span', { class: 'n' }, String(m.at)), h('span', { class: 's', 'aria-hidden': 'true' }, m.short));
      // Set through the style object: the page's CSP refuses style attributes.
      b.style.left = `${(m.at / max) * 100}%`;
      b.addEventListener('click', () => open(b, m, unit));
      all.push(b);
      return b;
    })));
  const claim = r.days.filter((d) => d.from === 'claim');
  const later = r.days.filter((d) => d.from !== 'claim');
  const maxDay = Math.max(r.due.at, ...claim.map((d) => d.at), 1);
  return h('section', { class: 'part', 'data-testid': 'rights', 'aria-label': 'Your rights here' },
    h('h2', { class: 'title-s strong' }, `Your rights here, ${r.state}`),
    line('Days', claim, maxDay, 'days', 'rights-days'),
    later.length ? h('ul', { class: 'rl-later' }, ...later.map((m) => {
      const bar = h('span', { class: 'bar' });
      bar.style.width = `${Math.min(100, (m.at / maxDay) * 100)}%`;
      const b = h('button', { type: 'button', class: 'rl-seg', 'aria-expanded': 'false', 'data-testid': `rights-d${m.at}-${m.from}` }, bar, h('b', {}, `+${m.at}`), h('span', { class: 'small' }, FROM[m.from]));
      b.addEventListener('click', () => open(b, m, 'days'));
      all.push(b);
      return h('li', {}, b);
    })) : null,
    line('Years', r.years, Math.max(...r.years.map((y) => y.at), 1), 'years', 'rights-years'),
    cite,
    h('details', { class: 'rl-more' }, h('summary', {}, note), h('p', { class: 'small' }, r.footer)));
}

async function loadFixers() {
  const trade = read?.trade ?? chosenTrade;
  if (!trade) return;
  const at = zip;
  try {
    const got = await call<Fixers>('GET', `/public/fixers?trade=${encodeURIComponent(trade)}&zip=${encodeURIComponent(at)}`);
    if (at === zip) fixers = got;
  } catch (e) { fixersError = (e as Error).message; }
  if (screen === 'fixers' || screen === 'builder') show(screen, false);
}

/** One trade word, the way the app writes it on its rings ("Plumber"). */
const tradeWord = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * The distance rings the app draws (static/building/src/WhoCanFix.tsx): the home in the middle, 5, 10 and 25 miles,
 * north up, each fixer a numbered dot at its straight line distance and bearing. The rows below carry the same numbers.
 */
function rings(rows: FixerRow[]): SVGSVGElement {
  const S = 220, C = S / 2, R = 88;
  const el = (tag: string, a: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    if (text) e.textContent = text;
    return e;
  };
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'rings', role: 'img', 'data-testid': 'fixer-rings', 'aria-label': `Distance rings: ${rows.length} ${rows.length === 1 ? 'fixer' : 'fixers'} near ${zip}, numbered as in the list` }) as SVGSVGElement;
  RING_MILES.forEach((m, i) => {
    const r = (R * (i + 1)) / RING_MILES.length;
    svg.append(el('circle', { class: 'ring', cx: C, cy: C, r }), el('text', { class: 'ring-label', x: C + r * Math.SQRT1_2, y: C - r * Math.SQRT1_2, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, i === RING_MILES.length - 1 ? `${m} mi` : String(m)));
  });
  svg.append(el('text', { class: 'ring-label', x: C, y: C - R - 8, 'text-anchor': 'middle' }, 'N'), el('circle', { class: 'home', cx: C, cy: C, r: 6 }));
  const on = rows.map((x, i) => ({ x, n: i + 1 })).filter(({ x }) => x.miles !== undefined && x.bearing !== undefined);
  const dots = placeDots(on.map(({ x }) => ({ miles: x.miles!, bearing: x.bearing! })), { centre: C, radius: R, minRadius: 23, gap: 40 });
  on.forEach(({ n }, i) => svg.append(el('circle', { class: 'dot', cx: dots[i].x, cy: dots[i].y, r: 11 }), el('text', { class: 'dot-n', x: dots[i].x, y: dots[i].y, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, String(n))));
  return svg;
}

function fixerRow(f: FixerRow, trade: string, n: number): HTMLElement {
  const since = !f.fictional && f.since ? `On SmartSnagFix since ${month(f.since)}` : '';
  const mail = async () => {
    const subj = subject(trade, zip), body = mailBody(f.name, words, read?.seen ?? null, answers, zip);
    const file = lookBlob ? new File([lookBlob], 'problem.jpg', { type: 'image/jpeg' }) : null;
    // With the photo through the share sheet where files can be shared (the address goes in the text); else the mail app.
    if (file && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: subj, text: `To: ${f.email}\n\n${body}` }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    location.href = `mailto:${encodeURIComponent(f.email!)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
  };
  return h('li', { class: 'fixer' },
    h('h2', { class: 'name' }, h('span', { class: 'no', 'aria-label': `Number ${n} on the rings` }, String(n)), f.name),
    h('p', { class: 'body' }, f.miles !== undefined ? `${tradeWord(trade)}, ${f.miles} miles` : tradeWord(trade)),
    f.licence ? h('p', { class: 'mono' }, `License ${f.licenceState} ${f.licence}`) : null,
    since ? h('p', { class: 'small' }, since) : null,
    h('div', { class: 'pair' },
      f.phone ? h('a', { class: 'b line', href: `tel:${f.phone.replace(/[^0-9+]/g, '')}`, 'aria-label': `Call ${f.name}. Opens the dialer.` }, 'Call') : null,
      f.email ? btn('Email', 'line', () => void mail(), { 'aria-label': `Email ${f.name}. Opens your mail app with what you saw.` }) : null),
    f.licenseUrl ? h('a', { class: 'b line', href: f.licenseUrl, target: '_blank', rel: 'noopener', 'aria-label': `Check the license of ${f.name} with the state. Opens in the browser.` }, 'Check the license') : null);
}

// ---------- go ----------
history.replaceState({ s: 'start' }, '');
show('start', false);
if ('serviceWorker' in navigator && isSecureContext) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
