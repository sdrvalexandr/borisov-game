import { MAX_FRAME_DELTA } from './config';
import { ROLES, TASKS } from './content';
import { Hud } from './Hud';
import { InputController } from './InputController';
import { OfficeScene } from './OfficeScene';
import { RunnerSimulation } from './RunnerSimulation';
import { SoundManager } from './SoundManager';
import { TaskManager } from './TaskManager';
import type { GamePhase, InputAction, RoleDefinition, TaskId } from './types';

export class Game {
  private office: OfficeScene;
  private hud: Hud;
  private input: InputController;
  private simulation: RunnerSimulation;
  private tasks: TaskManager;
  private sound: SoundManager;
  private role: RoleDefinition;
  private phase: GamePhase = 'menu';
  private phaseBeforePause: 'running' | 'task' = 'running';
  private frameId = 0;
  private previousTime = 0;
  private tick: (time: number) => void;
  private pauseDialog: HTMLDialogElement;
  private sceneContainer: HTMLElement;
  private sceneObserver: IntersectionObserver | null = null;
  private sceneVisible = true;
  private events = new AbortController();

  constructor(root: HTMLElement) {
    this.role = ROLES[0];
    this.sound = new SoundManager();
    this.office = new OfficeScene(root, this.role, () => this.handleContextLoss());
    this.simulation = new RunnerSimulation(this.role);
    this.tasks = new TaskManager(root);
    this.hud = new Hud(root, {
      onStart: (role) => this.startRun(role),
      onRolePreview: (role) => {
        if (this.phase !== 'menu') return;
        this.role = role;
        this.simulation.reset(role);
        this.office.setRole(role);
        this.office.reset();
      },
    });
    this.hud.updateSound(this.sound.isMuted);
    this.input = new InputController(root);
    this.input.onAction((action) => this.handleAction(action));
    const pauseDialog = root.querySelector<HTMLDialogElement>('#pause-dialog');
    const sceneContainer = root.querySelector<HTMLElement>('#game-canvas');
    if (!pauseDialog || !sceneContainer) throw new Error('Не найдены элементы игрового цикла');
    this.pauseDialog = pauseDialog;
    this.sceneContainer = sceneContainer;
    this.pauseDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.resume();
    }, { signal: this.events.signal });
    this.bindButton(root, '#pause-button', () => this.pause());
    this.bindButton(root, '#resume-button', () => this.resume());
    this.bindButton(root, '#restart-button', () => this.startRun(this.role));
    this.bindButton(root, '#menu-button', () => this.showMenu());
    this.bindButton(root, '#retry-button', () => this.startRun(this.role));
    this.bindButton(root, '#change-role-button', () => this.showMenu());
    this.bindButton(root, '#sound-button', () => {
      this.hud.updateSound(this.sound.toggleMute());
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.phase === 'running' || this.phase === 'task')) this.pause();
      this.previousTime = performance.now();
    }, { signal: this.events.signal });
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.code === 'KeyM') {
        event.preventDefault();
        this.hud.updateSound(this.sound.toggleMute());
        return;
      }
      if (event.code !== 'Escape' && event.code !== 'KeyP') return;
      if (this.phase === 'paused') {
        event.preventDefault();
        this.resume();
      } else if (this.phase === 'task' && event.code === 'KeyP') {
        event.preventDefault();
        this.pause();
      }
    }, { signal: this.events.signal });
    this.setupSceneVisibility();
    this.tick = (time) => {
      const dt = Math.min(MAX_FRAME_DELTA, Math.max(0, (time - this.previousTime) / 1000));
      this.previousTime = time;
      if (!this.sceneVisible) {
        this.frameId = requestAnimationFrame(this.tick);
        return;
      }
      if (this.phase === 'running') {
        const result = this.simulation.update(dt);
        if (result.kind === 'collision') this.beginTask(result.obstacle.taskId);
      } else if (this.phase === 'task') {
        this.tasks.update(dt);
      }
      if (this.phase !== 'paused') {
        const animate = this.phase === 'running' || this.phase === 'menu';
        this.office.render(this.simulation.snapshot, dt, animate);
        this.hud.update(this.simulation.snapshot);
      }
      this.frameId = requestAnimationFrame(this.tick);
    };
    this.hud.showMenu();
  }

  start(): void {
    if (this.frameId) return;
    this.previousTime = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.events.abort();
    this.sceneObserver?.disconnect();
    this.input.dispose();
    this.tasks.dispose();
    this.hud.dispose();
    this.office.dispose();
    this.sound.dispose();
    if (this.pauseDialog.open) this.pauseDialog.close();
  }

  private startRun(role: RoleDefinition): void {
    this.tasks.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    this.role = role;
    this.phase = 'running';
    this.simulation.reset(role);
    this.office.setRole(role);
    this.office.reset();
    this.hud.showRunning();
    this.input.setEnabled(true);
    this.sound.unlock();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.previousTime = performance.now();
  }

  private beginTask(taskId: TaskId): void {
    this.sound.play('collision');
    if (TASKS[taskId].mechanic === 'fatal') {
      this.phase = 'gameOver';
      this.input.setEnabled(false);
      this.sound.play('caught');
      this.hud.showGameOver(
        this.simulation.snapshot.score,
        this.simulation.snapshot.coinCount,
        taskId === 'salary' && this.role.id === 'strunnikova',
      );
      return;
    }
    this.phase = 'task';
    this.input.setEnabled(false);
    this.tasks.open(taskId, this.role.id, (result) => {
      const resolution = this.simulation.resolveTask(result.success);
      this.sound.play(result.success ? 'success' : 'fail');
      if (resolution.caught) {
        this.phase = 'gameOver';
        this.sound.play('caught');
        this.hud.showGameOver(this.simulation.snapshot.score);
      } else {
        this.phase = 'running';
        this.input.setEnabled(true);
        this.hud.announce(result.success ? 'Задача выполнена. Плюс 100 очков.' : 'Задача провалена. Начальник ближе.');
        this.previousTime = performance.now();
      }
    });
  }

  private handleAction(action: InputAction): void {
    if (action === 'pause') {
      this.pause();
      return;
    }
    if (this.phase !== 'running') return;
    this.simulation.dispatch(action);
    if (action === 'left' || action === 'right') this.sound.play('lane');
    if (action === 'jump') this.sound.play('jump');
    if (action === 'slide') this.sound.play('slide');
  }

  private pause(): void {
    if (this.phase !== 'running' && this.phase !== 'task') return;
    this.phaseBeforePause = this.phase;
    this.phase = 'paused';
    this.input.setEnabled(false);
    if (!this.pauseDialog.open) this.pauseDialog.showModal();
  }

  private resume(): void {
    if (this.phase !== 'paused') return;
    if (this.pauseDialog.open) this.pauseDialog.close();
    this.phase = this.phaseBeforePause;
    this.input.setEnabled(this.phase === 'running');
    this.previousTime = performance.now();
  }

  private showMenu(): void {
    this.tasks.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    this.phase = 'menu';
    this.input.setEnabled(false);
    this.simulation.reset(this.role);
    this.office.reset();
    this.hud.showMenu();
  }

  private handleContextLoss(): void {
    this.phase = 'paused';
    this.input.setEnabled(false);
    this.tasks.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    const fatal = document.querySelector<HTMLElement>('#fatal-error');
    const message = document.querySelector<HTMLElement>('#fatal-message');
    if (message) message.textContent = '3D-контекст потерян. Перезапустите игру, чтобы продолжить.';
    if (fatal) fatal.hidden = false;
  }

  private setupSceneVisibility(): void {
    if ('contentVisibility' in document.documentElement.style) {
      this.sceneContainer.addEventListener('contentvisibilityautostatechange', (event) => {
        const state = event as Event & { skipped: boolean };
        this.sceneVisible = !state.skipped;
        this.previousTime = performance.now();
      }, { signal: this.events.signal });
      return;
    }
    this.sceneObserver = new IntersectionObserver((entries) => {
      this.sceneVisible = entries[0]?.isIntersecting ?? true;
      this.previousTime = performance.now();
    }, { rootMargin: '200px' });
    this.sceneObserver.observe(this.sceneContainer);
  }

  private bindButton(root: HTMLElement, selector: string, callback: () => void): void {
    const button = root.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error(`Не найдена кнопка ${selector}`);
    button.addEventListener('click', callback, { signal: this.events.signal });
  }
}
