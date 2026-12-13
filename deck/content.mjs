// The words of the competition deck (v2: the story is voice). layout.mjs places them on a 1600 x 900 slide;
// build-html.mjs and build-pptx.mjs render that one layout to deck/index.html and deck/BolKhata.pptx.
// Numbers come from the repo or the brief (13 Dec 2026); estimates say so on the slide.

export const LINKS = {
  live: 'https://bolkhata-in.fly.dev',
  deck: 'https://bolkhata-in.fly.dev/deck',
  github: 'https://github.com/predestinator/bolkhata-app',
  pptx: 'https://bolkhata-in.fly.dev/deck/BolKhata.pptx',
};

// Ground, ink and one accent (the app's terracotta), from styles.css and ios/BolKhata/UI/Theme.swift.
export const COLORS = {
  ground: 'F5F0E8', paper: 'FFFCF7', line: 'DDD0BD', ink: '2A1E17', mute: '6E5D50',
  lineStrong: 'BFAF9E', accent: 'C15F3C', accentLight: 'E58B68', onAccent: 'FFF8F0', cream: 'F5F0E8', creamMute: 'C9B8A6',
};

// iOS simulator screens from origin/qa-sim (qa/v9j-aa37697-srv8de6693), all 1206 x 2622. To refresh, overwrite the
// files with new screens of the same size; crops are fractions of the height, so keep the same moments on screen.
export const SHOT = { w: 1206, h: 2622 };
export const SHOTS = {
  asks: { file: 'img/board-asks-amount.png', alt: 'The top half: Ramesh with a credit arrow and an empty amount box, and the question "Ramesh Patil, how much?"' },
  ready: { file: 'img/answer-and-card.png', alt: 'Top: today\'s totals as two big numbers with arrows. Bottom: Meena Deshmukh\'s card, 200 rupees on credit, waiting for yes or a tap.' },
  board: { file: 'img/board-options.png', alt: 'The board: Imran\'s 500 rupee payment with a green arrow, four customer faces to tap below it, and the round 3D hold button.' },
  who: { file: 'img/board-asks-who.png', alt: 'The top half: 120 rupees as a 100 and a 20 note with a credit arrow, an empty face, and the question "Who?"' },
};

export const SLIDES = [
  {
    type: 'title',
    title: 'BolKhata',
    sub: 'The shop’s khata, spoken.',
    line: 'Say it. It’s written.',
    link: LINKS.live,
    linkText: 'bolkhata-in.fly.dev',
    foot: 'Wispr x Scalar, 13 December 2026 · Sahil Bhalerao',
    notes: 'Open the live link on a phone and speak a deal: "Ramesh ko do sau udhaar". The card builds while you talk; "haan" saves it.',
  },
  {
    type: 'insight',
    title: 'India’s counters already run on voice.',
    second: 'Apps make them type.',
    spoken: '“Meena ko do sau udhaar likh do”',
    shot: { ...SHOTS.ready, crop: [0.465, 0.715] },
    notes: 'The ledger half is known: digital khata apps exist. What is new is that the owner never types.',
  },
  {
    type: 'loop',
    title: 'Sound to a card in about a second',
    words: '“ramesh ko do sau udhaar”',
    reading: [['who', 'Ramesh Patil'], ['kind', 'credit'], ['amount', '₹200']],
    card: { initial: 'R', name: 'Ramesh Patil', amount: '₹200', note: 'waits for “haan”' },
    stations: [
      { head: 'Hear', body: 'Sarvam saaras:v4, streaming in 11 languages' },
      { head: 'Words', body: 'Language detected; customer names sent as key terms' },
      { head: 'Read', body: 'Gemini 3.5 Flash-Lite turns the sentence into JSON' },
      { head: 'Decide', body: 'The app’s own rules build the card' },
    ],
  },
  {
    type: 'feature',
    side: 'right',
    title: 'Hearing',
    paras: [
      'Live Sarvam streaming in 11 Indian languages. The language is detected, not chosen.',
      'Your customers’ names go in as key terms, so “Ramesh Patil” comes back spelled right.',
      'Hold the button and the whole clip is transcribed again in the language actually heard.',
    ],
    shot: { ...SHOTS.asks, crop: [0.06, 0.42] },
  },
  {
    type: 'feature',
    side: 'left',
    title: 'Understanding',
    paras: [
      'Gemini reads every sentence into structure. The app’s rules decide, so the result is testable.',
      'Context carries: “usko 1000 udhaar” knows who.',
      'Corrections by voice: “Ramesh nahi, Ganesh”, “chawal nahi daal”.',
      'Missing a name or unsure, it asks.',
    ],
    shot: { ...SHOTS.who, crop: [0.06, 0.42] },
  },
  {
    type: 'feeling',
    title: 'Feeling',
    paras: [
      'The top half thinks out loud, in pictures and options you can tap.',
      'The bottom half is the final card. It waits for “haan” or a tap.',
      'A 3D hold button with haptics: hold to make your voice primary while the mic keeps the context.',
      'Nothing saves on its own.',
    ],
    shots: [{ ...SHOTS.board, crop: [0.06, 0.86] }, { ...SHOTS.ready, crop: [0.06, 0.86] }],
  },
  {
    type: 'numbers',
    title: 'The loop in numbers',
    stats: [
      { n: '≈1 s', label: 'end of speech to the card (measured: Sarvam final plus Gemini reading)' },
      { n: '11/11', label: 'on the spoken test script, through live Gemini and the rules' },
      { n: '482', label: 'engine and server tests' },
      { n: '320', label: 'iOS tests' },
    ],
    foot: 'Every run on a device sends structured logs to the server, so each miss can be traced.',
  },
  {
    type: 'map',
    title: 'One voice brain, many counters',
    core: { head: 'Voice brain', body: 'hear · read · decide' },
    nowHead: 'In the app today',
    now: [
      { head: 'Kirana credit', body: 'udhaar and payments' },
      { head: 'Restaurants and dhabas', body: 'orders by table' },
      { head: 'Collections', body: 'WhatsApp and UPI reminders' },
    ],
    nextHead: 'Next',
    next: ['Pharmacies', 'Wholesalers and distributors', 'Tailors and repair shops', 'Farm produce mandis', 'Job work for small makers'],
    foot: 'Any counter where people talk money.',
  },
  {
    type: 'table',
    title: 'Stack and APIs',
    rows: [
      ['iPhone', 'SwiftUI, Swift 6, Core Haptics, ActivityKit (Dynamic Island)'],
      ['Web', 'Vanilla JavaScript PWA, no build step'],
      ['One engine', 'JavaScriptCore runs the same deal rules on iOS as on the web'],
      ['Server', 'Node on fly.io, one dependency (ws)'],
      ['Voice', 'Sarvam saaras:v4 STT (realtime and REST), bulbul:v3 voice'],
      ['Reading', 'Gemini 3.5 Flash-Lite structured output; Gemini Decisions API for language'],
      ['Money', 'WhatsApp Cloud API reminders and receipts; UPI deep links'],
    ],
  },
  {
    type: 'statement',
    title: 'Why the UX is everything',
    paras: [
      'A counter gives you three seconds and wet hands.',
      'Every extra tap or misread entry costs trust.',
      'So BolKhata is voice first, pictures to confirm, text last.',
    ],
  },
  {
    type: 'close',
    title: 'Try it',
    links: [
      { label: 'Live app', href: LINKS.live, text: 'bolkhata-in.fly.dev' },
      { label: 'This deck', href: LINKS.deck, text: 'bolkhata-in.fly.dev/deck' },
      { label: 'GitHub', href: LINKS.github, text: 'github.com/predestinator/bolkhata-app' },
    ],
    builder: 'Built by Sahil Bhalerao',
    download: { href: 'BolKhata.pptx', abs: LINKS.pptx, text: 'Download PowerPoint' },
  },
];
