// Flowline talkback capture (0.7): microphone -> 16 kHz mono Int16, 20 ms (320 samples)
// per message to the page, which sends it to the studio over the "talk" data channel.
// Runs only while the talk button is held ({type:"on", on:true}).
// Downsampling: box average over each output sample's span (a cheap low-pass, fine for speech).
class FlowlineTalk extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.acc = 0;
    this.sum = 0;
    this.n = 0;
    this.buf = new Int16Array(320);
    this.len = 0;
    this.on = false;
    this.port.onmessage = e => {
      if (e.data && e.data.type === "on") {
        this.on = !!e.data.on;
        this.len = 0;
        this.acc = 0;
        this.sum = 0;
        this.n = 0;
      }
    };
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || !this.on) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i];
      this.n++;
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        const v = this.sum / this.n;
        this.sum = 0;
        this.n = 0;
        this.buf[this.len++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
        if (this.len === this.buf.length) {
          const out = this.buf.slice(0);
          this.port.postMessage(out.buffer, [out.buffer]);
          this.len = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("flowline-talk", FlowlineTalk);
