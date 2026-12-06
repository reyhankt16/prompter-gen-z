import { describe, expect, it, vi } from 'vitest';
import {
  VideoRecorder,
  buildRecordingFilename,
  extensionForMimeType,
  formatDuration,
  formatFileSize,
  selectBitratePreset,
  selectSupportedMimeType
} from '../recorder';

describe('recorder helpers', () => {
  it('prefers mp4 when supported (iOS Safari) and falls back to webm', () => {
    const iosMime = selectSupportedMimeType((m) => m.startsWith('video/mp4'));
    expect(iosMime).toContain('video/mp4');
    expect(extensionForMimeType(iosMime)).toBe('mp4');

    const androidMime = selectSupportedMimeType((m) => m === 'video/webm;codecs=vp8,opus');
    expect(androidMime).toBe('video/webm;codecs=vp8,opus');
    expect(extensionForMimeType(androidMime)).toBe('webm');
  });

  it('formats duration, file size, and filename cleanly', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(75)).toBe('01:15');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0 MB');

    const filename = buildRecordingFilename('mp4', new Date(2026, 11, 5, 13, 5, 9));
    expect(filename).toBe('prompter-gen-z-20261205-130509.mp4');
  });

  it('selects proportional bitrates for 720p, 1080p, and 4K (including portrait)', () => {
    expect(selectBitratePreset(1280, 720)).toEqual({
      videoBitsPerSecond: 5_000_000,
      audioBitsPerSecond: 128_000
    });
    expect(selectBitratePreset(1080, 1920)).toEqual({
      videoBitsPerSecond: 10_000_000,
      audioBitsPerSecond: 128_000
    });
    expect(selectBitratePreset(2160, 3840)).toEqual({
      videoBitsPerSecond: 22_000_000,
      audioBitsPerSecond: 128_000
    });
  });

  it('passes bitrate options, falls back when rejected, and includes audio/resolution metadata', async () => {
    const receivedOptions: MediaRecorderOptions[] = [];
    class FallbackRecorder {
      public static isTypeSupported = () => true;
      public state: 'inactive' | 'recording' = 'inactive';
      public mimeType = 'video/mp4';
      public ondataavailable: ((e: BlobEvent) => void) | null = null;
      public onstop: (() => void) | null = null;
      public onerror: (() => void) | null = null;

      constructor(_stream: MediaStream, opts: MediaRecorderOptions = {}) {
        receivedOptions.push(opts);
        if (opts.videoBitsPerSecond) {
          throw new Error('Bitrate unsupported');
        }
      }

      start(): void {
        this.state = 'recording';
      }

      stop(): void {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['abc'], { type: 'video/mp4' }) } as BlobEvent);
        this.onstop?.();
      }
    }

    Object.defineProperty(window, 'MediaRecorder', {
      value: FallbackRecorder,
      configurable: true
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:rec-1'),
      configurable: true
    });

    const stream = {
      getVideoTracks: () => [{ getSettings: () => ({ width: 3840, height: 2160 }) }],
      getAudioTracks: () => [{ id: 'a1' }]
    } as unknown as MediaStream;

    const recorder = new VideoRecorder();
    recorder.start(stream, () => {});
    const video = await recorder.stop();

    expect(receivedOptions[0].videoBitsPerSecond).toBe(22_000_000);
    expect(receivedOptions[0].audioBitsPerSecond).toBe(128_000);
    expect(receivedOptions[1]).toEqual({ mimeType: 'video/mp4;codecs=avc1,mp4a.40.2' });
    expect(video.hasAudio).toBe(true);
    expect(video.width).toBe(3840);
    expect(video.height).toBe(2160);
  });
});
