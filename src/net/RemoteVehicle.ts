import * as THREE from 'three';
import { buildVehicleModel, type BuiltVehicleModel } from '../vehicle/VehicleModelBuilder';
import { getVehicleSpecById } from '../vehicle/VehicleSpecs';
import type { CollisionMode, PeerProfile, PeerStatePacket } from './MultiplayerManager';

function createOverheadLabelTexture(
  nickname: string,
  plate: string,
  bubble?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 192);

  if (bubble) {
    ctx.fillStyle = 'rgba(250, 204, 21, 0.96)';
    ctx.beginPath();
    ctx.roundRect(46, 8, 420, 66, 18);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bubble, 256, 42);
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.roundRect(96, 92, 320, 82, 14);
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(nickname.slice(0, 12), 256, 118);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.fillText(plate, 256, 154);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pure interpolation helper for smooth remote vehicle motion (unit-testable).
 */
export function interpolatePeerTransform(
  current: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  dt: number,
  responsiveness = 12
): { x: number; y: number; z: number } {
  const alpha = Math.min(1, Math.max(0, dt * responsiveness));
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
    z: current.z + (target.z - current.z) * alpha,
  };
}

export class RemoteVehicle {
  public profile: PeerProfile;
  public model: BuiltVehicleModel;
  public progressScore = 0;
  public targetPos = new THREE.Vector3();
  public targetQuat = new THREE.Quaternion();
  private labelSprite: THREE.Sprite;
  private bubbleTimer = 0;
  private currentBubble: string | undefined;

  constructor(profile: PeerProfile) {
    this.profile = profile;
    const spec = getVehicleSpecById(profile.vehicleId);
    this.model = buildVehicleModel(spec, {
      paintColor: profile.paintColor,
      plateText: profile.plateText,
      streetLegendKit: profile.streetLegendKit,
    });

    const tex = createOverheadLabelTexture(profile.nickname, profile.plateText);
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.labelSprite = new THREE.Sprite(spriteMat);
    this.labelSprite.position.set(0, 3.1, 0);
    this.labelSprite.scale.set(4.6, 1.72, 1);
    this.model.root.add(this.labelSprite);
  }

  public applyState(pkt: PeerStatePacket): void {
    this.targetPos.set(pkt.x, Math.max(0.05, pkt.y - 0.56), pkt.z);
    this.targetQuat.set(pkt.qx, pkt.qy, pkt.qz, pkt.qw);
    this.progressScore = pkt.progressScore;
    this.model.setBraking(pkt.braking);
    for (const p of this.model.frontWheelPivots) {
      p.rotation.y = pkt.steerAngle * 1.1;
    }
  }

  public showQuickChat(msg: string): void {
    this.currentBubble = msg;
    this.bubbleTimer = 3.5;
    this.refreshLabel();
  }

  private refreshLabel(): void {
    const mat = this.labelSprite.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.map = createOverheadLabelTexture(
      this.profile.nickname,
      this.profile.plateText,
      this.currentBubble
    );
    mat.needsUpdate = true;
  }

  public update(
    dt: number,
    localPlayerPos: THREE.Vector3,
    collisionMode: CollisionMode,
    onElasticPush?: (dx: number, dz: number) => void
  ): void {
    const next = interpolatePeerTransform(
      this.model.root.position,
      this.targetPos,
      dt,
      12
    );
    this.model.root.position.set(next.x, next.y, next.z);
    this.model.root.quaternion.slerp(this.targetQuat, Math.min(1, dt * 12));

    if (this.bubbleTimer > 0) {
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) {
        this.currentBubble = undefined;
        this.refreshLabel();
      }
    }

    // Ghosting transparency vs. light elastic repulsion when close to player
    const dx = localPlayerPos.x - this.model.root.position.x;
    const dz = localPlayerPos.z - this.model.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (collisionMode === 'ghost') {
      this.model.setGhostOpacity(dist < 5.2 ? 0.42 : 1.0);
    } else {
      this.model.setGhostOpacity(1.0);
      if (dist > 0.1 && dist < 3.0 && onElasticPush) {
        onElasticPush(dx / dist, dz / dist);
      }
    }
  }
}
