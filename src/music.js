// Hand-arranged music box refrain of Jingle Bells. All sound is synthesized
// on device. Never open an input stream for playback or breath detection.
const notes = [
  [76, 1],
  [76, 1],
  [76, 2],
  [76, 1],
  [76, 1],
  [76, 2],
  [76, 1],
  [79, 1],
  [72, 1.5],
  [74, 0.5],
  [76, 4],
  [77, 1],
  [77, 1],
  [77, 1.5],
  [77, 0.5],
  [77, 1],
  [76, 1],
  [76, 1],
  [76, 0.5],
  [76, 0.5],
  [76, 1],
  [74, 1],
  [74, 1],
  [76, 1],
  [74, 2],
  [79, 2],
  [76, 1],
  [76, 1],
  [76, 2],
  [76, 1],
  [76, 1],
  [76, 2],
  [76, 1],
  [79, 1],
  [72, 1.5],
  [74, 0.5],
  [76, 4],
  [77, 1],
  [77, 1],
  [77, 1.5],
  [77, 0.5],
  [77, 1],
  [76, 1],
  [76, 1],
  [76, 0.5],
  [76, 0.5],
  [79, 1],
  [79, 1],
  [77, 1],
  [74, 1],
  [72, 4],
];
const bass = [48, 55, 52, 55, 53, 48, 55, 50, 48, 55, 52, 55, 53, 52, 55, 48];

export class Music {
  enabled = true;
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx();
        this.out = this.ctx.createGain();
        this.out.connect(this.ctx.destination);
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch {
      this.enabled = false;
    }
  }
  bell(pitch, vol, delay = 0, length = 1.25) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + delay;
    for (const [ratio, gain, decay] of [
      [1, 1, 1],
      [2.01, 0.23, 0.61],
      [4.19, 0.083, 0.19],
    ]) {
      const n = this.ctx.createOscillator(),
        a = this.ctx.createGain();
      n.frequency.value = 440 * 2 ** ((pitch - 69) / 12) * ratio;
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(vol * gain, t + 0.008);
      a.gain.exponentialRampToValueAtTime(0.0001, t + length * decay);
      n.connect(a);
      a.connect(this.out);
      n.start(t);
      n.stop(t + length * decay + 0.02);
    }
  }
  play(delay = 0) {
    this.stop();
    if (!this.ctx || !this.enabled) return;
    if (delay) [79, 84, 88, 91].forEach((p, i) => this.bell(p, 0.045, i * 0.135));
    const beat = 0.315;
    let index = 0,
      cursor = 0,
      next = this.ctx.currentTime + delay;
    const tick = () => {
      while (next < this.ctx.currentTime + 0.18) {
        const [pitch, length] = notes[index];
        if (next >= this.ctx.currentTime - 0.15) {
          const start = Math.max(0, next - this.ctx.currentTime);
          if (cursor % 4 === 0) this.bell(bass[cursor / 4], 0.054, start, 2.7);
          this.bell(pitch + 12, 0.07, start, 1.65);
          this.bell(pitch, 0.035, start, 1.85);
        }
        cursor = (cursor + length) % 64;
        index = (index + 1) % notes.length;
        next += length * beat;
      }
    };
    tick();
    this.loop = setInterval(tick, 100);
  }
  stop() {
    clearInterval(this.loop);
    if (!this.ctx) return;
    const old = this.out;
    old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    setTimeout(() => old.disconnect(), 230);
    this.out = this.ctx.createGain();
    this.out.connect(this.ctx.destination);
  }
  shutter() {
    this.bell(78, 0.065, 0, 0.084);
    this.bell(86, 0.052, 0.075, 0.12);
  }
}
