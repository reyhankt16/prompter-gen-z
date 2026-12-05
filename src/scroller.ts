export interface ScrollerCallbacks {
  onOffsetChange: (offset: number, progress: number) => void;
  onReachEnd: () => void;
}

/**
 * Computes scroll velocity in CSS pixels per second, scaled with font size so
 * reading cadence in lines/sec stays consistent across text sizes.
 */
export function computeSpeedPxPerSec(speedLevel: number, fontSize: number): number {
  const clampedSpeed = Math.min(10, Math.max(1, speedLevel));
  const clampedFont = Math.min(96, Math.max(20, fontSize));
  const basePxPerSec = 14 + (clampedSpeed - 1) * 16.2;
  return basePxPerSec * (clampedFont / 40);
}

/**
 * Preserves relative reading position when viewport or font dimensions change.
 */
export function remapOffsetOnResize(
  currentOffset: number,
  oldMaxOffset: number,
  newMaxOffset: number
): number {
  if (newMaxOffset <= 0) {
    return 0;
  }
  if (oldMaxOffset <= 0) {
    return Math.min(newMaxOffset, Math.max(0, currentOffset));
  }
  const ratio = Math.min(1, Math.max(0, currentOffset / oldMaxOffset));
  return ratio * newMaxOffset;
}

export class TeleprompterScroller {
  private offset = 0;
  private maxOffset = 0;
  private speedLevel = 3.5;
  private fontSize = 38;
  private playing = false;
  private rafId: number | null = null;
  private lastTimeMs: number | null = null;
  private callbacks: ScrollerCallbacks;

  constructor(callbacks: ScrollerCallbacks) {
    this.callbacks = callbacks;
  }

  public setConfig(speedLevel: number, fontSize: number): void {
    this.speedLevel = speedLevel;
    this.fontSize = fontSize;
  }

  public setMaxOffset(nextMax: number, preserveRatio = true): void {
    const safeNextMax = Math.max(0, nextMax);
    if (preserveRatio) {
      this.offset = remapOffsetOnResize(this.offset, this.maxOffset, safeNextMax);
    } else {
      this.offset = Math.min(safeNextMax, Math.max(0, this.offset));
    }
    this.maxOffset = safeNextMax;
    this.emit();
  }

  public getOffset(): number {
    return this.offset;
  }

  public getMaxOffset(): number {
    return this.maxOffset;
  }

  public getProgress(): number {
    if (this.maxOffset <= 0) {
      return 0;
    }
    return Math.min(1, Math.max(0, this.offset / this.maxOffset));
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public isAtEnd(): boolean {
    return this.maxOffset > 0 && this.offset >= this.maxOffset - 0.5;
  }

  public setOffset(nextOffset: number): void {
    this.offset = Math.min(this.maxOffset, Math.max(0, nextOffset));
    this.emit();
  }

  public scrollBy(deltaPx: number): void {
    this.setOffset(this.offset + deltaPx);
  }

  public reset(): void {
    this.pause();
    this.offset = 0;
    this.emit();
  }

  public play(): void {
    if (this.playing) {
      return;
    }
    if (this.isAtEnd()) {
      this.offset = 0;
      this.emit();
    }
    this.playing = true;
    this.lastTimeMs = null;
    this.scheduleFrame();
  }

  public pause(): void {
    this.playing = false;
    this.lastTimeMs = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Advances scroll state by elapsed milliseconds. Exposed for deterministic testing.
   */
  public advance(dtMs: number): void {
    if (!this.playing || this.maxOffset <= 0) {
      return;
    }
    // Clamp frame delta to avoid large jumps after tab suspension.
    const clampedDt = Math.min(100, Math.max(0, dtMs));
    const velocity = computeSpeedPxPerSec(this.speedLevel, this.fontSize);
    const next = this.offset + velocity * (clampedDt / 1000);

    if (next >= this.maxOffset) {
      this.offset = this.maxOffset;
      this.pause();
      this.emit();
      this.callbacks.onReachEnd();
      return;
    }

    this.offset = next;
    this.emit();
  }

  public destroy(): void {
    this.pause();
  }

  private scheduleFrame(): void {
    this.rafId = requestAnimationFrame((now) => {
      if (!this.playing) {
        return;
      }
      if (this.lastTimeMs !== null) {
        this.advance(now - this.lastTimeMs);
      }
      this.lastTimeMs = now;
      if (this.playing) {
        this.scheduleFrame();
      }
    });
  }

  private emit(): void {
    this.callbacks.onOffsetChange(this.offset, this.getProgress());
  }
}
