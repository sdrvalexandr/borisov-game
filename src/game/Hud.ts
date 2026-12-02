import { startMenuGlitch } from './MenuGlitch';
import { BEST_SCORE_KEY, PLAYER_NAME_KEY } from './config';
import { ROLES, TASKS } from './content';
import { fetchLeaderboard, submitScore } from './leaderboard';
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
  private scoreForm: HTMLFormElement;
  private nameInput: HTMLInputElement;
  private saveButton: HTMLButtonElement;
  private rankNote: HTMLElement;
  private leaderboardDialog: HTMLDialogElement;
  private leaderboardList: HTMLElement;
  private leaderboardEmpty: HTMLElement;
  private leaderboardError: HTMLElement;
  private customDialog: HTMLDialogElement;
  private customForm: HTMLFormElement;
  private customTasks: HTMLElement;
  private customError: HTMLElement;
  private selectedRole: RoleDefinition;
  private callbacks: HudCallbacks;
  private bestScore = 0;
  private pendingScore = 0;
  private customRoles: RoleDefinition[] = [];
  private stopMenuGlitch?: () => void;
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
    this.scoreForm = this.getForm(root, '#score-form');
    this.nameInput = this.getInput(root, '#player-name');
    this.saveButton = this.getButton(root, '#save-score-button');
    this.rankNote = this.get(root, '#leaderboard-rank');
    this.leaderboardDialog = this.getDialog(root, '#leaderboard-dialog');
    this.leaderboardList = this.get(root, '#leaderboard-list');
    this.leaderboardEmpty = this.get(root, '#leaderboard-empty');
    this.leaderboardError = this.get(root, '#leaderboard-error');
    this.customDialog = this.getDialog(root, '#custom-role-dialog');
    this.customForm = this.getForm(root, '#custom-role-form');
    this.customTasks = this.get(root, '#custom-tasks');
    this.customError = this.get(root, '#custom-role-error');
    this.selectedRole = ROLES[0];
    this.callbacks = callbacks;
    this.bestScore = this.readBestScore();
    this.customRoles = this.readCustomRoles();
    this.nameInput.value = this.readName();
    this.setText(this.best, this.bestScore.toString());
    this.renderCustomTasks();
    this.renderRoles();
    this.getButton(root, '#start-button').addEventListener('click', () => {
      this.closeLeaderboard();
      this.callbacks.onStart(this.selectedRole);
    }, { signal: this.events.signal });
    this.getButton(root, '#leaderboard-button').addEventListener('click', () => {
      void this.openLeaderboard();
    }, { signal: this.events.signal });
    this.getButton(root, '#leaderboard-close').addEventListener('click', () => {
      this.closeLeaderboard();
    }, { signal: this.events.signal });
    this.scoreForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.saveScore();
    }, { signal: this.events.signal });
    this.getButton(root, '#create-role-button').addEventListener('click', () => {
      this.customError.hidden = true;
      this.customForm.reset();
      this.customDialog.showModal();
    }, { signal: this.events.signal });
    this.getButton(root, '#custom-cancel').addEventListener('click', () => {
      this.customDialog.close();
    }, { signal: this.events.signal });
    this.customForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.saveCustomRole();
    }, { signal: this.events.signal });
  }

  showMenu(): void {
    this.stopMenuGlitch?.();
    this.stopMenuGlitch = startMenuGlitch(this.menu);
    this.menu.hidden = false;
    this.hud.hidden = true;
    this.gameOver.hidden = true;
  }

  showRunning(role = this.selectedRole): void {
    this.closeLeaderboard();
    this.stopMenuGlitch?.();
    this.stopMenuGlitch = undefined;
    this.menu.hidden = true;
    this.hud.hidden = false;
    this.gameOver.hidden = true;
    this.coinPill.hidden = role.id !== 'strunnikova';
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
    this.pendingScore = score;
    this.saveButton.disabled = false;
    this.rankNote.hidden = true;
    this.rankNote.textContent = '';
    if (salaryBonus) {
      this.coinsEarned.textContent = `Отдел паспортизации заработал ${coinCount} монет`;
      this.coinsEarned.hidden = false;
    } else {
      this.coinsEarned.hidden = true;
    }
    this.stopMenuGlitch?.();
    this.stopMenuGlitch = undefined;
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
    this.stopMenuGlitch?.();
    this.rolePreviews.forEach((preview) => preview.dispose());
    this.events.abort();
  }

  private renderRoles(): void {
    this.roleList.replaceChildren();
    this.rolePreviews.forEach((preview) => preview.dispose());
    this.rolePreviews = [];
    for (const role of [...ROLES, ...this.customRoles]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'role-card';
      button.dataset.role = role.id;
      button.setAttribute('aria-pressed', String(role.id === this.selectedRole.id));
      button.style.setProperty('--role-color', `#${role.primaryColor.toString(16).padStart(6, '0')}`);
      button.style.setProperty('--role-accent', `#${role.accentColor.toString(16).padStart(6, '0')}`);
      const tasks = role.id === 'secret' ? '??? · ??? · ???' : role.taskIds.map((taskId) => TASKS[taskId].shortTitle.toLowerCase()).join(' · ');
      if (role.id !== 'secret') {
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

  private renderCustomTasks(): void {
    this.customTasks.replaceChildren();
    for (const task of Object.values(TASKS)) {
      const label = document.createElement('label');
      label.className = 'custom-task';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'task';
      input.value = task.id;
      const text = document.createElement('span');
      text.textContent = task.shortTitle;
      label.append(input, text);
      this.customTasks.append(label);
    }
  }

  private saveCustomRole(): void {
    const formData = new FormData(this.customForm);
    const name = String(formData.get('name') ?? '').trim();
    const taskIds = formData.getAll('task').map(String) as RoleDefinition['taskIds'][number][];
    if (!name) {
      this.customError.textContent = 'Введите имя персонажа.';
      this.customError.hidden = false;
      return;
    }
    if (taskIds.length === 0) {
      this.customError.textContent = 'Выберите хотя бы одну задачу.';
      this.customError.hidden = false;
      return;
    }
    const id = `custom-${Date.now()}` as RoleDefinition['id'];
    const role: RoleDefinition = {
      id,
      name,
      shortName: name.split(' ')[0] || name,
      description: 'Созданный специалист отдела паспортизации.',
      taskIds,
      primaryColor: Number.parseInt(String(formData.get('primary')).slice(1), 16),
      accentColor: 0xffd166,
      skinColor: Number.parseInt(String(formData.get('skin')).slice(1), 16),
      hairColor: Number.parseInt(String(formData.get('hair')).slice(1), 16),
      isCustom: true,
    };
    this.customRoles.push(role);
    try {
      localStorage.setItem('office-runner-custom-roles', JSON.stringify(this.customRoles));
    } catch {
      this.announce('Персонаж сохранён только до перезагрузки.');
    }
    this.selectedRole = role;
    this.customDialog.close();
    this.renderRoles();
    this.showMenu();
    this.callbacks.onRolePreview(role);
    this.announce(`Персонаж ${name} создан.`);
  }

  private readCustomRoles(): RoleDefinition[] {
    try {
      const raw = localStorage.getItem('office-runner-custom-roles');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as RoleDefinition[];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((role) => role && typeof role.name === 'string' && Array.isArray(role.taskIds));
    } catch {
      return [];
    }
  }

  private async openLeaderboard(): Promise<void> {
    this.leaderboardList.replaceChildren();
    this.leaderboardEmpty.hidden = true;
    this.leaderboardError.hidden = true;
    if (!this.leaderboardDialog.open) this.leaderboardDialog.showModal();
    try {
      const entries = await fetchLeaderboard();
      if (entries.length === 0) {
        this.leaderboardEmpty.hidden = false;
        return;
      }
      for (const entry of entries) {
        const item = document.createElement('li');
        const rank = document.createElement('span');
        rank.textContent = String(entry.rank);
        const name = document.createElement('span');
        name.textContent = entry.name;
        const score = document.createElement('span');
        score.textContent = String(entry.score);
        item.append(rank, name, score);
        this.leaderboardList.append(item);
      }
    } catch {
      this.leaderboardError.hidden = false;
      this.leaderboardError.textContent = 'Не удалось загрузить таблицу.';
    }
  }

  private async saveScore(): Promise<void> {
    const name = this.nameInput.value.trim();
    if (!name) return;
    this.saveButton.disabled = true;
    try {
      const result = await submitScore(name, this.pendingScore);
      try {
        localStorage.setItem(PLAYER_NAME_KEY, result.name);
      } catch {
        // Имя останется в поле до перезагрузки.
      }
      this.nameInput.value = result.name;
      this.rankNote.hidden = false;
      this.rankNote.textContent = result.improved
        ? `Место ${result.rank}. Рекорд ${result.score} записан.`
        : `Этот забег ниже рекорда ${result.score}. Ваше место: ${result.rank}.`;
      this.announce(this.rankNote.textContent);
    } catch (error) {
      this.rankNote.hidden = false;
      this.rankNote.textContent = error instanceof Error ? error.message : 'Не удалось записать результат.';
    } finally {
      this.saveButton.disabled = false;
    }
  }

  private closeLeaderboard(): void {
    if (this.leaderboardDialog.open) this.leaderboardDialog.close();
  }

  private readName(): string {
    try {
      return localStorage.getItem(PLAYER_NAME_KEY) ?? '';
    } catch {
      return '';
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

  private getForm(root: HTMLElement, selector: string): HTMLFormElement {
    const element = root.querySelector<HTMLFormElement>(selector);
    if (!element) throw new Error(`Не найдена форма ${selector}`);
    return element;
  }

  private getInput(root: HTMLElement, selector: string): HTMLInputElement {
    const element = root.querySelector<HTMLInputElement>(selector);
    if (!element) throw new Error(`Не найдено поле ${selector}`);
    return element;
  }

  private getDialog(root: HTMLElement, selector: string): HTMLDialogElement {
    const element = root.querySelector<HTMLDialogElement>(selector);
    if (!element) throw new Error(`Не найден диалог ${selector}`);
    return element;
  }
}
