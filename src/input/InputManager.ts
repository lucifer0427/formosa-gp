import type { VehicleInputState } from '../vehicle/VehicleController';

export interface ActionCallbacks {
  onCycleCamera: () => void;
  onHorn: () => void;
  onQuickChat: (index: number) => void;
  onToggleMenu: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private resetPending = false;
  private touchState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    handbrake: false,
    nitro: false,
  };

  constructor(private callbacks: ActionCallbacks) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keys.clear());
  }

  private isTypingInInput(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement | null)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingInInput(e)) return;
    const code = e.code;
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
    ) {
      e.preventDefault();
    }
    if (!this.keys.has(code)) {
      if (code === 'KeyR') this.resetPending = true;
      if (code === 'KeyC') this.callbacks.onCycleCamera();
      if (code === 'KeyH') this.callbacks.onHorn();
      if (code === 'Escape') this.callbacks.onToggleMenu();
      if (code === 'Digit1') this.callbacks.onQuickChat(0);
      if (code === 'Digit2') this.callbacks.onQuickChat(1);
      if (code === 'Digit3') this.callbacks.onQuickChat(2);
      if (code === 'Digit4') this.callbacks.onQuickChat(3);
    }
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public bindTouchButton(
    el: HTMLElement | null,
    control: keyof InputManager['touchState']
  ): void {
    if (!el) return;
    const set = (v: boolean) => {
      this.touchState[control] = v;
      el.classList.toggle('active', v);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      set(true);
    });
    el.addEventListener('pointerup', () => set(false));
    el.addEventListener('pointercancel', () => set(false));
    el.addEventListener('pointerleave', () => set(false));
  }

  public sample(): VehicleInputState {
    let throttle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchState.throttle
        ? 1
        : 0;
    let brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchState.brake
        ? 1
        : 0;
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchState.left) {
      steer += 1;
    }
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchState.right) {
      steer -= 1;
    }
    let handbrake = this.keys.has('Space') || this.touchState.handbrake;
    let nitro =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchState.nitro;

    // Poll standard Gamepad API (Xbox / PlayStation controllers)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      const axisX = pad.axes[0] ?? 0;
      if (Math.abs(axisX) > 0.12) steer = -axisX;
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.08) throttle = Math.max(throttle, rt);
      if (lt > 0.08) brake = Math.max(brake, lt);
      if (pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) handbrake = true;
      if (pad.buttons[2]?.pressed || pad.buttons[3]?.pressed) nitro = true;
    }

    const reset = this.resetPending;
    this.resetPending = false;
    return { throttle, brake, steer, handbrake, nitro, reset };
  }
}
