import type {
  CanvasImageSourceLike,
  OffscreenCanvasLike,
  PlatformAdapter,
  SfxType
} from './PlatformAdapter';

export class WebPlatformAdapter implements PlatformAdapter {
  public readonly logicalWidth = 375;
  public readonly logicalHeight = 812;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audioCtx: AudioContext | null = null;
  private pointerHandlers: Array<(x: number, y: number) => void> = [];

  constructor(canvasId = 'gameCanvas') {
    const el = document.getElementById(canvasId);
    if (!(el instanceof HTMLCanvasElement)) {
      throw new Error(`Canvas #${canvasId} not found`);
    }
    this.canvas = el;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to get 2D rendering context');
    }
    this.ctx = ctx;
    this.setupHiDPI();
    this.bindInput();
  }

  private setupHiDPI(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = this.logicalWidth * dpr;
    this.canvas.height = this.logicalHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private bindInput(): void {
    const toLogical = (clientX: number, clientY: number) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * this.logicalWidth;
      const y = ((clientY - rect.top) / rect.height) * this.logicalHeight;
      return { x, y };
    };

    const handlePointer = (clientX: number, clientY: number) => {
      this.ensureAudioUnlocked();
      const { x, y } = toLogical(clientX, clientY);
      for (const h of this.pointerHandlers) {
        h(x, y);
      }
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handlePointer(e.clientX, e.clientY);
    });
  }

  private ensureAudioUnlocked(): void {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
  }

  public getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  public createOffscreenCanvas(width: number, height: number): OffscreenCanvasLike {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }

  public loadImage(src: string): Promise<CanvasImageSourceLike | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  public onPointerDown(handler: (x: number, y: number) => void): void {
    this.pointerHandlers.push(handler);
  }

  public requestAnimationFrame(cb: (timestamp: number) => void): number {
    return window.requestAnimationFrame(cb);
  }

  public isNativeAdSupported(): boolean {
    return false;
  }

  public playSfx(type: SfxType): void {
    this.ensureAudioUnlocked();
    const ctx = this.audioCtx;
    if (!ctx) return;

    const now = ctx.currentTime;
    switch (type) {
      case 'click':
        this.playTone(ctx, 520, 680, 0.06, 'sine', 0.12, now);
        break;
      case 'blocked':
        this.playTone(ctx, 190, 120, 0.14, 'triangle', 0.18, now);
        break;
      case 'shear':
        // 剪毛噗嗤声：短促白噪声 + 轻快上扬音
        this.playNoiseBurst(ctx, 0.14, 0.14, now);
        this.playTone(ctx, 420, 760, 0.12, 'sine', 0.1, now + 0.02);
        break;
      case 'basket_in':
        this.playTone(ctx, 660, 880, 0.1, 'sine', 0.14, now);
        break;
      case 'basket_done':
        this.playTone(ctx, 523.25, 523.25, 0.09, 'triangle', 0.15, now);
        this.playTone(ctx, 659.25, 659.25, 0.09, 'triangle', 0.15, now + 0.08);
        this.playTone(ctx, 783.99, 1046.5, 0.18, 'triangle', 0.16, now + 0.16);
        break;
      case 'win': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          this.playTone(ctx, freq, freq * 1.02, 0.16, 'triangle', 0.16, now + idx * 0.1);
        });
        break;
      }
      case 'fail':
        this.playTone(ctx, 320, 220, 0.22, 'sawtooth', 0.09, now);
        this.playTone(ctx, 220, 150, 0.28, 'sawtooth', 0.08, now + 0.18);
        break;
      case 'prop':
        this.playTone(ctx, 440, 880, 0.16, 'sine', 0.15, now);
        break;
      case 'wake':
        this.playTone(ctx, 480, 720, 0.12, 'sine', 0.12, now);
        break;
    }
  }

  private playTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoiseBurst(ctx: AudioContext, duration: number, volume: number, startTime: number): void {
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(startTime);
    noise.stop(startTime + duration);
  }
}
