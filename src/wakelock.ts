interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export class ScreenWakeLock {
  private sentinel: WakeLockSentinelLike | null = null;
  private active = false;

  public async enable(): Promise<void> {
    this.active = true;
    await this.acquire();
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  public async disable(): Promise<void> {
    this.active = false;
    document.removeEventListener('visibilitychange', this.handleVisibility);
    if (this.sentinel && !this.sentinel.released) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors when document is already hidden.
      }
    }
    this.sentinel = null;
  }

  private handleVisibility = (): void => {
    if (this.active && document.visibilityState === 'visible') {
      void this.acquire();
    }
  };

  private async acquire(): Promise<void> {
    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return;
    }
    try {
      this.sentinel = await nav.wakeLock.request('screen');
    } catch {
      // Unsupported or blocked by battery saver; fail silently.
    }
  }
}
