/**
 * RocketManager
 * 只負責「升空階段」:發射一顆帶拖尾的上升火箭,並回報爆炸點與延遲。
 * 爆炸本身由 FireworkManager + ExplosionFactory 處理。
 */
import { SPREAD } from '../config.js';

function randRange(a, b) { return a + Math.random() * (b - a); }

export class RocketManager {
  constructor(particleSystem) {
    this.particles = particleSystem;
  }

  /**
   * @returns {{ origin: {x,y,z}, delay: number }} 爆炸中心與升空秒數
   */
  launch(x, z, now) {
    const height = randRange(400, 540);
    const delay = randRange(0.95, 1.2);
    this.particles.emit({
      pos: [x, 0, z],
      vel: [0, height / delay / SPREAD, 0], // shader 會把位移乘 SPREAD,這裡先除掉
      colorA: [1, 0.75, 0.35], colorB: [1, 0.55, 0.2], colorC: [1, 0.4, 0.1],
      spawnTime: now, life: delay, size: 5, gravity: 0, drag: 0, trail: 8,
    });
    return { origin: { x, y: height, z }, delay };
  }
}
