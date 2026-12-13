import { describe, expect, it, beforeEach } from 'vitest';
import {
  DEFAULT_SETTINGS,
  countWords,
  estimateReadingSeconds,
  formatEstimateLabel,
  loadState,
  sanitizeSettings,
  saveScript,
  saveSettings
} from '../state';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    }
  };
}

describe('state', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it('returns default settings and empty script when storage is empty', () => {
    const state = loadState(storage);
    expect(state.script).toBe('');
    expect(state.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('persists and restores script and settings', () => {
    saveScript('Halo dunia ini script test', storage);
    saveSettings(
      {
        ...DEFAULT_SETTINGS,
        fontSize: 54,
        speed: 6.5,
        textAlign: 'left',
        mirrorCamera: false,
        showGrid: false,
        countdownSec: 0,
        cameraFacing: 'environment',
        videoResolution: '2k',
        videoFps: 60,
        videoDeviceId: 'cam-back-1',
        audioEnabled: false,
        audioInputId: 'mic-usb-1',
        audioOutputId: 'spk-bt-1',
        audioMonitoring: true,
        voiceEnhancement: false
      },
      storage
    );

    const loaded = loadState(storage);
    expect(loaded.script).toBe('Halo dunia ini script test');
    expect(loaded.settings.fontSize).toBe(54);
    expect(loaded.settings.speed).toBe(6.5);
    expect(loaded.settings.textAlign).toBe('left');
    expect(loaded.settings.mirrorCamera).toBe(false);
    expect(loaded.settings.showGrid).toBe(false);
    expect(loaded.settings.countdownSec).toBe(0);
    expect(loaded.settings.cameraFacing).toBe('environment');
    expect(loaded.settings.videoResolution).toBe('2k');
    expect(loaded.settings.videoFps).toBe(60);
    expect(loaded.settings.videoDeviceId).toBe('cam-back-1');
    expect(loaded.settings.audioEnabled).toBe(false);
    expect(loaded.settings.audioInputId).toBe('mic-usb-1');
    expect(loaded.settings.audioOutputId).toBe('spk-bt-1');
    expect(loaded.settings.audioMonitoring).toBe(true);
    expect(loaded.settings.voiceEnhancement).toBe(false);
  });

  it('clamps out-of-range and malformed settings safely', () => {
    const sanitized = sanitizeSettings({
      fontSize: 500,
      speed: -3,
      bandHeightPct: 5,
      overlayOpacity: 200,
      textAlign: 'justify',
      mirrorCamera: 'yes',
      showGrid: 'no',
      countdownSec: 99,
      cameraFacing: 'sideways',
      videoResolution: '720p',
      videoFps: 120,
      videoDeviceId: 123,
      audioEnabled: 'nope',
      audioInputId: null,
      audioOutputId: 42,
      audioMonitoring: 'yes',
      voiceEnhancement: 0
    });

    expect(sanitized.fontSize).toBe(96);
    expect(sanitized.speed).toBe(1);
    expect(sanitized.bandHeightPct).toBe(25);
    expect(sanitized.overlayOpacity).toBe(95);
    expect(sanitized.textAlign).toBe(DEFAULT_SETTINGS.textAlign);
    expect(sanitized.mirrorCamera).toBe(DEFAULT_SETTINGS.mirrorCamera);
    expect(sanitized.showGrid).toBe(true);
    expect(sanitized.countdownSec).toBe(DEFAULT_SETTINGS.countdownSec);
    expect(sanitized.cameraFacing).toBe(DEFAULT_SETTINGS.cameraFacing);
    expect(sanitized.videoResolution).toBe('1080p');
    expect(sanitized.videoFps).toBe(DEFAULT_SETTINGS.videoFps);
    expect(sanitized.videoDeviceId).toBe('');
    expect(sanitized.audioEnabled).toBe(true);
    expect(sanitized.audioInputId).toBe('');
    expect(sanitized.audioOutputId).toBe('');
    expect(sanitized.audioMonitoring).toBe(false);
    expect(sanitized.voiceEnhancement).toBe(true);
  });

  it('fills new camera and audio defaults when loading legacy saved settings', () => {
    storage.setItem(
      'prompter_gen_z_settings_v1',
      JSON.stringify({ fontSize: 44, speed: 4, textAlign: 'left' })
    );
    const loaded = loadState(storage);
    expect(loaded.settings.fontSize).toBe(44);
    expect(loaded.settings.videoResolution).toBe('1080p');
    expect(loaded.settings.videoFps).toBe(30);
    expect(loaded.settings.showGrid).toBe(true);
    expect(loaded.settings.cameraFacing).toBe('user');
    expect(loaded.settings.audioEnabled).toBe(true);
    expect(loaded.settings.audioMonitoring).toBe(false);
  });

  it('handles corrupted JSON in localStorage gracefully', () => {
    storage.setItem('prompter_gen_z_settings_v1', '{invalid-json');
    const loaded = loadState(storage);
    expect(loaded.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('counts words and formats reading estimate accurately', () => {
    expect(countWords('   ')).toBe(0);
    expect(countWords('Satu dua\ntiga   empat')).toBe(4);
    expect(estimateReadingSeconds(0, 5)).toBe(0);
    expect(estimateReadingSeconds(120, 1)).toBeGreaterThan(50);
    expect(formatEstimateLabel(45)).toBe('~45 dtk');
    expect(formatEstimateLabel(90)).toBe('~1 mnt 30 dtk');
  });
});
