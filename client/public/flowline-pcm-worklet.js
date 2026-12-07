// Flowline lossless player (AudioWorklet), loaded by client/src/pages/live-listen.tsx.
// Receives 24-bit PCM already decoded to floats at the studio's sample rate,
// keeps a small jitter buffer and plays it out, resampling with a cubic
// (Hermite) interpolator only when the studio's rate differs from the
// device's. Underruns are reported so the page can fall back to Opus.
class FlowlinePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = 1 << 19; // 524288 frames per channel: ~5 s at 96 kHz
    this.mask = this.cap - 1;
    this.L = new Float32Array(this.cap);
    this.R = new Float32Array(this.cap);
    this.reset(48000);
    this.statAt = 0;
    this.port.onmessage = e => {
      const m = e.data;
      if (m.type === "pcm") {
        if (m.rate !== this.inRate) this.reset(m.rate);
        const n = m.l.length;
        for (let i = 0; i < n; i++) {
          const k = (this.w + i) & this.mask;
          this.L[k] = m.l[i];
          this.R[k] = m.r[i];
        }
        this.w += n;
      } else if (m.type === "reset") {
        this.reset(this.inRate);
      }
    };
  }

  reset(rate) {
    this.inRate = rate;
    this.ratio = rate / sampleRate; // input frames per output frame
    this.w = 0;
    this.r = 0;
    this.playing = false;
    this.target = 0.15; // seconds buffered before playing; grows after an underrun
  }

  level() {
    return (this.w - this.r) / this.inRate; // seconds buffered
  }

  at(buf, i) {
    return buf[i & this.mask];
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const frames = L.length;

    if (!this.playing) {
      if (this.level() >= this.target) {
        this.playing = true;
        this.port.postMessage({ type: "playing" });
      } else {
        L.fill(0);
        R.fill(0);
        return true;
      }
    }

    // the studio's clock runs a hair fast against ours: don't let the delay creep up
    if (this.level() > this.target + 0.35) this.r = this.w - this.target * this.inRate;

    for (let i = 0; i < frames; i++) {
      if (this.w - this.r < 3) {
        for (let j = i; j < frames; j++) { L[j] = 0; R[j] = 0; }
        this.playing = false;
        this.target = Math.min(0.6, this.target + 0.1);
        this.port.postMessage({ type: "underrun" });
        break;
      }
      const i0 = Math.floor(this.r);
      const t = this.r - i0;
      if (t === 0) {
        L[i] = this.at(this.L, i0);
        R[i] = this.at(this.R, i0);
      } else {
        L[i] = hermite(this.at(this.L, i0 - 1), this.at(this.L, i0), this.at(this.L, i0 + 1), this.at(this.L, i0 + 2), t);
        R[i] = hermite(this.at(this.R, i0 - 1), this.at(this.R, i0), this.at(this.R, i0 + 1), this.at(this.R, i0 + 2), t);
      }
      this.r += this.ratio;
    }

    if (currentTime - this.statAt > 0.5) {
      this.statAt = currentTime;
      this.port.postMessage({ type: "stat", level: this.level() });
    }
    return true;
  }
}

function hermite(xm1, x0, x1, x2, t) {
  const c = (x1 - xm1) * 0.5;
  const v = x0 - x1;
  const w = c + v;
  const a = w + v + (x2 - x0) * 0.5;
  const b = w + a;
  return ((a * t - b) * t + c) * t + x0;
}

registerProcessor("flowline-pcm", FlowlinePcm);
