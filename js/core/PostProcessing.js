import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/**
 * three.js 內建 UnrealBloomPass 的模糊核 sigma 等於核半徑,等於只取高斯曲線 ±1σ,
 * 邊緣還有約 60% 強度就被硬切掉。遇到極亮的光點(疊加的火星)會被糊成「方塊」。
 * 這裡把 sigma 改成 半徑/3(取到 ±3σ),輪廓就會是圓的。
 */
class SmoothBloomPass extends UnrealBloomPass {
  getSeperableBlurMaterial(kernelRadius) {
    const material = super.getSeperableBlurMaterial(kernelRadius);
    const sigma = kernelRadius / 3;
    const coefficients = [];
    for (let i = 0; i < kernelRadius; i++) {
      coefficients.push(0.39894 * Math.exp(-0.5 * i * i / (sigma * sigma)) / sigma);
    }
    material.uniforms.gaussianCoefficients.value = coefficients;
    return material;
  }
}

/**
 * PostProcessing
 *
 * 只負責「畫面後製」,不知道場景裡有什麼東西。
 * Renderer 本身只負責畫面輸出,色調映射(ACESFilmic)與曝光設在 renderer 上,
 * 這裡專注在多重 Pass 的組合與 resize。
 */
export class PostProcessing {
  constructor(renderer, scene, camera) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloomPass = new SmoothBloomPass(
      new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), // 半解析度算bloom,省很多
      1.6,   // strength
      0.8,   // radius
      0.14   // threshold
    );
    this.composer.addPass(this.bloomPass);

    this.afterimagePass = new AfterimagePass(0.85);
    this.composer.addPass(this.afterimagePass);

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaaPass);
    this._updateFXAAResolution(renderer);
  }

  _updateFXAAResolution(renderer) {
    const pr = renderer.getPixelRatio();
    this.fxaaPass.material.uniforms['resolution'].value.set(
      1 / (window.innerWidth * pr),
      1 / (window.innerHeight * pr)
    );
  }

  setPixelRatio(renderer, r, w, h) {
    renderer.setPixelRatio(r);
    this.composer.setPixelRatio(r);
    this.resize(renderer, w, h);
  }

  resize(renderer, w, h) {
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w / 2, h / 2);
    this._updateFXAAResolution(renderer);
  }

  render() {
    this.composer.render();
  }
}
