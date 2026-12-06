import { joinRoom, type Room } from 'trystero/torrent';
import type { GameMode } from '../game/RaceManager';
import type { TrackId } from '../map/types';
import type { WeatherMode } from '../world/EnvironmentManager';

export type CollisionMode = 'ghost' | 'elastic';

export interface PeerProfile {
  peerId: string;
  nickname: string;
  vehicleId: string;
  paintColor: string;
  plateText: string;
  streetLegendKit: 'taxi' | 'keitruck';
  isHost: boolean;
}

export interface PeerStatePacket {
  peerId: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speedKmh: number;
  steerAngle: number;
  braking: boolean;
  isDrifting: boolean;
  progressScore: number;
  ts: number;
}

export interface RoomSettingsPacket {
  trackId: TrackId;
  gameMode: GameMode;
  weather: WeatherMode;
  collisionMode: CollisionMode;
  startRaceAt?: number;
}

export interface QuickChatPacket {
  peerId: string;
  nickname: string;
  message: string;
  horn?: boolean;
  ts: number;
}

export interface MultiplayerCallbacks {
  onPeersChanged: (peers: PeerProfile[]) => void;
  onPeerState: (packet: PeerStatePacket) => void;
  onRoomSettings: (settings: RoomSettingsPacket) => void;
  onQuickChat: (chat: QuickChatPacket) => void;
  onStatusChanged: (status: string, roomCode: string | null) => void;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function serializeStatePacket(pkt: PeerStatePacket): number[] {
  return [
    Number(pkt.x.toFixed(2)),
    Number(pkt.y.toFixed(2)),
    Number(pkt.z.toFixed(2)),
    Number(pkt.qx.toFixed(4)),
    Number(pkt.qy.toFixed(4)),
    Number(pkt.qz.toFixed(4)),
    Number(pkt.qw.toFixed(4)),
    Math.round(pkt.speedKmh),
    Number(pkt.steerAngle.toFixed(3)),
    pkt.braking ? 1 : 0,
    pkt.isDrifting ? 1 : 0,
    Math.round(pkt.progressScore),
    pkt.ts,
  ];
}

export function deserializeStatePacket(
  peerId: string,
  arr: number[]
): PeerStatePacket {
  return {
    peerId,
    x: arr[0] ?? 0,
    y: arr[1] ?? 0,
    z: arr[2] ?? 0,
    qx: arr[3] ?? 0,
    qy: arr[4] ?? 0,
    qz: arr[5] ?? 0,
    qw: arr[6] ?? 1,
    speedKmh: arr[7] ?? 0,
    steerAngle: arr[8] ?? 0,
    braking: arr[9] === 1,
    isDrifting: arr[10] === 1,
    progressScore: arr[11] ?? 0,
    ts: arr[12] ?? Date.now(),
  };
}

/**
 * Pure frontend P2P Multiplayer Manager (100% static GitHub Pages compatible):
 * - Production: WebRTC P2P serverless signaling via `trystero/torrent` (MIT).
 * - Local/E2E mode (`?transport=local` or fallback): `BroadcastChannel` multi-tab sync.
 */
export class MultiplayerManager {
  public readonly localPeerId: string;
  public roomCode: string | null = null;
  public isHost = false;
  public collisionMode: CollisionMode = 'ghost';

  private room: Room | null = null;
  private localChannel: BroadcastChannel | null = null;
  private peers = new Map<string, PeerProfile>();
  private localProfile: PeerProfile;
  private callbacks: MultiplayerCallbacks;

  private sendProfileFn: ((data: PeerProfile) => void) | null = null;
  private sendStateFn: ((data: number[]) => void) | null = null;
  private sendSettingsFn: ((data: RoomSettingsPacket) => void) | null = null;
  private sendChatFn: ((data: QuickChatPacket) => void) | null = null;
  private stateSendAcc = 0;

  constructor(initialProfile: Omit<PeerProfile, 'peerId' | 'isHost'>, callbacks: MultiplayerCallbacks) {
    this.localPeerId = `p-${Math.random().toString(36).slice(2, 9)}`;
    this.localProfile = {
      ...initialProfile,
      peerId: this.localPeerId,
      isHost: false,
    };
    this.callbacks = callbacks;
  }

  public updateLocalProfile(patch: Partial<Omit<PeerProfile, 'peerId' | 'isHost'>>): void {
    this.localProfile = { ...this.localProfile, ...patch };
    if (this.roomCode) {
      this.broadcastProfile();
    }
  }

  public getPeers(): PeerProfile[] {
    return Array.from(this.peers.values());
  }

  public isConnected(): boolean {
    return this.roomCode !== null;
  }

  public join(
    rawRoomCode: string,
    asHost: boolean,
    forceLocalTransport = false
  ): string {
    this.leave();
    const code = rawRoomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || generateRoomCode();
    this.roomCode = code;
    this.isHost = asHost;
    this.localProfile.isHost = asHost;
    this.peers.clear();

    const useLocal =
      forceLocalTransport ||
      (typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('transport') === 'local');

    if (useLocal && typeof BroadcastChannel !== 'undefined') {
      this.setupLocalBroadcastTransport(code);
    } else {
      this.setupWebRtcTransport(code);
    }

    this.callbacks.onStatusChanged(
      useLocal ? `本機多人房 ${code} 已連線` : `WebRTC P2P 房間 ${code} 已連線`,
      code
    );
    return code;
  }

  private setupLocalBroadcastTransport(code: string): void {
    const ch = new BroadcastChannel(`formosa-gp-room-${code}`);
    this.localChannel = ch;

    ch.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as { type: string; senderId: string; payload: unknown };
      if (!msg || msg.senderId === this.localPeerId) return;
      if (msg.type === 'profile') {
        const prof = msg.payload as PeerProfile;
        const isNew = !this.peers.has(prof.peerId);
        this.peers.set(prof.peerId, prof);
        this.callbacks.onPeersChanged(this.getPeers());
        if (isNew) this.broadcastProfile();
      } else if (msg.type === 'leave') {
        this.peers.delete(msg.senderId);
        this.callbacks.onPeersChanged(this.getPeers());
      } else if (msg.type === 'state') {
        this.callbacks.onPeerState(
          deserializeStatePacket(msg.senderId, msg.payload as number[])
        );
      } else if (msg.type === 'settings') {
        const s = msg.payload as RoomSettingsPacket;
        this.collisionMode = s.collisionMode;
        this.callbacks.onRoomSettings(s);
      } else if (msg.type === 'chat') {
        this.callbacks.onQuickChat(msg.payload as QuickChatPacket);
      }
    };

    this.sendProfileFn = (data) =>
      ch.postMessage({ type: 'profile', senderId: this.localPeerId, payload: data });
    this.sendStateFn = (data) =>
      ch.postMessage({ type: 'state', senderId: this.localPeerId, payload: data });
    this.sendSettingsFn = (data) =>
      ch.postMessage({ type: 'settings', senderId: this.localPeerId, payload: data });
    this.sendChatFn = (data) =>
      ch.postMessage({ type: 'chat', senderId: this.localPeerId, payload: data });

    this.broadcastProfile();
  }

  private setupWebRtcTransport(code: string): void {
    try {
      const room = joinRoom({ appId: 'formosa-gp-bade-v1' }, `room-${code}`);
      this.room = room;

      const [sendProf, getProf] = room.makeAction<string>('profile');
      const [sendState, getState] = room.makeAction<number[]>('state');
      const [sendSettings, getSettings] = room.makeAction<string>('settings');
      const [sendChat, getChat] = room.makeAction<string>('chat');

      this.sendProfileFn = (d) => sendProf(JSON.stringify(d));
      this.sendStateFn = (d) => sendState(d);
      this.sendSettingsFn = (d) => sendSettings(JSON.stringify(d));
      this.sendChatFn = (d) => sendChat(JSON.stringify(d));

      room.onPeerJoin(() => {
        this.broadcastProfile();
      });

      room.onPeerLeave((peerId) => {
        for (const [k, v] of this.peers.entries()) {
          if (k === peerId || v.peerId === peerId) this.peers.delete(k);
        }
        this.callbacks.onPeersChanged(this.getPeers());
      });

      getProf((raw, peerId) => {
        const prof = JSON.parse(raw) as PeerProfile;
        const normalized: PeerProfile = { ...prof, peerId };
        this.peers.set(peerId, normalized);
        this.callbacks.onPeersChanged(this.getPeers());
      });

      getState((arr, peerId) => {
        this.callbacks.onPeerState(deserializeStatePacket(peerId, arr));
      });

      getSettings((raw) => {
        const settings = JSON.parse(raw) as RoomSettingsPacket;
        this.collisionMode = settings.collisionMode;
        this.callbacks.onRoomSettings(settings);
      });

      getChat((raw) => {
        const chat = JSON.parse(raw) as QuickChatPacket;
        this.callbacks.onQuickChat(chat);
      });
    } catch {
      // Fallback gracefully to BroadcastChannel if WebRTC is unavailable
      if (typeof BroadcastChannel !== 'undefined') {
        this.setupLocalBroadcastTransport(code);
      }
    }
  }

  public broadcastProfile(): void {
    this.sendProfileFn?.(this.localProfile);
  }

  public broadcastRoomSettings(settings: RoomSettingsPacket): void {
    this.collisionMode = settings.collisionMode;
    this.sendSettingsFn?.(settings);
  }

  public sendQuickChat(message: string, horn = false): void {
    const pkt: QuickChatPacket = {
      peerId: this.localPeerId,
      nickname: this.localProfile.nickname,
      message,
      horn,
      ts: Date.now(),
    };
    this.sendChatFn?.(pkt);
  }

  public tickSendState(dt: number, packet: Omit<PeerStatePacket, 'peerId' | 'ts'>): void {
    if (!this.roomCode || !this.sendStateFn) return;
    this.stateSendAcc += dt;
    if (this.stateSendAcc < 0.05) return; // 20 Hz network sync
    this.stateSendAcc = 0;

    const encoded = serializeStatePacket({
      ...packet,
      peerId: this.localPeerId,
      ts: Date.now(),
    });
    this.sendStateFn(encoded);
  }

  public leave(): void {
    if (this.localChannel) {
      this.localChannel.postMessage({
        type: 'leave',
        senderId: this.localPeerId,
        payload: null,
      });
      this.localChannel.close();
      this.localChannel = null;
    }
    if (this.room) {
      this.room.leave();
      this.room = null;
    }
    this.peers.clear();
    this.roomCode = null;
    this.sendProfileFn = null;
    this.sendStateFn = null;
    this.sendSettingsFn = null;
    this.sendChatFn = null;
    this.callbacks.onPeersChanged([]);
    this.callbacks.onStatusChanged('單機離線', null);
  }
}
