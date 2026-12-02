import { MAX_FRAME_DELTA } from './config';
import { ROLES, TASKS } from './content';
import { Relay } from './Relay';
import { report } from './report';
import { Hud } from './Hud';
import { InputController } from './InputController';
import { OfficeScene } from './OfficeScene';
import { RunnerSimulation } from './RunnerSimulation';
import { SoundManager } from './SoundManager';
import { TaskManager } from './TaskManager';
import type { GamePhase, InputAction, RoleDefinition, RunProgress, TaskId } from './types';

export class Game {
  private relay: Relay;
  private noticeUntil = 0;
  private delegationNotice = '';
  private badge: HTMLElement;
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
    this.relay = new Relay((role, progress) => this.startRun(role, progress), () => this.showMenu());
    this.badge = root.querySelector<HTMLElement>('#delegation')!;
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
    this.bindButton(root, '#menu-button', () => {
      if (this.relay.active) {
        this.pauseDialog.close();
        this.tasks.close();
        this.phase = 'relay';
        this.relay.abandon();
      } else this.showMenu();
    });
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
        const result = this.simulation.update(dt, this.relay.active ? this.relay.target : Infinity);
        if (result.kind === 'collision') this.beginTask(result.obstacle.taskId);
        if (result.kind === 'delegated') {
          this.delegationNotice = this.role.id === 'samsonov' ? 'Исполнитель: вы' : `${TASKS[result.taskId].title} → Самсонову`;
          this.noticeUntil = time + 2600;
          this.sound.play('success');
        }
        if (this.phase === 'running' && this.relay.active && this.simulation.snapshot.distance >= this.relay.target) {
          this.phase = 'relay';
          this.input.setEnabled(false);
          this.relay.submit(this.simulation.progress);
        }
      } else if (this.phase === 'task') {
        this.tasks.update(dt);
      }
      if (this.phase !== 'paused') {
        const animate = this.phase === 'running' || this.phase === 'menu';
        this.office.render(this.simulation.snapshot, dt, animate);
        const snapshot = this.simulation.snapshot;
        this.hud.update(snapshot);
        const label = snapshot.charged ? 'Делегировать Самсонову ×1' : time < this.noticeUntil ? this.delegationNotice : '';
        if (this.badge.textContent !== label) this.badge.textContent = label;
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
    this.relay.dispose();
    this.tasks.dispose();
    this.hud.dispose();
    this.office.dispose();
    this.sound.dispose();
    if (this.pauseDialog.open) this.pauseDialog.close();
  }

  private startRun(role: RoleDefinition, progress?: RunProgress): void {
    this.tasks.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    this.role = role;
    this.phase = 'running';
    this.noticeUntil = 0;
    this.simulation.reset(role, progress);
    document.getElementById('restart-button')!.hidden = this.relay.active;
    document.getElementById('menu-button')!.textContent = this.relay.active ? 'Завершить эстафету для всех' : 'В меню';
    this.office.setRole(role);
    this.office.reset();
    this.hud.showRunning(role);
    this.input.setEnabled(true);
    this.sound.unlock();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.previousTime = performance.now();
  }

  private beginTask(taskId: TaskId): void {
    this.sound.play('collision');
    if (TASKS[taskId].mechanic === 'fatal') {
      this.finish(taskId);
      return;
    }
    this.phase = 'task';
    this.input.setEnabled(false);
    this.tasks.open(taskId, this.role.id, (result) => {
      const resolution = this.simulation.resolveTask(result.success);
      this.sound.play(result.success ? 'success' : 'fail');
      if (resolution.caught) {
        this.finish(taskId);
      } else {
        this.phase = 'running';
        this.input.setEnabled(true);
        this.hud.announce(result.success ? 'Задача выполнена. Плюс 100 очков.' : 'Задача провалена. Начальник ближе.');
        this.previousTime = performance.now();
      }
    });
  }

  private finish(taskId: TaskId) {
    this.phase = 'gameOver';
    this.input.setEnabled(false);
    this.sound.play('caught');
    const reason = TASKS[taskId].title;
    if (this.relay.active) {
      this.relay.submit(this.simulation.progress, reason);
      return;
    }
    const { score, coinCount } = this.simulation.snapshot;
    this.hud.showGameOver(score, coinCount, taskId === 'salary' && this.role.id === 'strunnikova');
    document.getElementById('game-over-message')!.textContent = report(this.role.name, this.simulation.progress, reason);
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
