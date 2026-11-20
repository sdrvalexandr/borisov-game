import type { InputAction } from './types';

interface PointerStart {
  id: number;
  x: number;
  y: number;
}

export class InputController {
  private enabled = false;
  private callback: ((action: InputAction) => void) | null = null;
  private surface: HTMLElement;
  private pointerStart: PointerStart | null = null;
  private buttons: HTMLButtonElement[];
  private onKeyDown: (event: KeyboardEvent) => void;
  private onPointerDown: (event: PointerEvent) => void;
  private onPointerUp: (event: PointerEvent) => void;
  private onPointerCancel: () => void;
  private onButtonClick: (event: Event) => void;

  constructor(root: HTMLElement) {
    const surface = root.querySelector<HTMLElement>('#game-canvas');
    if (!surface) throw new Error('Не найдена область управления');
    this.surface = surface;
    this.buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-action]')];
    this.onKeyDown = (event) => {
      if (!this.enabled || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const action = this.actionFromKey(event);
      if (!action) return;
      if (action !== 'pause' && target instanceof HTMLElement && target.closest('button')) return;
      event.preventDefault();
      this.callback?.(action);
    };
    this.onPointerDown = (event) => {
      if (!this.enabled) return;
      this.pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.surface.setPointerCapture(event.pointerId);
    };
    this.onPointerUp = (event) => {
      if (!this.enabled || !this.pointerStart || this.pointerStart.id !== event.pointerId) return;
      const dx = event.clientX - this.pointerStart.x;
      const dy = event.clientY - this.pointerStart.y;
      this.pointerStart = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        this.callback?.(dx > 0 ? 'right' : 'left');
      } else {
        this.callback?.(dy > 0 ? 'slide' : 'jump');
      }
    };
    this.onPointerCancel = () => {
      this.pointerStart = null;
    };
    this.onButtonClick = (event) => {
      if (!this.enabled) return;
      const button = event.currentTarget as HTMLButtonElement;
      this.callback?.(button.dataset.action as InputAction);
    };
    window.addEventListener('keydown', this.onKeyDown);
    this.surface.addEventListener('pointerdown', this.onPointerDown);
    this.surface.addEventListener('pointerup', this.onPointerUp);
    this.surface.addEventListener('pointercancel', this.onPointerCancel);
    for (const button of this.buttons) button.addEventListener('click', this.onButtonClick);
  }

  onAction(callback: (action: InputAction) => void): void {
    this.callback = callback;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.pointerStart = null;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.surface.removeEventListener('pointerdown', this.onPointerDown);
    this.surface.removeEventListener('pointerup', this.onPointerUp);
    this.surface.removeEventListener('pointercancel', this.onPointerCancel);
    for (const button of this.buttons) button.removeEventListener('click', this.onButtonClick);
  }

  private actionFromKey(event: KeyboardEvent): InputAction | null {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') return 'left';
    if (event.code === 'ArrowRight' || event.code === 'KeyD') return 'right';
    if (event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'Space') return 'jump';
    if (event.code === 'ArrowDown' || event.code === 'KeyS') return 'slide';
    if (event.code === 'Escape' || event.code === 'KeyP') return 'pause';
    return null;
  }
}
