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
// rumble:隆隆尾音長度(-30dB 約在 rumble×0.7 秒)  pops:千輪子花的小爆裂聲數量
// crack/crackTau:高頻「啪」的強度與衰減(錄音是遠距離收音沒有這段,但近處聽的花火有,可避免悶)
const PROFILES = {
  phoenix:     { delay: 0.14, f0: 135, f1: 88, body: 0.9, rumble: 1.5,  gain: 0.85, pops: 0,  crack: 2.0, crackTau: 0.035 },
  giant:       { delay: 0.20, f0: 125, f1: 82, body: 1.0, rumble: 1.65, gain: 1.0,  pops: 0,  crack: 2.2, crackTau: 0.040 },
  senrin:      { delay: 0.15, f0: 145, f1: 95, body: 0.6, rumble: 1.25, gain: 0.7,  pops: 10, crack: 2.1, crackTau: 0.028 },
  colorChange: { delay: 0.14, f0: 138, f1: 90, body: 0.8, rumble: 1.4,  gain: 0.8,  pops: 0,  crack: 2.2, crackTau: 0.032 },
};

const TRIM = 0.17; // 整體音量修整:乾訊號峰值落在約 -3dBFS

function rand(a, b) { return a + Math.random() * (b - a); }

// 真實錄音片段分類(檔名見 audio/)。main=主爆炸,thump=低頻悶雷,crack=明亮爆裂,far=遠方爆炸,pop=短促小爆
const SAMPLE_FILES = {
  main: ['boom1', 'boom2', 'boom3', 'boom4', 'big1', 'big2', 'big3', 'big4', 'mid1'],
  thump: ['thump1', 'thump2'],
  crack: ['crack1', 'crack2', 'crack3'],
  far: ['far1', 'far2', 'far3'],
  pop: ['pop1', 'pop2'],
};
// 各煙火的疊層配方:rate=主爆炸音高,thump/crack=疊層音量,pops=小爆數量,far=遠方回響機率
const MIX = {
  phoenix:     { rate: 1.0,  thump: 0.5, crack: 0.4, pops: 0,  far: 0.4 },
  giant:       { rate: 0.92, thump: 0.8, crack: 0.5, pops: 0,  far: 0.6 },
  senrin:      { rate: 1.08, thump: 0.2, crack: 0.5, pops: 9,  far: 0.3 },
  colorChange: { rate: 1.0,  thump: 0.4, crack: 0.5, pops: 0,  far: 0.4 },
};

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
  const end1 = env(ctx, g1.gain, t, 0.75, 0.01, 0.14 * p.body, 1.0 * p.body);
  osc.connect(shaper).connect(g1).connect(bus);
  osc.start(t); osc.stop(end1);

  // 2) 起音瞬間的衝擊(200~500Hz 的悶響),製造「砰」的前緣
  const n2 = noiseSource(ctx, noiseBuf, t, 0.8);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 220 * pitch; bp.Q.value = 0.6;
  const g2 = ctx.createGain();
  env(ctx, g2.gain, t, 4.5, 0.005, 0.08, 0.5);
  n2.connect(bp).connect(g2).connect(bus);

  // 2b) 700Hz 左右的中頻,給爆炸「厚度」,不然只剩低頻會悶
  const n2b = noiseSource(ctx, noiseBuf, t, 0.5);
  const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 700 * pitch; bp2.Q.value = 0.8;
  const g2b = ctx.createGain();
  env(ctx, g2b.gain, t, 3.5, 0.003, 0.05, 0.3);
  n2b.connect(bp2).connect(g2b).connect(bus);

  // 2c) 高頻「啪」:1.5kHz 以上的短促裂響,起音 1ms,是清脆感的來源
  const n2c = noiseSource(ctx, noiseBuf, t, 0.4);
  const hpc = ctx.createBiquadFilter(); hpc.type = 'highpass'; hpc.frequency.value = 1500; hpc.Q.value = 0.7;
  const gc = ctx.createGain();
  env(ctx, gc.gain, t, p.crack, 0.001, p.crackTau, 0.25);
  n2c.connect(hpc).connect(gc).connect(bus);

  // 3) 隆隆尾音:低通噪音,衰減到 -30dB 約 rumble×0.85 秒
  const rumDur = p.rumble + 0.4;
  const n3 = noiseSource(ctx, noiseBuf, t, rumDur);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 55; hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 130 * pitch; lp.Q.value = 0.8;
  const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 170;
  const g3 = ctx.createGain();
  env(ctx, g3.gain, t, 9, 0.02, p.rumble * 0.28, rumDur);
  n3.connect(hp).connect(lp).connect(lp2).connect(g3).connect(bus);

  // 3b) 尾音裡的中低頻(約 200Hz),錄音尾音中占 8~26%,也讓手機喇叭聽得到
  const n3b = noiseSource(ctx, noiseBuf, t, rumDur);
  const bp3 = ctx.createBiquadFilter(); bp3.type = 'bandpass'; bp3.frequency.value = 200; bp3.Q.value = 0.6;
  const g3b = ctx.createGain();
  env(ctx, g3b.gain, t, 2.5, 0.02, p.rumble * 0.2, rumDur);
  n3b.connect(bp3).connect(g3b).connect(bus);

  // 4) 千輪:子花的小爆裂聲,在母彈綻放時間(約 0.55~0.85 秒後)陸續出現
  for (let i = 0; i < p.pops; i++) {
    const tp = t + 0.45 + Math.random() * 0.6;
    const ns = noiseSource(ctx, noiseBuf, tp, 0.25);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rand(500, 2200); f.Q.value = 0.9;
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
    this.samples = {};
    this.timeScale = 1; // 慢動作時 >1,音效的延遲與間隔等比拉長(音高不變)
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

    // 殘響:用指數衰減噪音當脈衝響應(約 0.9 秒),只留一點空曠感,太長會拖
    const irLen = Math.floor(ctx.sampleRate * 0.9);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.10;
    this.reverb.connect(wet).connect(this.master);
    this.boomOut = ctx.createGain();
    this.boomOut.connect(this.master);
    this.boomOut.connect(this.reverb);
    this.loadSamples();
  }

  // 載入真實錄音片段;失敗的就略過,main 載不到時 explode 會退回合成音
  loadSamples() {
    const ctx = this.ctx;
    for (const [cat, names] of Object.entries(SAMPLE_FILES)) {
      this.samples[cat] = [];
      names.forEach(async (n) => {
        try {
          const res = await fetch(new URL(`../../audio/${n}.mp3`, import.meta.url));
          if (!res.ok) return;
          this.samples[cat].push(await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch (e) { /* 忽略 */ }
      });
    }
  }

  // 播放某類別的隨機一段;pan 為 -1~1 左右聲道
  playSample(cat, when, gain, rate, pan = 0) {
    const list = this.samples[cat];
    if (!list || !list.length) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * rand(0.96, 1.04);
    const g = ctx.createGain(); g.gain.value = gain;
    let node = src.connect(g);
    if (pan && ctx.createStereoPanner) {
      const sp = ctx.createStereoPanner(); sp.pan.value = pan;
      node = node.connect(sp);
    }
    node.connect(this.master);
    src.start(when);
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
    const ts = this.timeScale;
    const t = this.ctx.currentTime + p.delay * ts;
    if (this.samples.main && this.samples.main.length) {
      const m = MIX[mode] || MIX.giant;
      this.playSample('main', t, p.gain, m.rate);
      this.playSample('thump', t, m.thump, m.rate);
      this.playSample('crack', t + 0.02 * ts, m.crack, 1);
      // 千輪:子花陸續的小爆聲(取代合成的 pops)
      for (let i = 0; i < m.pops; i++) {
        this.playSample('pop', t + (0.45 + Math.random() * 0.65) * ts, rand(0.25, 0.5), rand(0.9, 1.3), rand(-0.7, 0.7));
      }
      // 遠方另一發的回響,增加空間感
      if (Math.random() < m.far) this.playSample('far', t + rand(0.5, 1.5) * ts, 0.22, rand(0.9, 1.05), rand(-0.6, 0.6));
      return;
    }
    buildBoom(this.ctx, this.boomOut, this.noiseBuffer, t, mode);
  }
}
