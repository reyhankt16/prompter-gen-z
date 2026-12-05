import { describe, expect, it } from 'vitest';
import {
  buildRecordingFilename,
  extensionForMimeType,
  formatDuration,
  formatFileSize,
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
});
