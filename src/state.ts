export type TextAlignMode = 'left' | 'center';
export type CameraFacingMode = 'user' | 'environment';
export type VideoResolutionPreset = '1080p' | '2k' | '4k';
export type VideoFpsOption = 30 | 60;

export interface PrompterSettings {
  fontSize: number;
  speed: number;
  bandHeightPct: number;
  overlayOpacity: number;
  textAlign: TextAlignMode;
  mirrorCamera: boolean;
  showGrid: boolean;
  countdownSec: 0 | 3;
  cameraFacing: CameraFacingMode;
  videoResolution: VideoResolutionPreset;
  videoFps: VideoFpsOption;
  videoDeviceId: string;
  audioEnabled: boolean;
  audioInputId: string;
  audioOutputId: string;
  audioMonitoring: boolean;
  voiceEnhancement: boolean;
}

export interface AppState {
  script: string;
  settings: PrompterSettings;
}

export const DEFAULT_SETTINGS: PrompterSettings = {
  fontSize: 38,
  speed: 3.5,
  bandHeightPct: 42,
  overlayOpacity: 72,
  textAlign: 'center',
  mirrorCamera: true,
  showGrid: true,
  countdownSec: 3,
  cameraFacing: 'user',
  videoResolution: '1080p',
  videoFps: 30,
  videoDeviceId: '',
  audioEnabled: true,
  audioInputId: '',
  audioOutputId: '',
  audioMonitoring: false,
  voiceEnhancement: true
};

export const SAMPLE_SCRIPT = `Halo semuanya, hari ini kita bahas cara bikin konten ngomong di depan kamera yang lebih rapi tanpa harus hafal naskah.

Dengan script yang muncul tepat di bagian atas layar, pandangan mata tetap mengarah ke lensa kamera depan.

Kamu bisa atur ukuran huruf sesuai jarak duduk, lalu sesuaikan kecepatan gulirnya supaya tempo bicara tetap santai dan natural.

Kalau butuh jeda di tengah kalimat, cukup tap layar untuk berhenti sebentar, lalu lanjut lagi saat sudah siap.`;

const SCRIPT_KEY = 'prompter_gen_z_script_v1';
const SETTINGS_KEY = 'prompter_gen_z_settings_v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

export function sanitizeSettings(raw: unknown): PrompterSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const speedRaw = clampNumber(obj.speed, 1, 10, DEFAULT_SETTINGS.speed);

  return {
    fontSize: Math.round(clampNumber(obj.fontSize, 20, 96, DEFAULT_SETTINGS.fontSize)),
    speed: Math.round(speedRaw * 2) / 2,
    bandHeightPct: Math.round(clampNumber(obj.bandHeightPct, 25, 65, DEFAULT_SETTINGS.bandHeightPct)),
    overlayOpacity: Math.round(clampNumber(obj.overlayOpacity, 35, 95, DEFAULT_SETTINGS.overlayOpacity)),
    textAlign: obj.textAlign === 'left' || obj.textAlign === 'center' ? obj.textAlign : DEFAULT_SETTINGS.textAlign,
    mirrorCamera: typeof obj.mirrorCamera === 'boolean' ? obj.mirrorCamera : DEFAULT_SETTINGS.mirrorCamera,
    showGrid: typeof obj.showGrid === 'boolean' ? obj.showGrid : DEFAULT_SETTINGS.showGrid,
    countdownSec: obj.countdownSec === 0 || obj.countdownSec === 3 ? obj.countdownSec : DEFAULT_SETTINGS.countdownSec,
    cameraFacing:
      obj.cameraFacing === 'user' || obj.cameraFacing === 'environment'
        ? obj.cameraFacing
        : DEFAULT_SETTINGS.cameraFacing,
    videoResolution:
      obj.videoResolution === '1080p' || obj.videoResolution === '2k' || obj.videoResolution === '4k'
        ? obj.videoResolution
        : DEFAULT_SETTINGS.videoResolution,
    videoFps: obj.videoFps === 30 || obj.videoFps === 60 ? obj.videoFps : DEFAULT_SETTINGS.videoFps,
    videoDeviceId: typeof obj.videoDeviceId === 'string' ? obj.videoDeviceId.trim() : DEFAULT_SETTINGS.videoDeviceId,
    audioEnabled: typeof obj.audioEnabled === 'boolean' ? obj.audioEnabled : DEFAULT_SETTINGS.audioEnabled,
    audioInputId: typeof obj.audioInputId === 'string' ? obj.audioInputId.trim() : DEFAULT_SETTINGS.audioInputId,
    audioOutputId: typeof obj.audioOutputId === 'string' ? obj.audioOutputId.trim() : DEFAULT_SETTINGS.audioOutputId,
    audioMonitoring:
      typeof obj.audioMonitoring === 'boolean' ? obj.audioMonitoring : DEFAULT_SETTINGS.audioMonitoring,
    voiceEnhancement:
      typeof obj.voiceEnhancement === 'boolean' ? obj.voiceEnhancement : DEFAULT_SETTINGS.voiceEnhancement
  };
}

export function loadState(storage: Storage = window.localStorage): AppState {
  let script = '';
  let settings: PrompterSettings = { ...DEFAULT_SETTINGS };

  try {
    const savedScript = storage.getItem(SCRIPT_KEY);
    if (typeof savedScript === 'string') {
      script = savedScript;
    }

    const savedSettings = storage.getItem(SETTINGS_KEY);
    if (savedSettings) {
      settings = sanitizeSettings(JSON.parse(savedSettings));
    }
  } catch {
    // Ignore storage quota or private-mode errors and fall back to defaults.
  }

  return { script, settings };
}

export function saveScript(script: string, storage: Storage = window.localStorage): boolean {
  try {
    storage.setItem(SCRIPT_KEY, script);
    return true;
  } catch {
    return false;
  }
}

export function saveSettings(settings: PrompterSettings, storage: Storage = window.localStorage): boolean {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

/**
 * Estimates reading time in seconds based on word count and scroll speed level.
 */
export function estimateReadingSeconds(wordCount: number, speedLevel: number): number {
  if (wordCount <= 0) {
    return 0;
  }
  // Base pace ~115 wpm at speed 1 up to ~205 wpm at speed 10.
  const clampedSpeed = Math.min(10, Math.max(1, speedLevel));
  const wordsPerMinute = 115 + (clampedSpeed - 1) * 10;
  return Math.max(1, Math.round((wordCount / wordsPerMinute) * 60));
}

export function formatEstimateLabel(seconds: number): string {
  if (seconds <= 0) {
    return '0 dtk';
  }
  if (seconds < 60) {
    return `~${seconds} dtk`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem === 0 ? `~${mins} mnt` : `~${mins} mnt ${rem} dtk`;
}
