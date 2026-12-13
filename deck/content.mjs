// The one content source for the competition deck. build-html.mjs renders it to deck/index.html,
// build-pptx.mjs to deck/BolKhata.pptx. Numbers come from the repo or Sahil's brief (13 Dec 2026);
// estimates say so on the slide.

export const LINKS = {
  live: 'https://bolkhata-in.fly.dev',
  deck: 'https://bolkhata-in.fly.dev/deck',
  github: 'https://github.com/predestinator/bolkhata-app',
  pptx: '/deck/BolKhata.pptx',
};

// Palette from styles.css :root and ios/BolKhata/UI/Theme.swift (light).
export const COLORS = {
  ground: 'F5F0E8', paper: 'FFFCF7', sunk: 'ECE3D5', line: 'DDD0BD',
  ink: '2A1E17', mute: '6E5D50', accent: 'C15F3C', credit: 'B23A2E', payment: '3F7D4E',
};

// Screens from the iOS simulator run on origin/qa-sim (qa/v9j-aa37697-srv8de6693), 13 Dec 2026.
export const SHOTS = {
  asks: { file: 'img/board-asks-amount.png', alt: 'The top half shows Ramesh with a red credit arrow and an empty amount box, and asks: Ramesh Patil, how much?' },
  ready: { file: 'img/card-ready.png', alt: 'The bottom card shows Ramesh Patil, a red arrow, 200 rupees as a 200 note, and: say yes or tap the card to save.' },
  saved: { file: 'img/saved.png', alt: 'A green tick and Saved on top; the card below shows Ramesh Patil, 500 rupees, now due 715 rupees, and an Undo button.' },
  who: { file: 'img/board-asks-who.png', alt: 'The top half shows 120 rupees as a 100 and a 20 note with a credit arrow, an empty face, and asks: Who?' },
};

export const SLIDES = [
  {
    type: 'title',
    title: 'BolKhata',
    sub: 'The shop’s khata, spoken.',
    line: 'Say it. It’s written.',
    link: LINKS.live,
    linkText: 'bolkhata-in.fly.dev',
    foot: 'Wispr x Scalar, 13 December 2026. Sahil Bhalerao.',
    notes: 'Open the live link on a phone and speak a deal: "Ramesh ko do sau udhaar". The card builds while you talk; "haan" saves it.',
  },
  {
    type: 'problem',
    title: 'Udhaar still lives in a paper book',
    big: '63M',
    bigLabel: 'small businesses in India. At the kirana counter, credit (udhaar) is still written in a notebook.',
    source: 'Source: Ministry of MSME, NSS 73rd round (2015-16): 633.88 lakh MSMEs.',
    points: [
      'The owner serves three people at once. Writing waits, and entries get missed.',
      'Many owners read little. The paper book works because it asks nothing of them.',
      'Ledger apps ask for typing, in English, on small keys.',
    ],
    notes: 'MSME count from the Ministry of MSME (NSS 73rd round, 2015-16): 633.88 lakh. PITCH.md rounds it to sixty million.',
  },
  {
    type: 'flow',
    title: 'From a spoken sentence to a saved entry',
    steps: [
      { head: 'Speak', body: 'In any of 11 Indian languages, mixed the way people talk: “Ramesh ko do sau udhaar”.' },
      { head: 'See it', body: 'The entry builds on screen while you talk: the customer’s face, a credit or paid arrow, the amount as notes.' },
      { head: 'Say haan', body: '“Haan” or a tap saves it to the book on the phone. “Nahi” clears it.' },
    ],
    alsoHead: 'Also by voice',
    also: [
      'Questions: “kisse kitne lene baaki hain?” is answered on screen and out loud.',
      'WhatsApp reminders and receipts with a UPI pay link.',
      'Restaurant orders: “do masala dosa”.',
    ],
  },
  {
    type: 'shots',
    title: 'How it feels',
    lede: 'Top half: the app thinking out loud. Bottom half: the final card, which waits for you.',
    shots: [
      { ...SHOTS.asks, caption: 'It heard Ramesh and credit, and asks how much.' },
      { ...SHOTS.ready, caption: 'The final card waits for “haan” or a tap.' },
      { ...SHOTS.saved, caption: 'Saved, with the new balance and an undo.' },
      { ...SHOTS.who, caption: 'Amount as notes, name missing: it asks who.' },
    ],
  },
  {
    type: 'two',
    title: 'Why the UX is the product',
    left: {
      head: 'At the counter',
      points: [
        'About 3 seconds of attention, often with wet or full hands.',
        'Every extra tap or misread entry costs trust in the book.',
        'So: voice first, pictures to confirm, text last.',
      ],
    },
    right: {
      head: 'So BolKhata',
      points: [
        'Shows one view at a time on top. The bottom card changes only when final, with no jitter.',
        'Press and hold to make your words primary; the mic keeps listening for context.',
        'Asks you to repeat when unsure instead of guessing.',
        'Takes corrections by voice: “Ramesh nahi, Ganesh”, “chawal nahi daal”.',
        'Uses big type, faces, arrows and notes for people who read little.',
        'Saves nothing without “haan” or a tap.',
      ],
    },
  },
  {
    type: 'diagram',
    title: 'How a sentence becomes an entry',
    // Boxes in a 1600 x 900 design space (the slide), shared by both renderers.
    boxes: [
      { id: 'dev', x: 80, y: 250, w: 330, h: 190, head: 'iPhone app (SwiftUI) or web PWA', body: 'Streams the mic; shows the board and the card' },
      { id: 'srv', x: 520, y: 250, w: 330, h: 190, head: 'Node server on fly.io, Singapore', body: 'wss /api/stream; keys stay here' },
      { id: 'stt', x: 960, y: 190, w: 560, h: 140, head: 'Sarvam saaras:v4 realtime STT', body: 'Auto language; customer names sent as key terms' },
      { id: 'llm', x: 960, y: 380, w: 560, h: 170, head: 'Gemini 3.5 Flash-Lite reading', body: 'JSON: intent, who, kind, amount, items, corrections' },
      { id: 'rules', x: 520, y: 590, w: 330, h: 190, head: 'The deal rules (src/session.js)', body: 'One engine: iOS runs it in JavaScriptCore, the web natively' },
      { id: 'book', x: 80, y: 590, w: 330, h: 190, head: 'Local-first ledger', body: 'Saved on the phone at once; undo stays available' },
    ],
    arrows: [
      { from: [410, 345], to: [520, 345] },
      { from: [850, 300], to: [960, 260] },
      { from: [1240, 330], to: [1240, 380] },
      { from: [960, 500], to: [850, 640] },
      { from: [520, 685], to: [410, 685] },
    ],
    footnotes: [
      'Held audio is re-transcribed whole in the detected language.',
      'Devices send structured logs to /api/log.',
    ],
  },
  {
    type: 'table',
    title: 'Stack and APIs',
    rows: [
      ['iPhone', 'SwiftUI, Swift 6, iOS 26; JavaScriptCore runs the shared engine; ActivityKit Live Activity (Dynamic Island); Core Haptics'],
      ['Web', 'Vanilla JavaScript PWA, no build step, no framework; installable, works offline'],
      ['Server', 'Node.js with one dependency (ws), on fly.io in Singapore'],
      ['Speech', 'Sarvam saaras:v4 STT (realtime WebSocket and REST), bulbul:v3 TTS in 11 languages'],
      ['Understanding', 'Google Gemini 3.5 Flash-Lite with structured output; Gemini Decisions API for language detection'],
      ['Messages and pay', 'WhatsApp Cloud API for reminders and receipts; UPI deep links (upi://pay)'],
    ],
  },
  {
    type: 'usp',
    title: 'What is different',
    items: [
      { head: 'One brain on every surface', body: 'The same deal rules run on the iPhone and the web, so both behave the same.' },
      { head: 'Gemini understands, the rules decide', body: 'Deterministic and testable: 482 unit tests. A phone-free brain check runs the spoken script through live Gemini and the rules: 11/11.' },
      { head: 'Hold to talk, context always on', body: '11 languages, code-mixed speech included. Holding makes your words primary; the rest still adds context.' },
      { head: 'Safe with money', body: 'Never saves by itself. Large amounts and doubles need a spoken “haan”.' },
    ],
  },
  {
    type: 'numbers',
    title: 'Numbers',
    stats: [
      { n: '≈1.0 s', label: 'end of speech to the card on the server path (measured: Sarvam final plus Gemini reading)' },
      { n: '11', label: 'Indian languages, code-mixed speech included' },
      { n: '482', label: 'unit tests on the engine and server' },
      { n: '~260', label: 'iOS unit tests' },
      { n: '11/11', label: 'brain check: the spoken script through live Gemini and the rules' },
      { n: '≈₹0.10', label: 'per spoken entry, an estimate: about 10 s of Sarvam STT at ₹0.49 a minute plus one Flash-Lite reading' },
    ],
  },
  {
    type: 'links',
    title: 'Try it',
    links: [
      { label: 'Live app', href: LINKS.live, text: 'bolkhata-in.fly.dev' },
      { label: 'This deck', href: LINKS.deck, text: 'bolkhata-in.fly.dev/deck' },
      { label: 'GitHub', href: LINKS.github, text: 'github.com/predestinator/bolkhata-app' },
    ],
    builder: 'Built by Sahil Bhalerao',
    download: { href: LINKS.pptx, text: 'Download PowerPoint' },
  },
];
