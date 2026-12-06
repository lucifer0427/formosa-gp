import * as THREE from 'three';

export type WeatherMode = 'sunset' | 'night' | 'rain';
export type QualityPreset = 'high' | 'medium' | 'low';

export class EnvironmentManager {
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public ambientLight: THREE.AmbientLight;
  private rainPoints: THREE.Points | null = null;
  private rainPositions: Float32Array | null = null;
  private currentWeather: WeatherMode = 'sunset';

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.hemiLight = new THREE.HemisphereLight(0xffedd5, 0x334155, 0.9);
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.25);
    this.sunLight = new THREE.DirectionalLight(0xffcf99, 2.4);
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
    this.sunLight.shadow.bias = -0.0006;

    this.scene.add(this.hemiLight, this.ambientLight, this.sunLight);
    this.initRainSystem();
  }

  private initRainSystem(): void {
    const count = 1600;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 140;
      positions[i * 3 + 1] = Math.random() * 48;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 0.35,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(geo, mat);
    this.rainPoints.visible = false;
    this.rainPositions = positions;
    this.scene.add(this.rainPoints);
  }

  public applyQuality(preset: QualityPreset): void {
    if (preset === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else if (preset === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    } else {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    }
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
    if (mode === 'sunset') {
      this.scene.background = new THREE.Color(0xf59e72);
      this.scene.fog = new THREE.FogExp2(0xe29578, 0.0014);
      this.sunLight.color.setHex(0xffc98b);
      this.sunLight.intensity = 2.5;
      this.sunLight.position.set(180, 95, 130);
      this.hemiLight.color.setHex(0xffedd5);
      this.hemiLight.groundColor.setHex(0x3f3f46);
      this.hemiLight.intensity = 0.95;
      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.78;
        targets.roadMaterial.metalness = 0.06;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 0.35;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 0.25));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 0.35));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 0.55));
      if (this.rainPoints) this.rainPoints.visible = false;
    } else if (mode === 'night') {
      this.scene.background = new THREE.Color(0x070d1f);
      this.scene.fog = new THREE.FogExp2(0x091026, 0.0022);
      this.sunLight.color.setHex(0x60a5fa);
      this.sunLight.intensity = 0.55;
      this.sunLight.position.set(-120, 140, -100);
      this.hemiLight.color.setHex(0x1e3a8a);
      this.hemiLight.groundColor.setHex(0x0f172a);
      this.hemiLight.intensity = 0.65;
      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.42;
        targets.roadMaterial.metalness = 0.22;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 2.4;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 1.25));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 1.4));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 1.6));
      if (this.rainPoints) this.rainPoints.visible = false;
    } else {
      // Taoyuan Rainy Wet Asphalt mode (reflective wet roads + rain particles)
      this.scene.background = new THREE.Color(0x334155);
      this.scene.fog = new THREE.FogExp2(0x475569, 0.0028);
      this.sunLight.color.setHex(0xcbd5e1);
      this.sunLight.intensity = 1.15;
      this.sunLight.position.set(80, 160, 60);
      this.hemiLight.color.setHex(0x94a3b8);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.85;
      if (targets.roadMaterial) {
        targets.roadMaterial.roughness = 0.16;
        targets.roadMaterial.metalness = 0.42;
      }
      if (targets.lampBulbMaterial) targets.lampBulbMaterial.emissiveIntensity = 1.6;
      targets.windowMaterials?.forEach((m) => (m.emissiveIntensity = 0.85));
      targets.signMaterials?.forEach((m) => (m.emissiveIntensity = 1.0));
      targets.landmarkEmissives?.forEach((m) => (m.emissiveIntensity = 1.1));
      if (this.rainPoints) this.rainPoints.visible = true;
    }
  }

  public update(dt: number, focusPos: THREE.Vector3): void {
    // Keep directional shadow frustum centered around player car
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.target.updateMatrixWorld();
    if (this.currentWeather === 'sunset') {
      this.sunLight.position.set(focusPos.x + 120, 85, focusPos.z + 90);
    } else if (this.currentWeather === 'night') {
      this.sunLight.position.set(focusPos.x - 80, 110, focusPos.z - 80);
    } else {
      this.sunLight.position.set(focusPos.x + 60, 120, focusPos.z + 50);
    }

    if (this.rainPoints && this.rainPoints.visible && this.rainPositions) {
      this.rainPoints.position.set(focusPos.x, 0, focusPos.z);
      const posAttr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainPositions.length; i += 3) {
        this.rainPositions[i + 1] -= 42 * dt;
        if (this.rainPositions[i + 1] < 0) {
          this.rainPositions[i + 1] = 44 + Math.random() * 8;
        }
      }
      posAttr.needsUpdate = true;
    }
  }
}
