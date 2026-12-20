/**
 * SoundManager
 * 以 WebAudio 即時合成(無外部音檔)。爆炸聲參考一段實錄花火錄音的量測結果:
 *  - 能量 90% 以上在 400Hz 以下,主頻約 50~125Hz(遠距離收音,幾乎沒有高頻)
 *  - 起音約 20ms,之後是 70Hz 左右的低頻隆隆聲,衰減到 -30dB 約需 2.5 秒
 * 手機喇叭放不出 100Hz 以下,所以主體加軟削波產生 2、3 倍諧波(約 150~300Hz),
 * 靠「缺失基頻」效應讓小喇叭也聽得到低音。
 * 聲音比畫面晚一點才到(先見光、後聞聲)。
 */

// delay:聲音晚於畫面幾秒  f0→f1:低頻本體的音高下滑  body:本體長度倍率
// rumble:隆隆尾音秒數(-30dB 約在 rumble×0.85 秒)  pops:千輪子花的小爆裂聲數量
const PROFILES = {
  phoenix:     { delay: 0.28, f0: 120, f1: 76, body: 0.9, rumble: 2.8, gain: 0.85, pops: 0 },
  giant:       { delay: 0.38, f0: 108, f1: 70, body: 1.0, rumble: 3.3, gain: 1.0,  pops: 0 },
  senrin:      { delay: 0.30, f0: 130, f1: 80, body: 0.6, rumble: 2.0, gain: 0.7,  pops: 10 },
  colorChange: { delay: 0.28, f0: 122, f1: 78, body: 0.8, rumble: 2.5, gain: 0.8,  pops: 0 },
};

const TRIM = 0.21; // 整體音量修整:乾訊號峰值落在約 -3dBFS

function rand(a, b) { return a + Math.random() * (b - a); }

export function makeNoise(ctx, seconds = 3) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// 軟削波曲線:把純正弦推出 2、3 倍諧波
function makeSaturation() {
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(3 * x) / Math.tanh(3); }
  return curve;
}

function noiseSource(ctx, buf, t, dur) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.start(t, rand(0, Math.max(0, buf.duration - dur - 0.05)));
  src.stop(t + dur);
  return src;
}

function env(ctx, param, t, peak, attack, tau, endAfter) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setTargetAtTime(0, t + attack, tau);
  return t + attack + endAfter;
}

/**
 * 在任意 AudioContext(即時或離線)的時間 t 建立一聲爆炸。
 * 匯出成獨立函式,方便用 OfflineAudioContext 做量測驗證。
 */
export function buildBoom(ctx, out, noiseBuf, t, mode) {
  const p = PROFILES[mode] || PROFILES.giant;
  const pitch = rand(0.93, 1.07); // 每發音高略有不同,避免機械感
  const bus = ctx.createGain();
  bus.gain.value = p.gain * TRIM;
  bus.connect(out);

  // 1) 低頻本體:正弦快速下滑,軟削波長出諧波
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(p.f0 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(p.f1 * pitch, t + 0.35);
  const shaper = ctx.createWaveShaper();
  shaper.curve = makeSaturation();
  const g1 = ctx.createGain();
  const end1 = env(ctx, g1.gain, t, 0.9, 0.012, 0.22 * p.body, 1.6 * p.body);
  osc.connect(shaper).connect(g1).connect(bus);
  osc.start(t); osc.stop(end1);

  // 2) 起音瞬間的衝擊(200~500Hz 的悶響),製造「砰」的前緣
  const n2 = noiseSource(ctx, noiseBuf, t, 0.8);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 220 * pitch; bp.Q.value = 0.6;
  const g2 = ctx.createGain();
  env(ctx, g2.gain, t, 4.5, 0.006, 0.12, 0.6);
  n2.connect(bp).connect(g2).connect(bus);

  // 3) 隆隆尾音:低通噪音,衰減到 -30dB 約 rumble×0.85 秒
  const rumDur = p.rumble + 0.6;
  const n3 = noiseSource(ctx, noiseBuf, t, rumDur);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 55; hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 130 * pitch; lp.Q.value = 0.8;
  const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 170;
  const g3 = ctx.createGain();
  env(ctx, g3.gain, t, 13, 0.03, p.rumble * 0.28, rumDur);
  n3.connect(hp).connect(lp).connect(lp2).connect(g3).connect(bus);

  // 3b) 尾音裡的中低頻(約 200Hz),錄音尾音中占 8~26%,也讓手機喇叭聽得到
  const n3b = noiseSource(ctx, noiseBuf, t, rumDur);
  const bp3 = ctx.createBiquadFilter(); bp3.type = 'bandpass'; bp3.frequency.value = 200; bp3.Q.value = 0.6;
  const g3b = ctx.createGain();
  env(ctx, g3b.gain, t, 3.5, 0.03, p.rumble * 0.2, rumDur);
  n3b.connect(bp3).connect(g3b).connect(bus);

  // 4) 千輪:子花的小爆裂聲,在母彈綻放時間(約 0.55~0.85 秒後)陸續出現
  for (let i = 0; i < p.pops; i++) {
    const tp = t + 0.45 + Math.random() * 0.6;
    const ns = noiseSource(ctx, noiseBuf, tp, 0.25);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rand(260, 700); f.Q.value = 0.9;
    const g = ctx.createGain();
    env(ctx, g.gain, tp, rand(0.12, 0.3), 0.004, 0.035, 0.2);
    ns.connect(f).connect(g).connect(bus);
  }
}

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.master = null;
    this.reverb = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.noiseBuffer = makeNoise(ctx);

    // 總線:壓縮器防止連發時爆音
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);

    // 殘響:用指數衰減噪音當脈衝響應(約 1.6 秒),營造夜空的空曠感
    const irLen = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    this.reverb.connect(wet).connect(this.master);
    this.boomOut = ctx.createGain();
    this.boomOut.connect(this.master);
    this.boomOut.connect(this.reverb);
  }

  launch() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass'; filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, rand(0, 1.5)); src.stop(t + 0.9);
  }

  explode(mode) {
    if (!this.ctx) return;
    const p = PROFILES[mode] || PROFILES.giant;
    buildBoom(this.ctx, this.boomOut, this.noiseBuffer, this.ctx.currentTime + p.delay, mode);
  }
}
