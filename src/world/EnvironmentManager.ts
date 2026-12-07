import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';

export type WeatherMode = 'day' | 'sunset' | 'night' | 'rain';
export type QualityPreset = 'high' | 'medium' | 'low';

export class EnvironmentManager {
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public ambientLight: THREE.AmbientLight;

  private sky: Sky;
  private nightDome: THREE.Mesh;
  private skylineRing: THREE.InstancedMesh;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  private rainLines: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;
  private currentWeather: WeatherMode = 'sunset';

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    // 1. Default IBL intensity (lazy-compiled only on medium/high quality presets)
    this.scene.environmentIntensity = 0.85;

    // 2. Physical Preetham Atmospheric Sky (used for Sunset)
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.scene.add(this.sky);

    // 3. Multi-mode Sky Dome (Daytime Clouds / Starry Night / Rainy Overcast)
    this.nightDome = this.createNightSkyDome();
    this.nightDome.visible = false;
    this.scene.add(this.nightDome);

    // 4. Distant Taoyuan Basin Skyline Silhouette Ring (eliminates empty horizon)
    this.skylineRing = this.createFarSkylineRing();
    this.scene.add(this.skylineRing);

    // 5. Lights & Shadows
    this.hemiLight = new THREE.HemisphereLight(0xffedd5, 0x334155, 0.9);
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.22);
    this.sunLight = new THREE.DirectionalLight(0xffcf99, 2.5);
    this.sunLight.position.set(160, 110, 120);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;

    this.scene.add(this.hemiLight, this.ambientLight, this.sunLight);
    this.initRainSystem();
  }

  private ensureEnvironmentMap(): THREE.Texture {
    if (!this.envTarget) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const roomEnv = new RoomEnvironment();
      this.envTarget = pmrem.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      pmrem.dispose();
    }
    return this.envTarget.texture;
  }

  private createNightSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(2800, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(0x142142) },
        uZenith: { value: new THREE.Color(0x040712) },
        uStars: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vWorldPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform float uStars;
        varying vec3 vWorldPos;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        void main() {
          vec3 dir = normalize(vWorldPos + vec3(1e-5));
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(max(0.0001, h), 0.55));
          if (uStars > 0.5) {
            vec2 starGrid = floor(dir.xz * 260.0 / (dir.y + 0.35));
            float s = hash(starGrid);
            if (s > 0.9965 && h > 0.18) {
              col += vec3(0.85, 0.9, 1.0) * smoothstep(0.18, 0.5, h);
            }
          } else if (uStars < -0.5) {
            float cloud = 0.5 + 0.5 * sin(dir.x * 7.5 + dir.z * 5.2) * cos(dir.z * 9.0 - dir.x * 4.5);
            float wisps = smoothstep(0.55, 0.92, cloud) * smoothstep(0.06, 0.45, h);
            col = mix(col, vec3(0.92, 0.96, 1.0), wisps * 0.28);
          } else {
            float cloud = sin(dir.x * 9.0 + dir.z * 6.0) * cos(dir.z * 11.0 - dir.x * 5.0);
            col += vec3(0.035, 0.04, 0.05) * cloud * smoothstep(0.05, 0.55, h);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
  }

  private createFarSkylineRing(): THREE.InstancedMesh {
    const count = 96;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.95,
      metalness: 0.05,
    });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const radius = 1080 + (i % 3) * 90;
      const h = 55 + ((i * 37) % 110);
      const w = 38 + ((i * 19) % 45);
      dummy.position.set(Math.cos(ang) * radius, h * 0.45, Math.sin(ang) * radius);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(w, h, 36);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    return inst;
  }

  private initRainSystem(): void {
    const count = 1400;
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 120;
      const y = Math.random() * 44;
      const z = (Math.random() - 0.5) * 120;
      // Start of rain streak
      positions[i * 6] = x;
      positions[i * 6 + 1] = y;
      positions[i * 6 + 2] = z;
      // End of rain streak (slightly slanted)
      positions[i * 6 + 3] = x + 0.14;
      positions[i * 6 + 4] = y - 1.55;
      positions[i * 6 + 5] = z + 0.1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.visible = false;
    this.rainPositions = positions;
    this.scene.add(this.rainLines);
  }

  public setSkylineVisible(visible: boolean): void {
    this.skylineRing.visible = visible;
  }

  public applyQuality(preset: QualityPreset): void {
    this.skylineRing.visible = preset !== 'low';
    if (preset === 'high') {
      this.scene.environment = this.ensureEnvironmentMap();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else if (preset === 'medium') {
      this.scene.environment = this.ensureEnvironmentMap();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else {
      this.scene.environment = null;
      this.renderer.setPixelRatio(0.75);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    }
  }

  private configurePhysicalSky(elevationDeg: number, azimuthDeg: number, turbidity: number, rayleigh: number): void {
    const uniforms = this.sky.material.uniforms;
    uniforms['turbidity'].value = turbidity;
    uniforms['rayleigh'].value = rayleigh;
    uniforms['mieCoefficient'].value = 0.005;
    uniforms['mieDirectionalG'].value = 0.82;

    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    const sunVec = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sunVec);
  }

  public applyWeather(
    mode: WeatherMode,
    targets: {
      roadMaterial?: THREE.MeshStandardMaterial;
      windowMaterials?: THREE.MeshStandardMaterial[];
      signMaterials?: THREE.MeshStandardMaterial[];
      lampBulbMaterial?: THREE.MeshStandardMaterial;
      landmarkEmissives?: THREE.MeshStandardMaterial[];
    }
  ): void {
    this.currentWeather = mode;
    const skylineMat = this.skylineRing.material as THREE.MeshStandardMaterial;
    const domeMat = this.nightDome.material as THREE.ShaderMaterial;

    if (mode === 'day') {
      this.sky.visible = true;
      this.nightDome.visible = false;
      this.configurePhysicalSky(36.0, 145, 2.4, 1.45);
      this.scene.background = null;
      this.scene.fog = new THREE.FogExp2(0xc7dcf2, 0.00055);
      this.scene.environmentIntensity = 0.95;

      this.sunLight.color.setHex(0xfffbeb);
      this.sunLight.intensity = 2.45;
      this.hemiLight.color.setHex(0xe0f2fe);
      this.hemiLight.groundColor.setHex(0x475569);
      this.hemiLight.intensity = 0.88;
      skylineMat.color.setHex(0x64748b);

      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.78;
        targets.roadMaterial.metalness = 0.05;
        targets.roadMaterial.envMapIntensity = 0.65;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 0.08;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 0.05));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 0.12));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 0.2));
      if (this.rainLines) this.rainLines.visible = false;
    } else if (mode === 'sunset') {
      this.sky.visible = true;
      this.nightDome.visible = false;
      this.configurePhysicalSky(4.2, 340, 8.5, 3.2);
      this.scene.background = null;
      this.scene.fog = new THREE.FogExp2(0xd99b78, 0.00085);
      this.scene.environmentIntensity = 0.82;

      this.sunLight.color.setHex(0xffcb8c);
      this.sunLight.intensity = 2.05;
      this.hemiLight.color.setHex(0xffedd5);
      this.hemiLight.groundColor.setHex(0x334155);
      this.hemiLight.intensity = 0.78;
      skylineMat.color.setHex(0x475569);

      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.72;
        targets.roadMaterial.metalness = 0.08;
        targets.roadMaterial.envMapIntensity = 0.75;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 0.35;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 0.25));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 0.45));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 0.65));
      if (this.rainLines) this.rainLines.visible = false;
    } else if (mode === 'night') {
      this.sky.visible = false;
      this.nightDome.visible = true;
      domeMat.uniforms.uHorizon.value.setHex(0x142142);
      domeMat.uniforms.uZenith.value.setHex(0x040712);
      domeMat.uniforms.uStars.value = 1.0;

      this.scene.background = new THREE.Color(0x060b19);
      this.scene.fog = new THREE.FogExp2(0x0a1328, 0.00145);
      this.scene.environmentIntensity = 0.52;

      this.sunLight.color.setHex(0x60a5fa);
      this.sunLight.intensity = 0.62;
      this.hemiLight.color.setHex(0x1e3a8a);
      this.hemiLight.groundColor.setHex(0x090d16);
      this.hemiLight.intensity = 0.62;
      skylineMat.color.setHex(0x0f172a);

      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.36;
        targets.roadMaterial.metalness = 0.26;
        targets.roadMaterial.envMapIntensity = 1.25;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 2.8;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 1.25));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 1.75));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 1.75));
      if (this.rainLines) this.rainLines.visible = false;
    } else {
      // Taoyuan Rainy Wet Asphalt mode (moody overcast sky dome, glossy reflective puddles, rain streaks)
      this.sky.visible = false;
      this.nightDome.visible = true;
      domeMat.uniforms.uHorizon.value.setHex(0x4b5c70);
      domeMat.uniforms.uZenith.value.setHex(0x1d2838);
      domeMat.uniforms.uStars.value = 0.0;

      this.scene.background = new THREE.Color(0x283545);
      this.scene.fog = new THREE.FogExp2(0x3a4859, 0.00165);
      this.scene.environmentIntensity = 0.72;

      this.sunLight.color.setHex(0xcbd5e1);
      this.sunLight.intensity = 1.05;
      this.hemiLight.color.setHex(0x94a3b8);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.68;
      skylineMat.color.setHex(0x273446);

      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.14;
        targets.roadMaterial.metalness = 0.42;
        targets.roadMaterial.envMapIntensity = 1.55;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 1.9;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 0.85));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 1.35));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 1.35));
      if (this.rainLines) this.rainLines.visible = true;
    }
  }

  public update(dt: number, focusPos: THREE.Vector3): void {
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.target.updateMatrixWorld();
    this.nightDome.position.copy(focusPos);

    if (this.currentWeather === 'day') {
      this.sunLight.position.set(focusPos.x + 110, 145, focusPos.z + 90);
    } else if (this.currentWeather === 'sunset') {
      this.sunLight.position.set(focusPos.x - 130, 65, focusPos.z - 110);
    } else if (this.currentWeather === 'night') {
      this.sunLight.position.set(focusPos.x - 80, 110, focusPos.z - 80);
    } else {
      this.sunLight.position.set(focusPos.x + 60, 125, focusPos.z + 50);
    }

    if (this.rainLines && this.rainLines.visible && this.rainPositions) {
      this.rainLines.position.set(focusPos.x, 0, focusPos.z);
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainPositions.length; i += 6) {
        this.rainPositions[i + 1] -= 48 * dt;
        this.rainPositions[i + 4] -= 48 * dt;
        if (this.rainPositions[i + 1] < 0) {
          const ny = 42 + Math.random() * 8;
          this.rainPositions[i + 1] = ny;
          this.rainPositions[i + 4] = ny - 1.55;
        }
      }
      posAttr.needsUpdate = true;
    }
  }
}
