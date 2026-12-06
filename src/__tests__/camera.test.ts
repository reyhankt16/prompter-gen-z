import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatResolutionTier,
  listMediaDevices,
  startCamera
} from '../camera';

describe('camera and audio helpers', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requests 4K 60fps constraints and reads actual track settings', async () => {
    const videoTrack = {
      label: 'Back Ultra Wide',
      stop: vi.fn(),
      getSettings: () => ({
        width: 3840,
        height: 2160,
        frameRate: 59.94,
        facingMode: 'environment',
        deviceId: 'cam-4k'
      })
    };
    const audioTrack = {
      label: 'USB-C Mic',
      stop: vi.fn(),
      getSettings: () => ({ deviceId: 'mic-usb' })
    };
    const fakeStream = {
      getTracks: () => [videoTrack, audioTrack],
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => [audioTrack]
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });

    const videoEl = document.createElement('video');
    const result = await startCamera(videoEl, {
      facingMode: 'environment',
      resolution: '4k',
      fps: 60,
      audioEnabled: true,
      audioInputId: 'mic-usb',
      voiceEnhancement: false
    });

    expect(getUserMedia).toHaveBeenCalledWith({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 60 }
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        deviceId: { exact: 'mic-usb' }
      }
    });
    expect(result.hasAudio).toBe(true);
    expect(result.actual).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      facingMode: 'environment',
      cameraLabel: 'Back Ultra Wide',
      micLabel: 'USB-C Mic',
      videoDeviceId: 'cam-4k',
      audioDeviceId: 'mic-usb'
    });
    expect(formatResolutionTier(3840, 2160)).toBe('4K');
    expect(formatResolutionTier(1080, 1920)).toBe('1080p');
  });

  it('falls back down resolution ladder on OverconstrainedError without failing camera', async () => {
    const videoTrack = {
      label: 'Front Cam',
      stop: vi.fn(),
      getSettings: () => ({ width: 1280, height: 720, frameRate: 30, facingMode: 'user' })
    };
    const fakeStream = {
      getTracks: () => [videoTrack],
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => []
    } as unknown as MediaStream;

    const overconstrained = new DOMException('Overconstrained', 'OverconstrainedError');
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overconstrained) // 4k 60
      .mockRejectedValueOnce(overconstrained) // 4k 30
      .mockRejectedValueOnce(overconstrained) // 4k default fps
      .mockRejectedValueOnce(overconstrained) // 1080p 60
      .mockRejectedValueOnce(overconstrained) // 1080p 30
      .mockRejectedValueOnce(overconstrained) // 1080p default fps
      .mockResolvedValueOnce(fakeStream); // 720p 60 -> succeeds

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });

    const videoEl = document.createElement('video');
    const result = await startCamera(videoEl, {
      facingMode: 'user',
      resolution: '4k',
      fps: 60,
      audioEnabled: false
    });

    expect(result.stream).toBe(fakeStream);
    expect(result.audioMutedBySetting).toBe(true);
    expect(result.actual?.width).toBe(1280);
    expect(result.actual?.height).toBe(720);
  });

  it('retries video-only and returns audioErrorMessage when mic permission is denied', async () => {
    const videoTrack = {
      label: 'Front Cam',
      stop: vi.fn(),
      getSettings: () => ({ width: 1920, height: 1080, frameRate: 30 })
    };
    const videoOnlyStream = {
      getTracks: () => [videoTrack],
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => []
    } as unknown as MediaStream;

    const micDenied = new DOMException('Permission denied', 'NotAllowedError');
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(micDenied)
      .mockResolvedValueOnce(videoOnlyStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });

    const videoEl = document.createElement('video');
    const result = await startCamera(videoEl, {
      facingMode: 'user',
      resolution: '1080p',
      fps: 30,
      audioEnabled: true
    });

    expect(result.stream).toBe(videoOnlyStream);
    expect(result.hasAudio).toBe(false);
    expect(result.audioMutedBySetting).toBe(false);
    expect(result.audioErrorMessage).toContain('Izin mikrofon ditolak');
  });

  it('lists videoinput, audioinput, and audiooutput devices cleanly', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { deviceId: 'cam-1', kind: 'videoinput', label: 'Front Camera' },
          { deviceId: 'cam-2', kind: 'videoinput', label: 'Back Camera' },
          { deviceId: 'mic-1', kind: 'audioinput', label: '' },
          { deviceId: 'spk-1', kind: 'audiooutput', label: 'AirPods' },
          { deviceId: '', kind: 'audioinput', label: 'Ignored empty id' }
        ])
      },
      configurable: true
    });

    const inventory = await listMediaDevices();
    expect(inventory.cameras).toHaveLength(2);
    expect(inventory.microphones).toEqual([
      { deviceId: 'mic-1', kind: 'audioinput', label: 'Mikrofon 1' }
    ]);
    expect(inventory.speakers).toEqual([
      { deviceId: 'spk-1', kind: 'audiooutput', label: 'AirPods' }
    ]);
  });
});
