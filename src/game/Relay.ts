import qrcode from 'qrcode-generator';
import { ROLES } from './content';
import { report } from './report';
import type { RoleDefinition, RunProgress } from './types';

interface Room {
  code: string;
  phase: 'lobby' | 'ready' | 'running' | 'finished' | 'closed';
  turn: number;
  me: number;
  roles: string[];
  revision: number;
  progress: RunProgress | null;
  reason: string | null;
}
interface Command {
  action: string;
  revision?: number;
  progress?: RunProgress;
  reason?: string;
}

const key = 'borisov-relay-session';
const roleOf = (id: string) => ROLES.find(role => role.id === id) ?? ROLES[0];
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Relay {
  private dialog = el<HTMLDialogElement>('relay-dialog');
  private selector = el<HTMLSelectElement>('relay-role');
  private codeInput = el<HTMLInputElement>('relay-code');
  private token = '';
  private code = '';
  private room?: Room;
  private pending?: Command;
  private busy = false;
  private playing = false;
  private timer: number;
  private countdown = 0;
  private events = new AbortController();
  private begin: (role: RoleDefinition, progress?: RunProgress) => void;
  private menu: () => void;

  constructor(begin: Relay['begin'], menu: () => void) {
    this.begin = begin;
    this.menu = menu;
    for (const role of ROLES) this.selector.add(new Option(role.name, role.id));
    const on = (id: string, fn: () => void) =>
      el(id).addEventListener('click', fn, { signal: this.events.signal });
    on('relay-open', () => {
      const current = document.querySelector<HTMLElement>('.role-card[aria-pressed=true]')?.dataset.role;
      this.selector.value = roleOf(current ?? '').id;
      this.open();
    });
    on('relay-create', () => this.enter('create'));
    on('relay-join', () => this.enter('join'));
    on('relay-action', () => {
      if (this.room) void this.sync({ action: this.room.phase === 'lobby' ? 'start' : 'accept', revision: this.room.revision });
    });
    on('relay-close', () => {
      if (this.busy) return;
      if (this.room && !['closed', 'finished'].includes(this.room.phase)) {
        void this.sync({ action: 'leave', revision: this.room.revision });
      } else this.reset();
    });
    this.dialog.addEventListener('cancel', e => {
      if (this.code || this.busy) e.preventDefault();
    }, { signal: this.events.signal });
    const invite = new URL(location.href).searchParams.get('relay');
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (saved && (!invite || saved.code === invite)) {
        this.code = saved.code;
        this.token = saved.token;
        this.pending = saved.pending;
      }
    } catch { /* A fresh room also works without storage. */ }
    if (invite) this.codeInput.value = invite;
    if (invite || this.code) this.open();
    this.timer = window.setInterval(() => {
      if (this.code && !this.countdown && (this.playing || this.dialog.open)) void this.sync();
    }, 1200);
  }

  get active() { return this.playing; }
  get target() { return (Math.floor((this.room?.progress?.distance ?? 0) / 500) + 1) * 500; }

  submit(progress: RunProgress, reason?: string) {
    this.playing = false;
    this.pending = { action: reason ? 'finish' : 'pass', revision: this.room!.revision, progress, reason };
    this.save();
    this.open();
    el('relay-status').textContent = 'Сохраняем результат этапа…';
    void this.sync();
  }

  abandon() {
    this.playing = false;
    this.pending = { action: 'leave', revision: this.room!.revision };
    this.save();
    this.open();
    void this.sync();
  }

  dispose() {
    this.events.abort();
    clearInterval(this.timer);
    clearInterval(this.countdown);
    this.dialog.close();
  }

  private open() {
    if (!this.dialog.open) this.dialog.showModal();
  }

  private enter(action: 'join' | 'create') {
    if (this.busy) return;
    if (!this.token) this.token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    void this.sync({ action });
  }

  private save() {
    try { sessionStorage.setItem(key, JSON.stringify({ code: this.code, token: this.token, pending: this.pending })); } catch {}
  }

  private reset() {
    this.room = undefined;
    this.pending = undefined;
    this.code = this.token = '';
    this.save();
    this.dialog.close();
    el('relay-entry').hidden = false;
    el('relay-action').hidden = el('relay-invite').hidden = true;
    for (const id of ['relay-error', 'relay-status', 'relay-players']) el(id).textContent = '';
    el('relay-close').textContent = 'Назад';
    el('relay-close').hidden = false;
    const url = new URL(location.href);
    url.searchParams.delete('relay');
    history.replaceState(null, '', url);
    this.menu();
  }

  private async sync(command?: Command) {
    if (this.busy) return;
    this.busy = true;
    const checkingRunner = this.playing;
    const cmd = command ?? this.pending ?? { action: 'state' };
    try {
      const response = await fetch('/api/relay', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Player': this.token },
        body: JSON.stringify({ ...cmd, code: this.code || this.codeInput.value.trim().toUpperCase(), role: this.selector.value }),
        signal: AbortSignal.any([this.events.signal, AbortSignal.timeout(6000)]),
      });
      const state = await response.json();
      if (checkingRunner && !this.playing) return; // A checkpoint was queued while polling.
      if (checkingRunner && response.ok && state.phase === 'running' && state.revision === this.room?.revision) return;
      if (checkingRunner && (response.ok || response.status === 404 || response.status === 403)) {
        this.playing = false;
        this.menu();
        this.open();
      }
      if (!response.ok) {
        if (response.status === 404 || response.status === 403) {
          this.room = undefined;
          this.code = '';
          this.pending = undefined;
          this.save();
          el('relay-close').hidden = false;
          el('relay-close').textContent = 'Назад';
          el('relay-action').hidden = true;
        }
        throw new Error(state.error);
      }
      if (cmd.action === 'leave') { this.reset(); return; }
      this.room = state;
      this.code = state.code;
      this.pending = undefined;
      this.save();
      el('relay-error').textContent = '';
      this.render(state);
    } catch (e) {
      if (!this.events.signal.aborted) el('relay-error').textContent =
        e instanceof Error && e.message && !(e instanceof TypeError || e instanceof DOMException || e instanceof SyntaxError)
          ? e.message : 'Нет связи с сервером. Проверьте подключение.';
    } finally { this.busy = false; }
  }

  private render(r: Room) {
    el('relay-entry').hidden = true;
    const invite = el('relay-invite');
    invite.hidden = r.phase !== 'lobby';
    const link = el<HTMLAnchorElement>('relay-link');
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('relay', r.code);
    if (!invite.hidden && link.href !== url.href) {
      link.href = url.href;
      link.textContent = `Приглашение · код ${r.code}`;
      const qr = qrcode(0, 'M');
      qr.addData(url.href);
      qr.make();
      el<HTMLImageElement>('relay-qr').src = qr.createDataURL(5);
    }
    const names = r.roles.map(id => roleOf(id).shortName);
    el('relay-players').textContent = names.join(' → ');
    const mine = r.turn === r.me;
    const action = el<HTMLButtonElement>('relay-action');
    action.hidden = true;
    const close = el<HTMLButtonElement>('relay-close');
    close.hidden = false;
    close.textContent = r.phase === 'lobby' ? 'Выйти из комнаты' : 'Завершить эстафету для всех';
    const status = el('relay-status');
    if (r.phase === 'lobby') {
      status.textContent = r.me === 0 ? 'Пригласите коллегу. Передача каждые 500 м.' : 'Ждём старта от организатора.';
      action.hidden = r.me !== 0 || names.length < 2;
      action.textContent = 'Начать эстафету';
    } else if (r.phase === 'finished' || r.phase === 'closed') {
      status.textContent = r.progress && r.phase === 'finished'
        ? `Командный счёт: ${Math.floor(r.progress.distance) + 100 * r.progress.completedTasks}. ${report(names.join(', '), r.progress, r.reason!)}`
        : 'Эстафета завершена участником.';
      close.textContent = 'В меню';
    } else if (mine && r.phase === 'running') {
      close.hidden = true;
      let seconds = 3;
      status.textContent = `На старт! ${seconds}`;
      this.countdown = window.setInterval(() => {
        if (--seconds > 0) { status.textContent = `На старт! ${seconds}`; return; }
        clearInterval(this.countdown);
        this.countdown = 0;
        this.playing = true;
        this.dialog.close();
        this.begin(roleOf(r.roles[r.me]), r.progress ?? undefined);
      }, 1000);
    } else {
      const distance = Math.floor(r.progress?.distance ?? 0);
      status.textContent = `${distance} м · ${names[r.turn]}${r.phase === 'ready' ? ', твой выход!' : ' на дистанции.'}`;
      action.hidden = !mine || r.phase !== 'ready';
      action.textContent = 'Принять смену';
    }
  }
}
