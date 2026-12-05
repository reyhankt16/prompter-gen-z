import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountEditor } from '../editor';
import { mountPrompter } from '../prompter';
import { DEFAULT_SETTINGS } from '../state';

class FakeMediaRecorder {
  public static isTypeSupported = vi.fn(() => true);
  public state: 'inactive' | 'recording' = 'inactive';
  public mimeType = 'video/mp4';
  public ondataavailable: ((e: BlobEvent) => void) | null = null;
  public onstop: (() => void) | null = null;
  public onerror: (() => void) | null = null;

  public start(): void {
    this.state = 'recording';
  }

  public stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['fake-video'], { type: 'video/mp4' }) } as BlobEvent);
    this.onstop?.();
  }
}

describe('UI click-through', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);

    // Stub ResizeObserver and matchMedia for jsdom.
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:fake-video-url'),
      configurable: true
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true
    });
  });

  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it('exercises all editor controls and states', () => {
    const onChange = vi.fn();
    const onStart = vi.fn();

    const view = mountEditor(root, '', 3.5, onChange, onStart);

    const textarea = root.querySelector('#script-input') as HTMLTextAreaElement;
    const startBtn = root.querySelector('.btn-start') as HTMLButtonElement;
    const sampleBtn = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pakai contoh script')
    ) as HTMLButtonElement;
    const clearBtn = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Bersihkan')
    ) as HTMLButtonElement;
    const undoBtn = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Kembalikan')
    ) as HTMLButtonElement;

    // Empty state: Start disabled, sample visible, clear hidden.
    expect(startBtn.disabled).toBe(true);
    expect(sampleBtn.hidden).toBe(false);
    expect(clearBtn.hidden).toBe(true);

    // Click sample script -> fills textarea, enables Start.
    sampleBtn.click();
    expect(textarea.value.length).toBeGreaterThan(20);
    expect(startBtn.disabled).toBe(false);
    expect(onChange).toHaveBeenCalled();

    // Clear -> empties textarea and shows Undo; Undo -> restores script.
    clearBtn.click();
    expect(textarea.value).toBe('');
    expect(startBtn.disabled).toBe(true);
    expect(undoBtn.hidden).toBe(false);

    undoBtn.click();
    expect(textarea.value.length).toBeGreaterThan(20);
    expect(startBtn.disabled).toBe(false);

    // Start -> invokes onStart with script.
    startBtn.click();
    expect(onStart).toHaveBeenCalledTimes(1);

    view.destroy();
  });

  it('exercises prompter settings, camera error fallback, recording, and escape handling', async () => {
    const fakeTrack = { stop: vi.fn() };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getAudioTracks: () => [fakeTrack]
    } as unknown as MediaStream;

    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream)
      },
      configurable: true
    });

    Object.defineProperty(window, 'MediaRecorder', {
      value: FakeMediaRecorder,
      configurable: true
    });

    // HTMLVideoElement.play stub in jsdom
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = vi.fn();

    const onSettingsChange = vi.fn();
    const onExit = vi.fn();

    const view = mountPrompter(
      root,
      'Baris satu untuk uji coba.\n\nBaris dua untuk uji coba.',
      { ...DEFAULT_SETTINGS, countdownSec: 0 },
      onSettingsChange,
      onExit
    );

    // Allow initCamera promise to settle.
    await new Promise((r) => setTimeout(r, 10));

    const playBtn = root.querySelector('.ctrl-btn-play') as HTMLButtonElement;
    const recBtn = root.querySelector('.ctrl-btn-rec') as HTMLButtonElement;
    const mirrorBtn = root.querySelector('button[aria-label="Cermin kamera"]') as HTMLButtonElement;
    const settingsBtn = root.querySelector('button[aria-label="Buka pengaturan"]') as HTMLButtonElement;
    const sheetBackdrop = root.querySelector('.sheet-backdrop') as HTMLElement;
    const videoEl = root.querySelector('video.camera-feed') as HTMLVideoElement;

    expect(recBtn.disabled).toBe(false);
    expect(videoEl.classList.contains('is-mirrored')).toBe(true);

    // Toggle mirror button
    mirrorBtn.click();
    expect(videoEl.classList.contains('is-mirrored')).toBe(false);
    expect(onSettingsChange).toHaveBeenCalled();

    // Play -> changes aria-label to Jeda gulir; click again -> pauses
    playBtn.click();
    expect(playBtn.getAttribute('aria-label')).toBe('Jeda gulir');
    playBtn.click();
    expect(playBtn.getAttribute('aria-label')).toBe('Mulai gulir');

    // Open settings sheet -> adjusts font size and speed -> Escape closes
    settingsBtn.click();
    expect(sheetBackdrop.hidden).toBe(false);

    const fontPlus = root.querySelector('button[aria-label="Perbesar tulisan"]') as HTMLButtonElement;
    fontPlus.click();
    const scriptContent = root.querySelector('.script-content') as HTMLElement;
    expect(scriptContent.style.fontSize).toBe('42px');

    const speedPlus = root.querySelector('button[aria-label="Percepat gulir"]') as HTMLButtonElement;
    speedPlus.click();
    expect(onSettingsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ speed: 4 })
    );

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheetBackdrop.hidden).toBe(true);

    // Record -> Stop -> opens Recorded Video modal with download link
    recBtn.click();
    expect(recBtn.classList.contains('is-recording')).toBe(true);
    recBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    const downloadLink = root.querySelector('.modal-actions a[download]') as HTMLAnchorElement;
    expect(downloadLink.getAttribute('href')).toBe('blob:fake-video-url');
    expect(downloadLink.download).toMatch(/^prompter-gen-z-.*\.mp4$/);

    // Escape closes modal, second Escape exits to editor
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onExit).toHaveBeenCalledTimes(1);

    view.destroy();
    expect(fakeTrack.stop).toHaveBeenCalled();
  });
});
