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

  it('exercises prompter settings, camera/audio controls, recording lock, and escape handling', async () => {
    const fakeVideoTrack = {
      label: 'Front HD',
      stop: vi.fn(),
      getCapabilities: () => ({
        width: { max: 1920 },
        height: { max: 1080 },
        frameRate: { max: 30 }
      }),
      getSettings: () => ({ width: 1920, height: 1080, frameRate: 30, facingMode: 'user' })
    };
    const fakeAudioTrack = {
      label: 'Built-in Mic',
      stop: vi.fn(),
      getSettings: () => ({ deviceId: 'mic-default' })
    };
    const fakeStream = {
      getTracks: () => [fakeVideoTrack, fakeAudioTrack],
      getVideoTracks: () => [fakeVideoTrack],
      getAudioTracks: () => [fakeAudioTrack]
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          { deviceId: 'cam-1', kind: 'videoinput', label: 'Kamera Depan' },
          { deviceId: 'cam-2', kind: 'videoinput', label: 'Kamera Belakang' },
          { deviceId: 'mic-1', kind: 'audioinput', label: 'Mic Eksternal' }
        ])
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
    await new Promise((r) => setTimeout(r, 15));

    const playBtn = root.querySelector('.ctrl-btn-play') as HTMLButtonElement;
    const recBtn = root.querySelector('.ctrl-btn-rec') as HTMLButtonElement;
    const mirrorBtn = root.querySelector('button[aria-label="Cermin kamera"]') as HTMLButtonElement;
    const gridBtn = root.querySelector('button[aria-label="Garis bantu grid 3x3"]') as HTMLButtonElement;
    const settingsBtn = root.querySelector('button[aria-label="Buka pengaturan"]') as HTMLButtonElement;
    const sheetBackdrop = root.querySelector('.sheet-backdrop') as HTMLElement;
    const initialVideoEl = root.querySelector('video.camera-feed') as HTMLVideoElement;
    const cameraGrid = root.querySelector('.camera-grid') as HTMLElement;
    const camStatusPill = root.querySelector('.cam-status-pill') as HTMLElement;

    expect(recBtn.disabled).toBe(false);
    expect(initialVideoEl.classList.contains('is-mirrored')).toBe(true);
    expect(initialVideoEl.hasAttribute('width')).toBe(false);
    expect(initialVideoEl.hasAttribute('height')).toBe(false);
    expect(cameraGrid.hidden).toBe(false);
    expect(cameraGrid.querySelectorAll('.camera-grid-line')).toHaveLength(4);
    expect(gridBtn.getAttribute('aria-pressed')).toBe('true');
    expect(camStatusPill.hidden).toBe(false);
    expect(camStatusPill.textContent).toContain('1080p');

    // Toggle 3x3 grid button
    gridBtn.click();
    expect(cameraGrid.hidden).toBe(true);
    expect(gridBtn.getAttribute('aria-pressed')).toBe('false');
    gridBtn.click();
    expect(cameraGrid.hidden).toBe(false);

    // Toggle mirror button
    mirrorBtn.click();
    expect(initialVideoEl.classList.contains('is-mirrored')).toBe(false);
    expect(onSettingsChange).toHaveBeenCalled();

    // Play -> changes aria-label to Jeda gulir; click again -> pauses
    playBtn.click();
    expect(playBtn.getAttribute('aria-label')).toBe('Jeda gulir');
    playBtn.click();
    expect(playBtn.getAttribute('aria-label')).toBe('Mulai gulir');

    // Open settings sheet -> adjusts font, speed, camera lens, resolution (2K / 4K), grid, and mic
    settingsBtn.click();
    await new Promise((r) => setTimeout(r, 10));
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

    // Switching to back camera replaces <video> cleanly and disables mirror automatically
    const backLensBtn = Array.from(root.querySelectorAll('.seg-btn')).find(
      (b) => b.textContent === 'Belakang'
    ) as HTMLButtonElement;
    backLensBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    const swappedVideoEl = root.querySelector('video.camera-feed') as HTMLVideoElement;
    expect(swappedVideoEl).not.toBe(initialVideoEl);
    expect(swappedVideoEl.classList.contains('is-mirrored')).toBe(false);
    expect(swappedVideoEl.hasAttribute('width')).toBe(false);
    expect(swappedVideoEl.hasAttribute('height')).toBe(false);
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ cameraFacing: 'environment', mirrorCamera: false })
    );

    // Switch resolution to 2K and 4K (720p button should no longer exist)
    const segButtons = Array.from(root.querySelectorAll('.seg-btn'));
    expect(segButtons.some((b) => b.textContent === '720p')).toBe(false);

    const res2kBtn = segButtons.find((b) => b.textContent === '2K') as HTMLButtonElement;
    res2kBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ videoResolution: '2k' })
    );

    const res4kBtn = segButtons.find((b) => b.textContent === '4K') as HTMLButtonElement;
    res4kBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ videoResolution: '4k' })
    );

    // Toggle grid via settings checkbox
    const gridCheckbox = root.querySelector('#ctrl-grid') as HTMLInputElement;
    expect(gridCheckbox.checked).toBe(true);
    gridCheckbox.checked = false;
    gridCheckbox.dispatchEvent(new Event('change'));
    expect(cameraGrid.hidden).toBe(true);
    gridCheckbox.checked = true;
    gridCheckbox.dispatchEvent(new Event('change'));
    expect(cameraGrid.hidden).toBe(false);

    // Select external mic
    const micSelect = root.querySelector('#ctrl-audio-input') as HTMLSelectElement;
    expect(micSelect.options.length).toBe(2);
    micSelect.value = 'mic-1';
    micSelect.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 10));
    expect(onSettingsChange).toHaveBeenCalledWith(
      expect.objectContaining({ audioInputId: 'mic-1' })
    );

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheetBackdrop.hidden).toBe(true);

    // Record -> locks camera/audio controls (while grid remains usable) -> Stop -> opens Recorded Video modal
    recBtn.click();
    expect(recBtn.classList.contains('is-recording')).toBe(true);
    expect(res4kBtn.disabled).toBe(true);
    expect(micSelect.disabled).toBe(true);
    expect(gridBtn.disabled).toBe(false);

    recBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(res4kBtn.disabled).toBe(false);

    const downloadLink = root.querySelector('.modal-actions a[download]') as HTMLAnchorElement;
    const recordedMeta = root.querySelector('.recorded-meta') as HTMLElement;
    expect(downloadLink.getAttribute('href')).toBe('blob:fake-video-url');
    expect(downloadLink.download).toMatch(/^prompter-gen-z-.*\.mp4$/);
    expect(recordedMeta.textContent).toContain('1920x1080');
    expect(recordedMeta.textContent).toContain('30fps');
    expect(recordedMeta.textContent).toContain('Dengan suara');

    // Escape closes modal, second Escape exits to editor
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onExit).toHaveBeenCalledTimes(1);

    view.destroy();
    expect(fakeVideoTrack.stop).toHaveBeenCalled();
    expect(fakeAudioTrack.stop).toHaveBeenCalled();
  });

  it('shows Aktifkan Mic action when mic fails and retries on click', async () => {
    const fakeVideoTrack = {
      label: 'Front HD',
      stop: vi.fn(),
      getSettings: () => ({ width: 1280, height: 720, frameRate: 30 })
    };
    const fakeAudioTrack = {
      label: 'Mic',
      stop: vi.fn(),
      getSettings: () => ({ deviceId: 'mic-1' })
    };
    const videoOnlyStream = {
      getTracks: () => [fakeVideoTrack],
      getVideoTracks: () => [fakeVideoTrack],
      getAudioTracks: () => []
    } as unknown as MediaStream;
    const fullStream = {
      getTracks: () => [fakeVideoTrack, fakeAudioTrack],
      getVideoTracks: () => [fakeVideoTrack],
      getAudioTracks: () => [fakeAudioTrack]
    } as unknown as MediaStream;

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce(videoOnlyStream)
      .mockResolvedValueOnce(fullStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = vi.fn();

    const view = mountPrompter(
      root,
      'Uji coba mic',
      { ...DEFAULT_SETTINGS, countdownSec: 0 },
      vi.fn(),
      vi.fn()
    );

    await new Promise((r) => setTimeout(r, 15));

    const enableMicBtn = Array.from(root.querySelectorAll('button')).find(
      (b) => b.textContent === 'Aktifkan Mic'
    ) as HTMLButtonElement;
    expect(enableMicBtn.closest('.status-card')?.hasAttribute('hidden')).toBe(false);

    enableMicBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(enableMicBtn.closest('.status-card')?.hasAttribute('hidden')).toBe(true);

    view.destroy();
  });
});
