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

// iOS simulator screens of the v9r build, Hindi UI, all 1206 x 2622. To refresh, overwrite the files with new
// screens of the same size; crops are fractions of the height, so keep the same moments on screen.
export const SHOT = { w: 1206, h: 2622 };
export const SHOTS = {
  board: { file: 'img/hi-board-card.png', alt: 'Top half: four customer faces with Meena picked, and big उधार (credit) and जमा (paid) buttons to tap. Bottom: the card मीना देशमुख, ₹120 on credit as a 100 and a 20 note, waiting for "हाँ" or a tap.' },
  card: { file: 'img/hi-board-card.png', alt: 'The card: मीना देशमुख with a credit arrow, ₹120 shown as a 100 and a 20 note, and "say हाँ or press the card to save".' },
  who: { file: 'img/hi-asks-who.png', alt: 'Top half: ₹120 with a credit arrow and an empty face, the question किसको? (to whom?), and four customer faces to tap.' },
  answer: { file: 'img/hi-answer.png', alt: 'The answer as pictures: आज (today), ₹295 out on credit with a red arrow, ₹200 paid in with a green arrow, 3 entries.' },
  saved: { file: 'img/hi-saved.png', alt: 'A green tick and सेव हो गया (saved), a green रसीद? (receipt?) button, and the saved card: रमेश पाटील, ₹250 on credit, now due ₹465, with an undo button.' },
};

// Every slide written for the deck; SLIDES below picks and orders them around the four areas the jury scores.
const ALL = [
  {
    type: 'title',
    title: 'BolKhata',
    sub: 'The shop’s khata, spoken.',
    line: 'Say it. It’s written.',
    link: LINKS.live,
    linkText: 'bolkhata-in.fly.dev',
    ios: 'Try the iOS build for the experience. The web build is there only for parity.',
    foot: 'Wispr x Scalar, 13 December 2026 · Sahil Bhalerao',
    notes: 'Open the live link on a phone and speak a deal: "Ramesh ko do sau udhaar". The card builds while you talk; "haan" saves it.',
  },
  {
    type: 'insight',
    title: 'India’s counters already run on voice.',
    second: 'Apps make them type.',
    spoken: '“Meena ko ek sau bees udhaar”',
    shot: { ...SHOTS.card, crop: [0.447, 0.7] },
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
    spoken: '“ek sau bees udhaar”',
    shot: { ...SHOTS.who, crop: [0.088, 0.428] },
  },
  {
    type: 'feature',
    side: 'left',
    title: 'Understanding',
    paras: [
      'Gemini reads every sentence into structure. The app’s rules decide, so the result is testable.',
      'Context carries: “usko 1000 udhaar” knows who. Corrections by voice: “Ramesh nahi, Ganesh”.',
      'Questions get answers as pictures. Missing a name or unsure, it asks.',
    ],
    spoken: '“aaj ka hisaab?”',
    shot: { ...SHOTS.answer, crop: [0.145, 0.43] },
  },
  {
    type: 'feeling',
    title: 'Feeling',
    paras: [
      'The top half thinks out loud: faces and big उधार / जमा buttons you can tap.',
      'The bottom half is the final card. It waits for “haan” or a tap, then offers a receipt.',
      'A 3D hold button with haptics: hold to make your voice primary while the mic keeps the context.',
      'Nothing saves on its own.',
    ],
    shots: [{ ...SHOTS.board, crop: [0.25, 0.86] }, { ...SHOTS.saved, crop: [0.25, 0.86] }],
  },
  {
    type: 'numbers',
    title: 'The loop in numbers',
    stats: [
      { n: '≈1 s', label: 'end of speech to the card (measured: Sarvam final plus Gemini reading)' },
      { n: '11/11', label: 'brain check: the spoken test script through live Gemini and the rules' },
      { n: '485', label: 'rules and server tests' },
      { n: '335', label: 'iOS tests' },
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
      ['Reading', 'Gemini Decisions API as the System 1 model (fast closed choices, language); Gemini 3.5 Flash-Lite for the details'],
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
    type: 'principles',
    title: 'AI proposes. The shopkeeper decides. The book remembers.',
    items: [
      ['The owner decides.', 'Nothing saves without “haan” or a tap.'],
      ['Withhold, don’t guess.', 'When unsure, it asks again.'],
      ['Adoption beats replacement.', 'It works alongside paper, WhatsApp and UPI.'],
      ['Least data.', 'The ledger lives on the phone.'],
    ],
    notes: 'From Sahil’s framework: intelligence may propose; the protocol establishes what is valid; execution changes the world. Proposal is not decision.',
  },
  {
    type: 'closing',
    title: 'Piecing digital infrastructure, one UX point and one process at a time.',
    second: 'AI is unfathomable. Getting ready is inevitable.',
    notes: 'Sahil’s own words.',
  },
  {
    type: 'install',
    title: 'Install it on your test iPhone',
    // Commands match ios/README.md and ios/install.sh.
    steps: [
      [{ text: 'On a Mac with Xcode 26, clone ' }, { text: 'github.com/predestinator/bolkhata-app', mono: true }],
      [{ text: 'brew install xcodegen && cd ios && xcodegen generate && open BolKhata.xcodeproj', mono: true }],
      [{ text: 'Xcode › Settings › Accounts: sign in with any Apple ID (a free one works). Pick your team under Signing & Capabilities for the BolKhata target.' }],
      [{ text: 'Plug in the iPhone with Developer Mode on (Settings › Privacy & Security › Developer Mode) and press Run.' }],
      [{ text: 'On the iPhone: Settings › General › VPN & Device Management › trust the developer.' }],
    ],
    shortcut: [{ text: 'Or in one command: ' }, { text: 'DEVELOPMENT_TEAM=<Team ID> bash ios/install.sh', mono: true }],
    foot: 'Free-team installs last 7 days; TestFlight comes when the Apple Developer membership is active. Try the iOS build for the experience. The web build is there only for parity.',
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
    ios: 'Try the iOS build for the experience. The web build is there only for parity.',
    download: { href: 'BolKhata.pptx', abs: LINKS.pptx, text: 'Download PowerPoint' },
  },
  {
    type: 'market',
    title: 'Problem and market opportunity',
    paras: [
      [{"text":"Who: ","weight":700},{"text":"the owner of a small kirana shop in a Tier 2 or 3 town, running the counter with one or two helpers and giving credit (udhaar) to regulars every day."}],
      [{"text":"Pain: ","weight":700},{"text":"the paper bahi-khata is written while serving; dues get forgotten or disputed; asking for money is awkward; the apps that exist need typing, in forms, often in English."}],
      [{"text":"How often: ","weight":700},{"text":"dozens of credit entries a day."}],
      [{"text":"Cost: ","weight":700},{"text":"money stuck in udhaar, and trust."}],
    ],
    big: '1.2–1.3 crore',
    bigLabel: 'kirana stores in India (a widely cited industry estimate)',
    small: '6.3 crore',
    smallLabel: 'MSMEs (Ministry of MSME, NSS 73rd round, 2015-16)',
    evidence: 'Evidence so far: tests today in Hindi and English with a shopkeeper’s real phrases. Interviews in real shops are still to do.',
  },
  {
    type: 'compare',
    title: 'Competitive edge and adoption',
    leftHead: 'Today',
    left: [
      [{"text":"The paper khata: ","weight":700},{"text":"written while serving, then forgotten or disputed."}],
      [{"text":"Typing apps ","weight":700},{"text":"(Khatabook, OkCredit, Vyapar): forms and typing, often in English."}],
    ],
    rightHead: 'BolKhata',
    right: [
      [{ text: 'Speak in your own language and the entry is written, faster than writing on paper.' }],
      [{ text: 'Nothing to learn. “Haan” saves it.' }],
    ],
    why: [{"text":"Why voice: ","weight":700},{"text":"hands are busy, many owners read little, and Hinglish and code-mixing are normal."}],
  },
  {
    type: 'moat',
    title: 'Hard to copy, and how it spreads',
    paras: [
      [{"text":"The voice loop: ","weight":700},{"text":"live streaming, hold to talk with context, corrections by voice, a rules engine that decides, and asking again when unsure."}],
      [{"text":"Trust: ","weight":700},{"text":"nothing saves without the owner."}],
      [{"text":"Distribution: ","weight":700},{"text":"every WhatsApp reminder carries a UPI pay link to the shop’s customer, so each reminder shows the product to someone new."}],
    ],
    sideHead: 'Adoption, an estimate',
    side: [
      'Pilot: 50 shops in one market, through distributors.',
      'Then: referrals led by WhatsApp reminders.',
      'Next counters: restaurants and dhabas (already in the app), pharmacies, wholesalers, mandis.',
    ],
  },
  {
    type: 'built',
    title: 'Technical depth and relevance',
    sub: 'What we built on top of the APIs. Not a chatbot.',
    paras: [
      [{"text":"One deal engine: ","weight":700},{"text":"src/session.js, the same rules on iPhone (through JavaScriptCore) and on the web."}],
      [{"text":"Live listening: ","weight":700},{"text":"streaming with hold-to-talk, a 0.6 s pre-roll, and whole-clip re-transcription in the language heard."}],
      [{"text":"Context and corrections: ","weight":700},{"text":"“usko 1000 udhaar” knows who; “Ramesh nahi, Ganesh” fixes it."}],
      [{"text":"A System 1 model for voice: ","weight":700},{"text":"the Gemini Decisions API answers the fast, closed choices (yes or no, credit or paid, which language) for accuracy and lower latency, while Flash-Lite reads the details in parallel."}],
      [{"text":"Proof: ","weight":700},{"text":"device logs from every run; 485 rules and server tests and 335 iOS tests; about 1 s from speech to card."}],
    ],
    sideHead: 'APIs and platform',
    side: [
      'Sarvam saaras:v4 STT, realtime and REST; bulbul:v3 voice',
      'Gemini Decisions API (System 1: fast, accurate choices); Gemini 3.5 Flash-Lite (details)',
      'WhatsApp Cloud API; UPI deep links',
      'SwiftUI, JavaScriptCore, Core Haptics',
      'Node on fly.io, one dependency',
    ],
    flow: 'End to end by voice: speak → the card builds → “haan” → saved → reminder.',
  },
  {
    type: 'risks',
    title: 'Risks and challenges',
    rows: [
      ['API cost, about ₹0.10 an entry (estimate)', 'Sarvam about ₹0.49 a minute plus one Flash-Lite call per sentence. Fallback: on-device Apple speech for short replies; hold-to-talk sends only meant speech.'],
      ['Accuracy at a noisy counter', 'Nothing saves without “haan” or a tap; it asks again when unsure; corrections by voice; the board shows options to tap.'],
      ['Consent and privacy (the mic is on)', 'No audio stored (held clips stay in memory only); the ledger lives on the phone; hold-to-talk marks what is meant; WhatsApp STOP opt-out.'],
      ['The voice or AI service fails', 'On-device recognizer, typing, voice notes queued offline and read later, and a model fallback chain.'],
      ['Vendor dependency', 'Sarvam and Gemini sit behind one server and can be swapped.'],
      ['What we don’t know yet', 'Retention in real shops, willingness to pay, accuracy across all 11 languages at scale.'],
    ],
  },
];

const pick = (key) => {
  const s = ALL.find((x) => x.title === key || x.type === key);
  if (!s) throw new Error(`deck: no slide ${key}`);
  return s;
};
export const SLIDES = ['title', 'market', 'insight', 'compare', 'moat', 'map',
  'loop', 'Hearing', 'Understanding', 'Feeling', 'built', 'table', 'numbers', 'statement',
  'risks', 'principles', 'install', 'closing', 'close'].map(pick);
