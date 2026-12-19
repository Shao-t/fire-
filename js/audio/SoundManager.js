/**
 * SoundManager
 * 以 WebAudio 即時合成簡單音效(無外部音檔)。
 * 瀏覽器政策要求使用者互動後才能建立 AudioContext,所以由 unlock() 延遲建立。
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const len = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  _noise(duration, freq, gainValue, type) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(gainValue, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + duration);
  }

  launch() {
    if (!this.ctx) return;
    this._noise(0.9, 1800, 0.08, 'highpass');
  }

  explode() {
    if (!this.ctx) return;
    this._noise(1.2, 260, 0.5, 'lowpass');
    this._noise(0.35, 3000, 0.12, 'highpass');
  }
}
