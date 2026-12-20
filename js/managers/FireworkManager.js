import { ExplosionFactory } from '../fireworks/ExplosionFactory.js';

/**
 * FireworkManager
 * 串接 發射 -> 升空 -> 爆炸 -> 子爆裂。
 * 用一個依時間排序的事件佇列,每幀只處理「到期」的事件。
 */
export class FireworkManager {
  constructor(particleSystem, rocketManager, soundManager) {
    this.particles = particleSystem;
    this.rockets = rocketManager;
    this.sound = soundManager;
    this.time = 0;
    this.queue = []; // { time, run }
    this.onBurst = null; // 爆炸瞬間的回呼 (mode, origin),給鏡頭震動/天空染色用
  }

  launch(x, z, mode) {
    const { origin, delay } = this.rockets.launch(x, z, this.time);
    this.sound.launch();
    this._schedule(this.time + delay, (t) => this._burst(mode, origin, t));
  }

  _burst(mode, origin, t) {
    const { immediate, scheduled } = ExplosionFactory.create(mode, origin, t);
    this.particles.emitBatch(immediate);
    this.sound.explode(mode);
    if (this.onBurst) this.onBurst(mode, origin);
    for (const s of scheduled) {
      this._schedule(t + s.delay, (t2) => this.particles.emitBatch(s.build(t2)));
    }
  }

  _schedule(time, run) {
    this.queue.push({ time, run });
  }

  update(dt, elapsed) {
    this.time = elapsed;
    if (this.queue.length) {
      const due = this.queue.filter((e) => e.time <= elapsed);
      if (due.length) {
        this.queue = this.queue.filter((e) => e.time > elapsed);
        for (const e of due) e.run(e.time);
      }
    }
    this.particles.flush();
  }
}
