import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { QualityPreset, WeatherMode } from './EnvironmentManager';

const SpeedSenseShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedFactor: { value: 0.0 },
    uNitro: { value: 0.0 },
    uRain: { value: 0.0 },
    uTime: { value: 0.0 },
    uWarmth: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedFactor;
    uniform float uNitro;
    uniform float uRain;
    uniform float uTime;
    uniform float uWarmth;
    varying vec2 vUv;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 center = vec2(0.5, 0.5);
      vec2 toCenter = vUv - center;
      float dist = length(toCenter) + 1e-5;
      vec2 dir = toCenter / dist;

      // Edge-only mask so center road & car stay razor sharp
      float edgeMask = smoothstep(0.24, 0.72, dist);
      float boost = clamp(uSpeedFactor * 0.65 + uNitro * 0.85, 0.0, 1.4);

      // Rain mode outer-lens scrolling water droplet refraction (edges only)
      vec2 sampleUv = vUv;
      if (uRain > 0.05) {
        vec2 gridUv = vUv * vec2(18.0, 11.0);
        gridUv.y += uTime * 2.4;
        vec2 cellId = floor(gridUv);
        vec2 cellF = fract(gridUv) - 0.5;
        float rnd = hash21(cellId);
        float dropTime = fract(rnd + uTime * 0.18);
        float dropMask = smoothstep(0.24, 0.04, length(cellF + vec2(0.0, (dropTime - 0.5) * 0.35)));
        float edgeRain = smoothstep(0.32, 0.68, dist) * step(0.68, rnd);
        sampleUv += cellF * dropMask * edgeRain * 0.022 * uRain;
      }

      // 5-tap inward radial motion blur + subtle high-speed RGB chromatic aberration
      float blurScale = edgeMask * boost * 0.024;
      float chromaFactor = max(0.0, boost - 0.32);
      float chromaScale = edgeMask * chromaFactor * 0.0024;

      vec3 colR = texture2D(tDiffuse, clamp(sampleUv + dir * chromaScale, 0.001, 0.999)).rgb;
      vec3 colB = texture2D(tDiffuse, clamp(sampleUv - dir * chromaScale, 0.001, 0.999)).rgb;
      vec3 colC = texture2D(tDiffuse, clamp(sampleUv, 0.001, 0.999)).rgb;

      vec3 accum = vec3(colR.r, colC.g, colB.b);
      if (blurScale > 0.0005) {
        vec3 blurAcc = accum;
        for (int i = 1; i <= 4; i++) {
          float fi = float(i) / 4.0;
          vec2 bUv = clamp(sampleUv - dir * blurScale * fi, 0.001, 0.999);
          blurAcc += texture2D(tDiffuse, bUv).rgb;
        }
        accum = mix(accum, blurAcc / 5.0, clamp(boost * 0.72, 0.0, 0.78));
      }

      // GT / Forza inspired cinematic split-tone grading (warm highlights / cool shadows)
      float lum = dot(accum, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = mix(vec3(0.92, 0.96, 1.06), vec3(0.86, 0.92, 1.08), step(0.0, -uWarmth));
      vec3 highTint = mix(vec3(1.01, 1.02, 1.03), vec3(1.05, 1.0, 0.94), clamp(uWarmth * 0.5 + 0.5, 0.0, 1.0));
      accum *= mix(shadowTint, highTint, smoothstep(0.15, 0.85, lum));

      // Gentle motorsport vignette (tightens slightly with Nitro)
      float vig = smoothstep(0.98, 0.28, dist * (0.88 + uNitro * 0.16));
      accum *= mix(1.0, vig, 0.28 + boost * 0.18);

      gl_FragColor = vec4(max(vec3(0.0), accum), 1.0);
    }
  `,
};

export class PostProcessingPipeline {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private speedPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;
  private quality: QualityPreset = 'high';

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera
  ) {}

  private ensureComposer(): void {
    if (this.composer) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);

    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.renderer.capabilities.isWebGL2 ? 4 : 0,
    });

    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.24, 0.26, 1.42);
    this.speedPass = new ShaderPass(SpeedSenseShader);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.speedPass);
    this.composer.addPass(this.outputPass);
  }

  public setQuality(preset: QualityPreset): void {
    this.quality = preset;
    if (preset === 'low') {
      return;
    }
    this.ensureComposer();
    if (!this.composer || !this.bloomPass || !this.speedPass) return;

    if (preset === 'high') {
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.24;
      this.speedPass.enabled = true;
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    } else {
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.15;
      this.speedPass.enabled = true;
      this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    }
  }

  public setSize(width: number, height: number): void {
    if (!this.composer || !this.bloomPass) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  public render(params: {
    speedKmh: number;
    nitroActive: boolean;
    weather: WeatherMode;
    elapsedSec: number;
  }): void {
    if (this.quality === 'low') {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.ensureComposer();
    if (!this.composer || !this.speedPass) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const speedNorm = Math.max(0, Math.min(1, (params.speedKmh - 85) / 185));
    const u = this.speedPass.uniforms;
    u.uSpeedFactor.value = speedNorm;
    u.uNitro.value = params.nitroActive ? 1.0 : 0.0;
    u.uRain.value = params.weather === 'rain' ? 1.0 : 0.0;
    u.uTime.value = params.elapsedSec;
    u.uWarmth.value =
      params.weather === 'sunset'
        ? 0.85
        : params.weather === 'day'
        ? 0.22
        : params.weather === 'night'
        ? -0.75
        : -0.25;

    this.composer.render();
  }

  public dispose(): void {
    this.composer?.dispose();
  }
}
