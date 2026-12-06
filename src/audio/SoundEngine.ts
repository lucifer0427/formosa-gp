import type { EngineSoundProfile } from '../vehicle/VehicleSpecs';

/**
 * 100% original procedural Web Audio synthesizer:
 * - Distinct engine profiles (high-revving FWD 2-stage surge, inline4, inline6, flat6, EV whine)
 * - Tire screech bandpass noise during drifting
 * - Dual-tone Taiwanese car horn (H key)
 * - Speed camera shutter snap & countdown beeps
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private muted = false;
  private profile: EngineSoundProfile = 'highrev-fwd';

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.28;
    this.masterGain.connect(this.ctx.destination);

    // Engine synth chain
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 600;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.oscPrimary = this.ctx.createOscillator();
    this.oscPrimary.type = 'sawtooth';
    this.oscPrimary.frequency.value = 70;

    this.oscHarmonic = this.ctx.createOscillator();
    this.oscHarmonic.type = 'triangle';
    this.oscHarmonic.frequency.value = 140;

    this.oscPrimary.connect(this.engineFilter);
    this.oscHarmonic.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.oscPrimary.start();
    this.oscHarmonic.start();

    // Tire screech noise generator
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const screechFilter = this.ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1850;
    screechFilter.Q.value = 4.5;

    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;

    noise.connect(screechFilter);
    screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.masterGain);
    noise.start();
  }

  public setProfile(profile: EngineSoundProfile): void {
    this.profile = profile;
    if (!this.oscPrimary || !this.oscHarmonic) return;
    if (profile === 'ev') {
      this.oscPrimary.type = 'sine';
      this.oscHarmonic.type = 'triangle';
    } else if (profile === 'inline6' || profile === 'flat6') {
      this.oscPrimary.type = 'sawtooth';
      this.oscHarmonic.type = 'sawtooth';
    } else {
      this.oscPrimary.type = 'sawtooth';
      this.oscHarmonic.type = 'square';
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateEngine(
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    active: boolean,
    isNitro = false
  ): void {
    if (!this.ctx || !this.oscPrimary || !this.oscHarmonic || !this.engineGain || !this.engineFilter || !this.screechGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpmNorm = Math.max(0, Math.min(1, (rpm - 1000) / 7500));
    let baseFreq = 58 + rpmNorm * 180;
    let harmonicRatio = 2.0;

    if (this.profile === 'ev') {
      baseFreq = 180 + rpmNorm * 680;
      harmonicRatio = 1.5;
    } else if (this.profile === 'highrev-fwd') {
      // Iconic two-stage high-RPM surge above 5800 RPM
      const highCamBoost = rpm > 5800 ? 1.25 : 1.0;
      baseFreq = (65 + rpmNorm * 220) * highCamBoost;
      harmonicRatio = rpm > 5800 ? 2.5 : 2.0;
    } else if (this.profile === 'inline6') {
      baseFreq = 52 + rpmNorm * 165;
      harmonicRatio = 1.5;
    } else if (this.profile === 'flat6') {
      baseFreq = 60 + rpmNorm * 210;
      harmonicRatio = 1.75;
    }

    if (isNitro) {
      baseFreq *= 1.18;
    }

    this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.oscHarmonic.frequency.setTargetAtTime(baseFreq * harmonicRatio, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(
      380 + rpmNorm * 1900 + throttle * 650 + (isNitro ? 900 : 0),
      now,
      0.05
    );
    this.engineGain.gain.setTargetAtTime(
      (this.profile === 'ev' ? 0.14 : 0.22) + throttle * 0.14 + (isNitro ? 0.08 : 0),
      now,
      0.05
    );
    this.screechGain.gain.setTargetAtTime(isDrifting ? 0.18 : 0, now, 0.06);
  }

  public playBackfirePop(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Classic dual-tone Taiwan car horn (420 Hz + 510 Hz)
    for (const freq of [420, 510]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
      gain.gain.setValueAtTime(0.22, now + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.34);
    }
  }

  public playCameraFlash(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.12);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = isGo ? 880 : 440;
    gain.gain.setValueAtTime(0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.35 : 0.18));
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.36 : 0.2));
  }
}
