import * as THREE from 'three';

// 月亮 + 薄雲:在後處理(Bloom/殘影)之後,用獨立的正交鏡頭疊畫,加色混合,固定在螢幕上像無限遠。
// 只有 4 個 sprite,不佔效能;不經過 Bloom,月亮才不會被炸成一團白光。

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function moonTexture() {
  return canvasTex(512, (g, S) => {
    const cx = S / 2, R = S * 0.17;
    // 外側柔光
    let r = g.createRadialGradient(cx, cx, R * 0.9, cx, cx, S / 2);
    r.addColorStop(0, 'rgba(170,190,225,0.34)');
    r.addColorStop(0.35, 'rgba(120,145,200,0.12)');
    r.addColorStop(1, 'rgba(80,100,160,0)');
    g.fillStyle = r; g.fillRect(0, 0, S, S);
    // 月面
    g.save(); g.beginPath(); g.arc(cx, cx, R, 0, Math.PI * 2); g.clip();
    r = g.createRadialGradient(cx - R * 0.25, cx - R * 0.25, R * 0.1, cx, cx, R);
    r.addColorStop(0, '#f2efe2'); r.addColorStop(0.75, '#dedccc'); r.addColorStop(1, '#bdbcb4');
    g.fillStyle = r; g.fillRect(0, 0, S, S);
    // 月海(暗斑)
    const maria = [[-0.30, -0.15, 0.34, 0.26], [0.18, -0.30, 0.22, 0.18], [0.10, 0.12, 0.30, 0.24], [-0.22, 0.34, 0.18, 0.13], [0.42, 0.18, 0.14, 0.12]];
    for (const [mx, my, rx, ry] of maria) {
      const gr = g.createRadialGradient(cx + mx * R, cx + my * R, 0, cx + mx * R, cx + my * R, rx * R);
      gr.addColorStop(0, 'rgba(120,125,135,0.42)'); gr.addColorStop(1, 'rgba(120,125,135,0)');
      g.save(); g.translate(cx + mx * R, cx + my * R); g.scale(1, ry / rx); g.translate(-(cx + mx * R), -(cx + my * R));
      g.fillStyle = gr; g.fillRect(0, 0, S, S); g.restore();
    }
    g.restore();
  });
}

function cloudTexture() {
  return canvasTex(512, (g, S) => {
    g.clearRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) {
      const x = S * (0.2 + Math.random() * 0.6), y = S * (0.4 + Math.random() * 0.2);
      const rad = S * (0.1 + Math.random() * 0.16);
      const r = g.createRadialGradient(x, y, 0, x, y, rad);
      r.addColorStop(0, 'rgba(150,165,200,0.16)'); r.addColorStop(1, 'rgba(150,165,200,0)');
      g.fillStyle = r; g.fillRect(0, 0, S, S);
    }
  });
}

export function createMoon() {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1); // 高度固定 -1~1,寬度隨長寬比
  const mk = (tex) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    scene.add(sp); return sp;
  };
  const moon = mk(moonTexture());
  const ct = cloudTexture();
  // [y, 寬, 高, 飄移速度(螢幕高度/秒)]
  const defs = [[0.50, 1.5, 0.32, 0.012], [0.66, 1.2, 0.26, -0.008], [0.38, 1.8, 0.34, 0.006]];
  const clouds = defs.map((d, i) => ({ sp: mk(ct), d, x: (i - 1) * 0.7 }));
  for (const c of clouds) c.sp.material.opacity = 0.55;
  let aspect = 1;

  function resize(a) {
    aspect = a;
    cam.left = -a; cam.right = a; cam.updateProjectionMatrix();
    const size = 0.56; // 貼圖邊長;圓盤半徑 = 0.17 * size ≈ 螢幕高度的 4.8%
    moon.scale.set(size, size, 1);
    moon.position.set(-Math.min(a * 0.5, 0.75), 0.6, 0);
    for (const c of clouds) {
      c.sp.scale.set(c.d[1], c.d[2], 1);
      c.sp.position.y = c.d[0];
    }
  }
  resize(window.innerWidth / window.innerHeight);

  return {
    resize,
    update(dt) { // 薄雲緩慢飄移,出畫面就從另一側回來
      for (const c of clouds) {
        c.x += c.d[3] * dt;
        const lim = aspect + c.d[1] * 0.5;
        if (c.x > lim) c.x = -lim; else if (c.x < -lim) c.x = lim;
        c.sp.position.x = c.x;
      }
    },
    render(renderer) {
      renderer.autoClear = false;
      renderer.render(scene, cam);
      renderer.autoClear = true;
    },
  };
}
