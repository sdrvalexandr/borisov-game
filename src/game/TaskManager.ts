import { TASKS } from './content';
import type { RoleId, TaskDefinition, TaskId, TaskResult } from './types';

interface ColorChoice {
  name: string;
  value: string;
}

export class TaskManager {
  private dialog: HTMLDialogElement;
  private title: HTMLElement;
  private instruction: HTMLElement;
  private content: HTMLElement;
  private timer: HTMLElement;
  private feedback: HTMLElement;
  private activeTask: TaskDefinition | null = null;
  private onResolved: ((result: TaskResult) => void) | null = null;
  private remaining = 0;
  private finished = true;
  private lastTimerText = '';
  private timingPosition = 0;
  private timingDirection = 1;
  private timingDelay = 0;
  private timingMarker: HTMLElement | null = null;
  private events = new AbortController();

  constructor(root: HTMLElement) {
    const dialog = root.querySelector<HTMLDialogElement>('#task-dialog');
    if (!dialog) throw new Error('Не найден dialog задачи');
    this.dialog = dialog;
    this.title = this.get(root, '#task-title');
    this.instruction = this.get(root, '#task-instruction');
    this.content = this.get(root, '#task-content');
    this.timer = this.get(root, '#task-timer');
    this.feedback = this.get(root, '#task-feedback');
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (this.activeTask && !this.finished) {
        this.feedback.textContent = 'Сначала заверши задачу или дождись тайм-аута.';
      }
    }, { signal: this.events.signal });
  }

  open(taskId: TaskId, roleId: RoleId, onResolved: (result: TaskResult) => void): void {
    this.close();
    this.activeTask = TASKS[taskId];
    this.onResolved = onResolved;
    this.remaining = this.activeTask.duration;
    this.timingDelay = 0.6;
    this.finished = false;
    this.lastTimerText = '';
    this.feedback.textContent = '';
    this.title.textContent = this.activeTask.title;
    this.content.replaceChildren();
    this.timingMarker = null;
    this.updateTimer();
    if (this.activeTask.mechanic === 'sequence') this.buildSequence(roleId);
    if (this.activeTask.mechanic === 'choice') this.buildChoice();
    if (this.activeTask.mechanic === 'timing') this.buildTiming();
    if (this.activeTask.mechanic === 'count') this.buildCount();
    if (!this.dialog.open) this.dialog.showModal();
    this.content.querySelector<HTMLButtonElement>('button')?.focus();
  }

  update(dt: number): void {
    if (!this.activeTask || this.finished || dt <= 0) return;
    this.remaining = Math.max(0, this.remaining - dt);
    this.updateTimer();
    if (this.remaining <= 0) {
      this.finish(false);
      return;
    }
    if (this.activeTask.mechanic === 'timing' && this.timingMarker) {
      this.timingDelay = Math.max(0, this.timingDelay - dt);
      if (this.timingDelay > 0) return;
      this.timingPosition += this.timingDirection * dt * 0.65;
      if (this.timingPosition >= 1) {
        this.timingPosition = 1;
        this.timingDirection = -1;
      } else if (this.timingPosition <= 0) {
        this.timingPosition = 0;
        this.timingDirection = 1;
      }
      this.timingMarker.style.left = `${this.timingPosition * 100}%`;
    }
  }

  close(): void {
    this.clearActiveTask();
    if (this.dialog.open) this.dialog.close();
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  dispose(): void {
    this.close();
    this.events.abort();
  }

  private buildSequence(roleId: RoleId): void {
    if (!this.activeTask) return;
    const steps = this.sequenceSteps(this.activeTask.id, roleId);
    this.instruction.textContent = 'Нажми этапы в правильном порядке. Ошибка приблизит начальника.';
    const prompt = document.createElement('p');
    prompt.className = 'challenge-prompt';
    prompt.textContent = steps.join(' → ');
    const progress = document.createElement('div');
    progress.className = 'sequence-progress';
    progress.setAttribute('aria-label', 'Прогресс последовательности');
    for (let index = 0; index < steps.length; index += 1) {
      const item = document.createElement('span');
      item.setAttribute('aria-hidden', 'true');
      progress.append(item);
    }
    const options = document.createElement('div');
    options.className = 'challenge-options';
    let expected = 0;
    const shuffled = steps.map((label, index) => ({ label, index }));
    this.shuffle(shuffled);
    for (const step of shuffled) {
      const button = this.createButton(step.label, 'choice-button');
      button.addEventListener('click', () => {
        if (this.finished) return;
        if (step.index !== expected) {
          this.finish(false);
          return;
        }
        button.classList.add('selected');
        button.disabled = true;
        progress.children[expected]?.classList.add('done');
        expected += 1;
        if (expected === steps.length) {
          this.finish(true);
        } else {
          options.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        }
      });
      options.append(button);
    }
    this.content.append(prompt, progress, options);
  }

  private buildChoice(): void {
    if (!this.activeTask) return;
    if (this.activeTask.id === 'design' || this.activeTask.id === 'webDesign') {
      this.buildDesignChoice();
      return;
    }
    this.instruction.textContent = 'Выбери виджет с наибольшим показателем.';
    const prompt = document.createElement('p');
    prompt.className = 'challenge-prompt';
    prompt.textContent = 'Где самое большое число?';
    const base = 18 + Math.floor(Math.random() * 45);
    const values = this.shuffle([base, base + 17, base + 31]);
    const correct = Math.max(...values);
    const options = document.createElement('div');
    options.className = 'challenge-options';
    values.forEach((value, index) => {
      const button = this.createButton('', 'choice-button');
      button.innerHTML = `<span>Метрика ${index + 1}</span><strong>${value}%</strong>`;
      button.setAttribute('aria-label', `Метрика ${index + 1}: ${value} процентов`);
      button.addEventListener('click', () => this.finish(value === correct));
      options.append(button);
    });
    this.content.append(prompt, options);
  }

  private buildDesignChoice(): void {
    this.instruction.textContent = 'Выбери образец, который совпадает с названным целевым цветом.';
    const colors: ColorChoice[] = [
      { name: 'Синий', value: '#5c7cfa' },
      { name: 'Мятный', value: '#55d6be' },
      { name: 'Коралловый', value: '#ff7a59' },
      { name: 'Жёлтый', value: '#ffd166' },
    ];
    const target = colors[Math.floor(Math.random() * colors.length)];
    const optionsColors = this.shuffle([target, ...colors.filter((color) => color.name !== target.name).slice(0, 2)]);
    const prompt = document.createElement('p');
    prompt.className = 'challenge-prompt';
    prompt.textContent = `Целевой цвет: ${target.name}`;
    const options = document.createElement('div');
    options.className = 'challenge-options';
    for (const color of optionsColors) {
      const button = this.createButton('', 'choice-button');
      const swatch = document.createElement('span');
      swatch.className = 'color-swatch';
      swatch.style.backgroundColor = color.value;
      swatch.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = color.name;
      button.append(swatch, label);
      button.addEventListener('click', () => this.finish(color.name === target.name));
      options.append(button);
    }
    this.content.append(prompt, options);
  }

  private buildTiming(): void {
    this.instruction.textContent = 'Нажми «Поставить печать» или Space, когда маркер окажется в зелёной зоне.';
    const track = document.createElement('div');
    track.className = 'timing-track';
    track.setAttribute('aria-hidden', 'true');
    const zone = document.createElement('div');
    zone.className = 'timing-zone';
    zone.textContent = 'Зона печати';
    const marker = document.createElement('div');
    marker.className = 'timing-marker';
    track.append(zone, marker);
    this.timingMarker = marker;
    this.timingPosition = 0.5;
    this.timingDirection = 1;
    this.timingDelay = 0.6;
    marker.style.left = '50%';
    const button = this.createButton('Поставить печать', 'primary-button stamp-button');
    button.addEventListener('click', () => {
      const success = this.timingPosition >= 0.4 && this.timingPosition <= 0.6;
      this.finish(success);
    });
    this.content.append(track, button);
  }

  private buildCount(): void {
    if (!this.activeTask) return;
    const config = this.countConfig(this.activeTask.id);
    const correct = 4 + Math.floor(Math.random() * 6);
    this.instruction.textContent = config.instruction;
    const scene = document.createElement('div');
    scene.className = `count-scene count-${config.kind}`;
    scene.setAttribute('aria-label', `${config.label}: ${correct}`);
    for (let index = 0; index < correct; index += 1) {
      const item = document.createElement('span');
      item.className = 'count-item';
      item.setAttribute('aria-hidden', 'true');
      scene.append(item);
    }
    const options = document.createElement('div');
    options.className = 'challenge-options';
    const values = this.shuffle([correct, correct + 1, Math.max(1, correct - 2)]);
    for (const value of values) {
      const button = this.createButton(String(value), 'choice-button');
      button.addEventListener('click', () => this.finish(value === correct));
      options.append(button);
    }
    this.content.append(scene, options);
  }

  private countConfig(taskId: TaskId): { kind: string; label: string; instruction: string } {
    if (taskId === 'inventoryDesks') {
      return { kind: 'desks', label: 'столов', instruction: 'Посчитай количество столов и выбери правильный ответ.' };
    }
    if (taskId === 'inventoryComputers') {
      return { kind: 'computers', label: 'компьютеров', instruction: 'Посчитай количество компьютеров и выбери правильный ответ.' };
    }
    return { kind: 'cables', label: 'проводов', instruction: 'Посчитай количество проводов и выбери правильный ответ.' };
  }

  private finish(success: boolean): void {
    if (!this.activeTask || this.finished) return;
    this.finished = true;
    const result = { success, taskId: this.activeTask.id };
    const callback = this.onResolved;
    if (this.dialog.open) this.dialog.close();
    this.clearActiveTask();
    callback?.(result);
  }

  private clearActiveTask(): void {
    this.activeTask = null;
    this.onResolved = null;
    this.finished = true;
    this.timingMarker = null;
    this.content.replaceChildren();
  }

  private updateTimer(): void {
    const text = this.remaining.toFixed(1);
    if (text !== this.lastTimerText) {
      this.timer.textContent = text;
      this.lastTimerText = text;
    }
    const seconds = Math.ceil(this.remaining);
    this.timer.setAttribute('aria-label', `Осталось ${seconds} секунды`);
    this.timer.classList.toggle('danger', this.remaining <= 1.5);
  }

  private sequenceSteps(taskId: TaskId, roleId: RoleId): string[] {
    if (taskId === 'presentation') return ['Введение', 'Решение', 'Итог'];
    if (taskId === 'it') return ['Диагностика', 'Исправление', 'Проверка'];
    if (roleId === 'stukalov') return ['Открыть макет', 'Исправить UI', 'Проверить экран'];
    return ['Открыть приложение', 'Исправить код', 'Проверить сборку'];
  }

  private createButton(label: string, className: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
  }

  private shuffle<T>(items: T[]): T[] {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1));
      [items[index], items[target]] = [items[target], items[index]];
    }
    return items;
  }

  private get(root: HTMLElement, selector: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Не найден элемент ${selector}`);
    return element;
  }
}
