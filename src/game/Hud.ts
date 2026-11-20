import { BEST_SCORE_KEY } from './config';
import { ROLES, TASKS } from './content';
import { createRolePreview, type RolePreview } from './models';
import type { RoleDefinition, SimulationSnapshot } from './types';

interface HudCallbacks {
  onStart: (role: RoleDefinition) => void;
  onRolePreview: (role: RoleDefinition) => void;
}

export class Hud {
  private menu: HTMLElement;
  private hud: HTMLElement;
  private gameOver: HTMLElement;
  private roleList: HTMLElement;
  private score: HTMLElement;
  private distance: HTMLElement;
  private best: HTMLElement;
  private finalScore: HTMLElement;
  private finalBest: HTMLElement;
  private bossMeter: HTMLElement;
  private bossStatus: HTMLElement;
  private coinPill: HTMLElement;
  private coinValue: HTMLElement;
  private coinsEarned: HTMLElement;
  private soundButton: HTMLButtonElement;
  private selectedRole: RoleDefinition;
  private callbacks: HudCallbacks;
  private bestScore = 0;
  private rolePreviews: RolePreview[] = [];
  private events = new AbortController();

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.menu = this.get(root, '#menu-screen');
    this.hud = this.get(root, '#hud');
    this.gameOver = this.get(root, '#game-over-screen');
    this.roleList = this.get(root, '#role-list');
    this.score = this.get(root, '#score-value');
    this.distance = this.get(root, '#distance-value');
    this.best = this.get(root, '#best-value');
    this.finalScore = this.get(root, '#final-score');
    this.finalBest = this.get(root, '#final-best');
    this.bossMeter = this.get(root, '#boss-meter');
    this.bossStatus = this.get(root, '#boss-status');
    this.coinPill = this.get(root, '#coin-pill');
    this.coinValue = this.get(root, '#coin-value');
    this.coinsEarned = this.get(root, '#coins-earned');
    this.soundButton = this.getButton(root, '#sound-button');
    this.selectedRole = ROLES[0];
    this.callbacks = callbacks;
    this.bestScore = this.readBestScore();
    this.setText(this.best, this.bestScore.toString());
    this.renderRoles();
    this.getButton(root, '#start-button').addEventListener('click', () => {
      this.callbacks.onStart(this.selectedRole);
    }, { signal: this.events.signal });
  }

  showMenu(): void {
    this.menu.hidden = false;
    this.hud.hidden = true;
    this.gameOver.hidden = true;
  }

  showRunning(): void {
    this.menu.hidden = true;
    this.hud.hidden = false;
    this.gameOver.hidden = true;
    this.coinPill.hidden = this.selectedRole.id !== 'strunnikova';
  }

  showGameOver(score: number, coinCount = 0, salaryBonus = false): void {
    if (score > this.bestScore) {
      this.bestScore = score;
      try {
        localStorage.setItem(BEST_SCORE_KEY, this.bestScore.toString());
      } catch {
        this.announce('Рекорд сохранён только до перезагрузки.');
      }
    }
    this.setText(this.best, this.bestScore.toString());
    this.setText(this.finalScore, score.toString());
    this.setText(this.finalBest, this.bestScore.toString());
    if (salaryBonus) {
      this.coinsEarned.textContent = `Отдел паспортизации заработал ${coinCount} монет`;
      this.coinsEarned.hidden = false;
    } else {
      this.coinsEarned.hidden = true;
    }
    this.menu.hidden = true;
    this.hud.hidden = true;
    this.gameOver.hidden = false;
    this.announce(`Забег окончен. Счёт ${score}. Рекорд ${this.bestScore}.`);
  }

  update(snapshot: SimulationSnapshot): void {
    this.setText(this.score, snapshot.score.toString().padStart(6, '0'));
    this.setText(this.distance, Math.floor(snapshot.distance).toString());
    this.setText(this.coinValue, snapshot.coinCount.toString());
    this.bossMeter.setAttribute('aria-label', `Дистанция до начальника: ${snapshot.bossDistance} из 3`);
    this.bossMeter.classList.toggle('danger', snapshot.bossDistance <= 1);
    const steps = this.bossMeter.querySelectorAll('.boss-step');
    steps.forEach((step, index) => step.classList.toggle('active', index < snapshot.bossDistance));
    this.setText(
      this.bossStatus,
      snapshot.bossDistance === 3 ? 'Не догоняет' : snapshot.bossDistance === 2 ? 'Приближается' : snapshot.bossDistance === 1 ? 'Совсем рядом' : 'Поймал',
    );
  }

  updateSound(muted: boolean): void {
    this.soundButton.textContent = muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
    this.soundButton.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
    this.soundButton.setAttribute('aria-pressed', String(muted));
  }

  announce(message: string): void {
    const region = document.querySelector<HTMLElement>('#status-announcer');
    if (region) region.textContent = message;
  }

  dispose(): void {
    this.rolePreviews.forEach((preview) => preview.dispose());
    this.events.abort();
  }

  private renderRoles(): void {
    this.roleList.replaceChildren();
    for (const role of ROLES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'role-card';
      button.dataset.role = role.id;
      button.setAttribute('aria-pressed', String(role.id === this.selectedRole.id));
      button.style.setProperty('--role-color', `#${role.primaryColor.toString(16).padStart(6, '0')}`);
      button.style.setProperty('--role-accent', `#${role.accentColor.toString(16).padStart(6, '0')}`);
      const tasks = role.id === 'secret' ? '??? · ??? · ???' : role.taskIds.map((taskId) => TASKS[taskId].shortTitle.toLowerCase()).join(' · ');
      if (role.id === 'sidorov' || role.id === 'tikhonova') {
        const preview = createRolePreview(role);
        preview.canvas.className = 'role-preview';
        preview.canvas.setAttribute('aria-hidden', 'true');
        button.append(preview.canvas);
        this.rolePreviews.push(preview);
      } else {
        const swatch = role.id === 'secret' ? '<span class="role-swatch role-secret" aria-hidden="true">?</span>' : '<span class="role-swatch" aria-hidden="true"></span>';
        button.innerHTML = swatch;
      }
      const name = document.createElement('span');
      name.className = 'role-name';
      name.textContent = role.name;
      const taskList = document.createElement('span');
      taskList.className = 'role-tasks';
      taskList.textContent = tasks;
      button.append(name, taskList);
      button.addEventListener('click', () => {
        this.selectedRole = role;
        this.roleList.querySelectorAll<HTMLButtonElement>('.role-card').forEach((card) => {
          card.setAttribute('aria-pressed', String(card.dataset.role === role.id));
        });
        this.callbacks.onRolePreview(role);
      }, { signal: this.events.signal });
      this.roleList.append(button);
    }
  }

  private readBestScore(): number {
    try {
      const value = Number.parseInt(localStorage.getItem(BEST_SCORE_KEY) ?? '0', 10);
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  private setText(element: HTMLElement, value: string): void {
    if (element.textContent !== value) element.textContent = value;
  }

  private get(root: HTMLElement, selector: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Не найден элемент ${selector}`);
    return element;
  }

  private getButton(root: HTMLElement, selector: string): HTMLButtonElement {
    const element = root.querySelector<HTMLButtonElement>(selector);
    if (!element) throw new Error(`Не найдена кнопка ${selector}`);
    return element;
  }
}
