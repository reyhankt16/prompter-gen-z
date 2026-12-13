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

  it('requests strict 4K 60fps constraints, reads capabilities, and avoids setting video width/height attributes', async () => {
    const videoTrack = {
      label: 'Back Main',
      stop: vi.fn(),
      getCapabilities: () => ({
        width: { max: 3840 },
        height: { max: 2160 },
        frameRate: { max: 60 }
      }),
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
      value: {
        getUserMedia,
        getSupportedConstraints: () => ({ resizeMode: true })
      },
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
        width: { min: 3456, ideal: 3840 },
        height: { min: 1944, ideal: 2160 },
        frameRate: { min: 55, ideal: 60 },
        resizeMode: 'none'
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        deviceId: { exact: 'mic-usb' }
      }
    });
    expect(videoEl.hasAttribute('width')).toBe(false);
    expect(videoEl.hasAttribute('height')).toBe(false);
    expect(result.hasAudio).toBe(true);
    expect(result.actual).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      facingMode: 'environment',
      cameraLabel: 'Back Main',
      micLabel: 'USB-C Mic',
      videoDeviceId: 'cam-4k',
      audioDeviceId: 'mic-usb',
      capabilities: {
        maxWidth: 3840,
        maxHeight: 2160,
        maxFps: 60,
        supportedResolutions: ['1080p', '2k', '4k'],
        supports60fps: true
      },
      mismatchNote: null
    });
    expect(formatResolutionTier(3840, 2160)).toBe('4K');
    expect(formatResolutionTier(2560, 1440)).toBe('2K');
    expect(formatResolutionTier(1440, 2560)).toBe('2K');
    expect(formatResolutionTier(1080, 1920)).toBe('1080p');
  });

  it('prioritizes 60fps down to 2K/1080p before falling back to 30fps on OverconstrainedError', async () => {
    const videoTrack = {
      label: 'Back Main',
      stop: vi.fn(),
      getCapabilities: () => ({
        width: { max: 3840 },
        height: { max: 2160 },
        frameRate: { max: 60 }
      }),
      getSettings: () => ({ width: 1920, height: 1080, frameRate: 60, facingMode: 'environment' })
    };
    const fakeStream = {
      getTracks: () => [videoTrack],
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => []
    } as unknown as MediaStream;

    const overconstrained = new DOMException('Overconstrained', 'OverconstrainedError');
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overconstrained) // 4k 60 fails
      .mockRejectedValueOnce(overconstrained) // 2k 60 fails
      .mockResolvedValueOnce(fakeStream); // 1080p 60 succeeds

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });

    const videoEl = document.createElement('video');
    const result = await startCamera(videoEl, {
      facingMode: 'environment',
      resolution: '4k',
      fps: 60,
      audioEnabled: false
    });

    expect(result.stream).toBe(fakeStream);
    expect(result.actual?.width).toBe(1920);
    expect(result.actual?.height).toBe(1080);
    expect(result.actual?.fps).toBe(60);
    expect(result.actual?.mismatchNote).toContain('60 fps di 1080p');

    const thirdCallVideo = getUserMedia.mock.calls[2][0].video;
    expect(thirdCallVideo.frameRate).toEqual({ min: 55, ideal: 60 });
    expect(thirdCallVideo.width).toEqual({ min: 1728, ideal: 1920 });
  });

  it('promotes FPS via applyConstraints when hardware capabilities support 60fps', async () => {
    let currentFps = 30;
    const applyConstraints = vi.fn().mockImplementation(async () => {
      currentFps = 60;
    });
    const videoTrack = {
      label: 'Pro Camera',
      stop: vi.fn(),
      applyConstraints,
      getCapabilities: () => ({
        width: { max: 2560 },
        height: { max: 1440 },
        frameRate: { max: 60 }
      }),
      getSettings: () => ({
        width: 2560,
        height: 1440,
        frameRate: currentFps,
        facingMode: 'environment'
      })
    };
    const fakeStream = {
      getTracks: () => [videoTrack],
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => []
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true
    });

    const videoEl = document.createElement('video');
    const result = await startCamera(videoEl, {
      facingMode: 'environment',
      resolution: '2k',
      fps: 60,
      audioEnabled: false
    });

    expect(applyConstraints).toHaveBeenCalledWith({
      frameRate: { min: 55, ideal: 60 }
    });
    expect(result.actual?.fps).toBe(60);
    expect(result.actual?.mismatchNote).toBeNull();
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
