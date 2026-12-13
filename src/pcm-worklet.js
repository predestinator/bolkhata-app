// The microphone as the server's live stream wants it (GET /api/stream): PCM 16-bit little-endian, mono, 16 kHz, in
// frames of 100 ms (3,200 bytes). Runs in the AudioWorklet scope. Each frame is posted as { pcm: ArrayBuffer, level }
// where level is the frame's RMS (0-1), for the voice line.
const OUT_RATE = 16000;
const FRAME = 1600; // samples per 100 ms at 16 kHz

class PcmFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / OUT_RATE; // input samples per output sample
    this.pos = 0;                      // fractional read position into the carried input
    this.carry = new Float32Array(0);
    this.out = new Int16Array(FRAME);
    this.n = 0;
    this.sq = 0;
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    // Join what was left over with this block, then average each output sample's window (a box low-pass).
    const src = new Float32Array(this.carry.length + ch.length);
    src.set(this.carry); src.set(ch, this.carry.length);
    let pos = this.pos;
    while (pos + this.step <= src.length) {
      const a = Math.floor(pos), b = Math.min(src.length, Math.floor(pos + this.step));
      let sum = 0;
      for (let i = a; i < b; i++) sum += src[i];
      const v = Math.max(-1, Math.min(1, b > a ? sum / (b - a) : src[a]));
      this.sq += v * v;
      this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === FRAME) {
        const pcm = this.out.buffer.slice(0);
        this.port.postMessage({ pcm, level: Math.sqrt(this.sq / FRAME) }, [pcm]);
        this.n = 0; this.sq = 0;
      }
      pos += this.step;
    }
    const keep = Math.floor(pos);
    this.carry = src.slice(keep);
    this.pos = pos - keep;
    return true;
  }
}

registerProcessor('pcm-frames', PcmFrames);
