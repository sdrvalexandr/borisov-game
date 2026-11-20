import { SOUND_KEY } from './config';

export type SoundName = 'lane' | 'jump' | 'slide' | 'collision' | 'success' | 'fail' | 'caught';

export class SoundManager {
  private context: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem(SOUND_KEY) === 'off';
    } catch {
      this.muted = false;
    }
  }

  unlock(): void {
    if (this.muted || !('AudioContext' in window)) return;
    try {
      if (!this.context) this.context = new AudioContext();
      if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
    } catch {
      this.context = null;
    }
  }

  play(name: SoundName): void {
    if (this.muted) return;
    this.unlock();
    const context = this.context;
    if (!context || context.state !== 'running') return;
    const settings: Record<SoundName, { frequency: number; end: number; duration: number; type: OscillatorType }> = {
      lane: { frequency: 180, end: 130, duration: 0.055, type: 'square' },
      jump: { frequency: 240, end: 520, duration: 0.13, type: 'square' },
      slide: { frequency: 150, end: 85, duration: 0.12, type: 'sawtooth' },
      collision: { frequency: 120, end: 48, duration: 0.24, type: 'sawtooth' },
      success: { frequency: 420, end: 840, duration: 0.22, type: 'square' },
      fail: { frequency: 190, end: 72, duration: 0.3, type: 'triangle' },
      caught: { frequency: 130, end: 42, duration: 0.55, type: 'sawtooth' },
    };
    const sound = settings[name];
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = sound.type;
    oscillator.frequency.setValueAtTime(sound.frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(sound.end, now + sound.duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(name === 'caught' ? 0.08 : 0.045, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + sound.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.addEventListener('ended', () => {
      oscillator.disconnect();
      gain.disconnect();
    }, { once: true });
    oscillator.start(now);
    oscillator.stop(now + sound.duration + 0.02);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(SOUND_KEY, this.muted ? 'off' : 'on');
    } catch {}
    if (!this.muted) this.unlock();
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  dispose(): void {
    if (this.context) void this.context.close().catch(() => undefined);
    this.context = null;
  }
}
