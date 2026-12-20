import * as THREE from 'three';
import { ParticleSystem } from './particles/ParticleSystem.js';
import { RocketManager } from './managers/RocketManager.js';
import { FireworkManager } from './managers/FireworkManager.js';
import { SoundManager } from './audio/SoundManager.js';
import { UIManager, MODE_LABELS } from './ui/UIManager.js';
import { PostProcessing } from './core/PostProcessing.js';
import { createMoon } from './environment/Moon.js';

// ---------------------------------------------------------------------------
// Renderer / Scene / Camera
// ---------------------------------------------------------------------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
renderer.setSize(window.innerWidth, window.innerHeight);
const DPR_MAX = Math.min(window.devicePixelRatio, 2);
const DPR_MIN = 1;
let dpr = DPR_MAX;
renderer.setPixelRatio(dpr);
console.info('[fireworks] WebGL2 context:', renderer.capabilities.isWebGL2);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 1, 6000);
camera.position.set(0, 230, 640);
camera.lookAt(0, 400, 0); // 煙火放大後,視角中心上移
const CAM_BASE = camera.position.clone();
const CAM_TARGET = new THREE.Vector3(0, 400, 0);

// ---------------------------------------------------------------------------
// 環境:地面(水面)+ 星空,純氛圍,不參與煙火邏輯
// ---------------------------------------------------------------------------
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshBasicMaterial({ color: 0x040810, transparent: true, opacity: 0.55, depthWrite: false })
);
ground.rotation.x = -Math.PI / 2;
ground.renderOrder = 10; // 蓋在倒影粒子之上,模擬水面
scene.add(ground);

function buildStarfield() {
  const count = 1500;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 2000 + Math.random() * 1000;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.5; // 只放在上半球
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = 200 + r * Math.cos(phi) * 0.5;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xaaccff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.6 });
  return new THREE.Points(geo, mat);
}
scene.add(buildStarfield());
const moon = createMoon();

// ---------------------------------------------------------------------------
// 核心系統
// ---------------------------------------------------------------------------
const particleSystem = new ParticleSystem(scene, 18000);
const rocketManager = new RocketManager(particleSystem);
const soundManager = new SoundManager();
const fireworkManager = new FireworkManager(particleSystem, rocketManager, soundManager);
const uiManager = new UIManager();
const postProcessing = new PostProcessing(renderer, scene, camera);
particleSystem.setPixelRatio(dpr);

// ---------------------------------------------------------------------------
// 互動:點擊/觸控 -> 射線投射到面向攝影機的發射平面 -> 決定發射座標
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const launchPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z = 0 的平面,永遠面向攝影機
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

function handleInteract(clientX, clientY) {
  soundManager.unlock(); // 第一次互動時才建立 AudioContext,符合瀏覽器政策

  ndc.x = (clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  if (raycaster.ray.intersectPlane(launchPlane, hitPoint)) {
    const x = THREE.MathUtils.clamp(hitPoint.x, -420, 420);
    const z = THREE.MathUtils.clamp((hitPoint.y - 400) * 0.4, -200, 200); // 400 = 視線中心高度 // 用畫面上下決定一點景深
    const mode = uiManager.getMode();
    fireworkManager.launch(x, z, mode);
    uiManager.showLabel(MODE_LABELS[mode]);
  }
}

canvas.addEventListener('click', (e) => handleInteract(e.clientX, e.clientY));
canvas.addEventListener('touchend', (e) => {
  e.preventDefault(); // 擋掉隨後合成的 click,否則手機上一次點擊會發射兩發
  const t = e.changedTouches[0];
  handleInteract(t.clientX, t.clientY);
});

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  moon.resize(camera.aspect);
  renderer.setSize(w, h);
  postProcessing.resize(renderer, w, h);
});

// ---------------------------------------------------------------------------
// Animation Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();

// 慢動作:整個模擬時鐘乘上倍率,爆炸、拖尾、重力、子爆裂會一起變慢(不是掉幀)
const SPEEDS = [1, 0.5, 0.25];
let speedIdx = 0;
let simTime = 0;

// ---------------------------------------------------------------------------
// 爆炸衝擊:鏡頭震動 + 天空瞬間染上煙火顏色
// 只動相機位置與清除色,不增加任何粒子或繪製,所以不耗額外效能。
// 全部用模擬時鐘(simTime)衰減,慢動作時會一起變慢。
// ---------------------------------------------------------------------------
const IMPACT = {
  phoenix:     { shake: 4.5, sky: 0.22, color: '255,150,64' },
  giant:       { shake: 7.0, sky: 0.30, color: '255,217,115' },
  senrin:      { shake: 3.5, sky: 0.20, color: '230,128,204' },
  colorChange: { shake: 3.5, sky: 0.20, color: '140,102,255' },
};
const SHAKE_MAX = 9;   // 連發時的上限,避免畫面晃到暈
const SKY_MAX = 0.38;  // 疊層不透明度上限
let shakeAmp = 0, skyLevel = 0, skyShown = false;
const skyEl = document.getElementById('sky-flash');

fireworkManager.onBurst = (mode) => {
  const imp = IMPACT[mode];
  if (!imp) return;
  shakeAmp = Math.min(SHAKE_MAX, shakeAmp + imp.shake);
  skyLevel = Math.min(SKY_MAX, skyLevel + imp.sky);
  skyEl.style.setProperty('--sky-c', `rgb(${imp.color})`);
  skyShown = true;
};

function updateImpact(simDt, t) {
  shakeAmp *= Math.exp(-simDt * 7);   // 約 0.15 秒衰減到 1/e
  skyLevel *= Math.exp(-simDt * 3.5); // 約 0.3 秒
  // 兩組不同頻率的正弦疊加,比純隨機抖動更像真實的衝擊波
  camera.position.set(
    CAM_BASE.x + shakeAmp * (Math.sin(t * 53) + 0.6 * Math.sin(t * 91 + 1.7)),
    CAM_BASE.y + shakeAmp * (Math.sin(t * 61 + 0.9) + 0.6 * Math.sin(t * 83)),
    CAM_BASE.z
  );
  camera.lookAt(CAM_TARGET);
  if (skyLevel > 0.002) {
    skyEl.style.opacity = skyLevel.toFixed(3);
  } else if (skyShown) { // 淡出完畢:關掉疊層,待機時不產生任何合成成本
    skyEl.style.opacity = '0';
    skyShown = false;
  }
}
const slowBtn = document.getElementById('btnSlow');
slowBtn.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  slowBtn.textContent = 'スロー' + ['', '½', '¼'][speedIdx];
  slowBtn.classList.toggle('active', speedIdx !== 0);
  soundManager.timeScale = 1 / SPEEDS[speedIdx];
});
const fpsEl = document.getElementById('fps');
let fpsAccum = 0, fpsFrames = 0, fpsTimer = 0;
let lowFpsSeconds = 0;

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05); // 避免tab切換回來時dt過大暴衝
  simTime += dt * SPEEDS[speedIdx];
  const elapsed = simTime;
  updateImpact(dt * SPEEDS[speedIdx], simTime);

  moon.update(dt);
  fireworkManager.update(dt * SPEEDS[speedIdx], elapsed);
  particleSystem.setTime(elapsed);

  postProcessing.render();
  moon.render(renderer);

  fpsAccum += dt; fpsFrames++;
  if (fpsAccum >= 0.5) {
    fpsEl.textContent = `FPS: ${Math.round(fpsFrames / fpsAccum)}`;
    // 自動調解析度:連續 2 次(約 1 秒)低於 55fps 就降 0.25,直到 DPR_MIN。只降不升,避免來回震盪。
    const fps = fpsFrames / fpsAccum;
    lowFpsSeconds = fps < 55 ? lowFpsSeconds + 1 : 0;
    if (lowFpsSeconds >= 2 && dpr > DPR_MIN) {
      dpr = Math.max(DPR_MIN, dpr - 0.25);
      postProcessing.setPixelRatio(renderer, dpr, window.innerWidth, window.innerHeight);
      particleSystem.setPixelRatio(dpr);
      lowFpsSeconds = 0;
    }
    fpsAccum = 0; fpsFrames = 0;
  }
}

animate();
