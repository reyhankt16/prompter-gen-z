import { CameraFacingMode, VideoFpsOption, VideoResolutionPreset } from './state';

export interface CameraStartOptions {
  facingMode?: CameraFacingMode;
  resolution?: VideoResolutionPreset;
  fps?: VideoFpsOption;
  videoDeviceId?: string;
  audioEnabled?: boolean;
  audioInputId?: string;
  voiceEnhancement?: boolean;
}

export interface CameraActualInfo {
  width: number;
  height: number;
  fps: number | null;
  facingMode: CameraFacingMode | null;
  cameraLabel: string;
  micLabel: string;
  videoDeviceId: string;
  audioDeviceId: string;
}

export interface CameraStartResult {
  stream: MediaStream | null;
  hasAudio: boolean;
  audioMutedBySetting: boolean;
  errorMessage: string | null;
  audioErrorMessage: string | null;
  actual: CameraActualInfo | null;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: 'videoinput' | 'audioinput' | 'audiooutput';
}

export interface MediaDeviceInventory {
  cameras: MediaDeviceOption[];
  microphones: MediaDeviceOption[];
  speakers: MediaDeviceOption[];
  supportsAudioOutputSelection: boolean;
}

export const VIDEO_RESOLUTION_DIMENSIONS: Record<
  VideoResolutionPreset,
  { width: number; height: number; label: string }
> = {
  '720p': { width: 1280, height: 720, label: '720p' },
  '1080p': { width: 1920, height: 1080, label: '1080p' },
  '4k': { width: 3840, height: 2160, label: '4K' }
};

export function formatResolutionTier(width: number, height: number): string {
  const longEdge = Math.max(width, height);
  if (longEdge >= 3840) {
    return '4K';
  }
  if (longEdge >= 1920) {
    return '1080p';
  }
  if (longEdge >= 1280) {
    return '720p';
  }
  return `${width}x${height}`;
}

export function isAudioOutputSelectionSupported(): boolean {
  return (
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === 'function'
  );
}

export async function applyAudioOutputDevice(
  mediaEl: HTMLMediaElement | null,
  deviceId: string
): Promise<boolean> {
  if (!mediaEl || !isAudioOutputSelectionSupported()) {
    return false;
  }
  const target = mediaEl as HTMLMediaElement & { setSinkId: (id: string) => Promise<void> };
  try {
    await target.setSinkId(deviceId || '');
    return true;
  } catch {
    return false;
  }
}

export async function listMediaDevices(): Promise<MediaDeviceInventory> {
  const supportsAudioOutputSelection = isAudioOutputSelectionSupported();
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
    return {
      cameras: [],
      microphones: [],
      speakers: [],
      supportsAudioOutputSelection
    };
  }

  try {
    const rawDevices = await navigator.mediaDevices.enumerateDevices();
    const cameras: MediaDeviceOption[] = [];
    const microphones: MediaDeviceOption[] = [];
    const speakers: MediaDeviceOption[] = [];

    for (const device of rawDevices) {
      if (!device.deviceId) {
        continue;
      }
      if (device.kind === 'videoinput') {
        cameras.push({
          deviceId: device.deviceId,
          label: device.label || `Kamera ${cameras.length + 1}`,
          kind: 'videoinput'
        });
      } else if (device.kind === 'audioinput') {
        microphones.push({
          deviceId: device.deviceId,
          label: device.label || `Mikrofon ${microphones.length + 1}`,
          kind: 'audioinput'
        });
      } else if (device.kind === 'audiooutput') {
        speakers.push({
          deviceId: device.deviceId,
          label: device.label || `Speaker ${speakers.length + 1}`,
          kind: 'audiooutput'
        });
      }
    }

    return { cameras, microphones, speakers, supportsAudioOutputSelection };
  } catch {
    return {
      cameras: [],
      microphones: [],
      speakers: [],
      supportsAudioOutputSelection
    };
  }
}

function describeCameraError(err: unknown, facingMode: CameraFacingMode): string {
  if (!window.isSecureContext) {
    return 'Kamera butuh koneksi HTTPS agar bisa aktif di HP.';
  }
  const cameraName = facingMode === 'environment' ? 'Kamera belakang' : 'Kamera depan';
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser lalu coba lagi.';
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return `${cameraName} tidak ditemukan di perangkat ini.`;
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.';
      case 'OverconstrainedError':
        return 'Perangkat tidak mendukung kombinasi resolusi dan FPS yang dipilih.';
      default:
        return 'Kamera gagal dibuka. Pastikan browser mengizinkan akses kamera.';
    }
  }
  return 'Kamera tidak tersedia. Prompter tetap bisa dipakai dengan latar gelap.';
}

function describeAudioError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Izin mikrofon ditolak. Video direkam tanpa suara.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'Mikrofon tidak ditemukan. Video akan direkam tanpa suara.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Mikrofon sedang dipakai aplikasi lain. Video akan direkam tanpa suara.';
    }
  }
  return 'Mikrofon tidak aktif. Video akan direkam tanpa suara.';
}

function isConstraintOrDeviceError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'OverconstrainedError' ||
      err.name === 'ConstraintNotSatisfiedError' ||
      err.name === 'NotFoundError' ||
      err.name === 'DevicesNotFoundError')
  );
}

function buildResolutionFallbackOrder(requested: VideoResolutionPreset): Array<VideoResolutionPreset | null> {
  if (requested === '4k') {
    return ['4k', '1080p', '720p', null];
  }
  if (requested === '1080p') {
    return ['1080p', '720p', null];
  }
  return ['720p', null];
}

function buildVideoConstraint(
  facingMode: CameraFacingMode,
  resolution: VideoResolutionPreset | null,
  fps: VideoFpsOption | null,
  videoDeviceId: string
): MediaTrackConstraints {
  const constraint: MediaTrackConstraints = videoDeviceId
    ? { deviceId: { exact: videoDeviceId } }
    : { facingMode: { ideal: facingMode } };

  if (resolution) {
    const dims = VIDEO_RESOLUTION_DIMENSIONS[resolution];
    constraint.width = { ideal: dims.width };
    constraint.height = { ideal: dims.height };
  }
  if (fps) {
    constraint.frameRate = { ideal: fps };
  }
  return constraint;
}

function buildAudioConstraint(
  voiceEnhancement: boolean,
  audioInputId: string
): MediaTrackConstraints {
  const constraint: MediaTrackConstraints = {
    echoCancellation: voiceEnhancement,
    noiseSuppression: voiceEnhancement,
    autoGainControl: voiceEnhancement
  };
  if (audioInputId) {
    constraint.deviceId = { exact: audioInputId };
  }
  return constraint;
}

function extractActualInfo(
  stream: MediaStream,
  fallbackPreset: VideoResolutionPreset,
  fallbackFacing: CameraFacingMode
): CameraActualInfo {
  const fallbackDims = VIDEO_RESOLUTION_DIMENSIONS[fallbackPreset];
  const videoTrack = stream.getVideoTracks()[0];
  const audioTrack = stream.getAudioTracks()[0];

  const vSettings =
    videoTrack && typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
  const aSettings =
    audioTrack && typeof audioTrack.getSettings === 'function' ? audioTrack.getSettings() : {};

  const width =
    typeof vSettings.width === 'number' && vSettings.width > 0 ? vSettings.width : fallbackDims.width;
  const height =
    typeof vSettings.height === 'number' && vSettings.height > 0 ? vSettings.height : fallbackDims.height;
  const fps =
    typeof vSettings.frameRate === 'number' && vSettings.frameRate > 0
      ? Math.round(vSettings.frameRate)
      : null;

  const facingMode =
    vSettings.facingMode === 'user' || vSettings.facingMode === 'environment'
      ? vSettings.facingMode
      : fallbackFacing;

  return {
    width,
    height,
    fps,
    facingMode,
    cameraLabel: videoTrack?.label ?? '',
    micLabel: audioTrack?.label ?? '',
    videoDeviceId: typeof vSettings.deviceId === 'string' ? vSettings.deviceId : '',
    audioDeviceId: typeof aSettings.deviceId === 'string' ? aSettings.deviceId : ''
  };
}

async function acquireStreamWithFallback(
  facingMode: CameraFacingMode,
  resolution: VideoResolutionPreset,
  fps: VideoFpsOption,
  videoDeviceId: string,
  audioConstraint: MediaTrackConstraints | false
): Promise<MediaStream> {
  const resOrder = buildResolutionFallbackOrder(resolution);
  const fpsOrder: Array<VideoFpsOption | null> = fps === 60 ? [60, 30, null] : [30, null];
  const deviceAttempts = videoDeviceId ? [videoDeviceId, ''] : [''];

  let lastError: unknown = null;

  for (const devId of deviceAttempts) {
    for (const res of resOrder) {
      const fpsCandidates = res === null ? [null] : fpsOrder;
      for (const targetFps of fpsCandidates) {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraint(facingMode, res, targetFps, devId),
            audio: audioConstraint
          });
        } catch (err) {
          lastError = err;
          if (!isConstraintOrDeviceError(err)) {
            throw err;
          }
        }
      }
    }
  }

  throw lastError ?? new Error('Kamera gagal dibuka.');
}

export async function startCamera(
  videoEl: HTMLVideoElement,
  options: CameraStartOptions = {}
): Promise<CameraStartResult> {
  const facingMode = options.facingMode ?? 'user';
  const resolution = options.resolution ?? '1080p';
  const fps = options.fps ?? 30;
  const videoDeviceId = options.videoDeviceId ?? '';
  const audioEnabled = options.audioEnabled ?? true;
  const audioInputId = options.audioInputId ?? '';
  const voiceEnhancement = options.voiceEnhancement ?? true;

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      stream: null,
      hasAudio: false,
      audioMutedBySetting: !audioEnabled,
      errorMessage: window.isSecureContext
        ? 'Browser ini belum mendukung akses kamera.'
        : 'Kamera butuh koneksi HTTPS agar bisa aktif.',
      audioErrorMessage: null,
      actual: null
    };
  }

  // Required on iOS Safari so preview stays inline instead of opening native player.
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.autoplay = true;

  if (!audioEnabled) {
    try {
      const stream = await acquireStreamWithFallback(facingMode, resolution, fps, videoDeviceId, false);
      const actual = extractActualInfo(stream, resolution, facingMode);
      videoEl.width = actual.width;
      videoEl.height = actual.height;
      videoEl.srcObject = stream;
      await videoEl.play().catch(() => undefined);
      return {
        stream,
        hasAudio: false,
        audioMutedBySetting: true,
        errorMessage: null,
        audioErrorMessage: null,
        actual
      };
    } catch (err) {
      return {
        stream: null,
        hasAudio: false,
        audioMutedBySetting: true,
        errorMessage: describeCameraError(err, facingMode),
        audioErrorMessage: null,
        actual: null
      };
    }
  }

  let audioError: unknown = null;
  const audioAttempts = audioInputId ? [audioInputId, ''] : [''];

  for (const micId of audioAttempts) {
    try {
      const stream = await acquireStreamWithFallback(
        facingMode,
        resolution,
        fps,
        videoDeviceId,
        buildAudioConstraint(voiceEnhancement, micId)
      );
      const actual = extractActualInfo(stream, resolution, facingMode);
      videoEl.width = actual.width;
      videoEl.height = actual.height;
      videoEl.srcObject = stream;
      await videoEl.play().catch(() => undefined);
      return {
        stream,
        hasAudio: stream.getAudioTracks().length > 0,
        audioMutedBySetting: false,
        errorMessage: null,
        audioErrorMessage: null,
        actual
      };
    } catch (err) {
      audioError = err;
      if (!micId || !isConstraintOrDeviceError(err)) {
        break;
      }
    }
  }

  // Retry video-only when microphone permission is denied or unavailable.
  try {
    const videoOnlyStream = await acquireStreamWithFallback(
      facingMode,
      resolution,
      fps,
      videoDeviceId,
      false
    );
    const actual = extractActualInfo(videoOnlyStream, resolution, facingMode);
    videoEl.width = actual.width;
    videoEl.height = actual.height;
    videoEl.srcObject = videoOnlyStream;
    await videoEl.play().catch(() => undefined);
    return {
      stream: videoOnlyStream,
      hasAudio: false,
      audioMutedBySetting: false,
      errorMessage: null,
      audioErrorMessage: describeAudioError(audioError),
      actual
    };
  } catch (videoErr) {
    return {
      stream: null,
      hasAudio: false,
      audioMutedBySetting: false,
      errorMessage: describeCameraError(audioError ?? videoErr, facingMode),
      audioErrorMessage: null,
      actual: null
    };
  }
}

export async function startFrontCamera(videoEl: HTMLVideoElement): Promise<CameraStartResult> {
  return startCamera(videoEl, { facingMode: 'user', resolution: '720p', fps: 30 });
}

export function stopCameraStream(
  stream: MediaStream | null,
  videoEl?: HTMLVideoElement | null
): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

/**
 * Reads live microphone RMS amplitude (0-100) via AnalyserNode without routing sound to speakers.
 */
export class AudioLevelMonitor {
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private timerId: number | null = null;
  private buffer: Uint8Array<ArrayBuffer> | null = null;

  public start(stream: MediaStream, onLevel: (levelPct: number) => void): boolean {
    this.stop();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      onLevel(0);
      return false;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }

    try {
      const audioCtx = new AudioCtx();
      const audioOnlyStream = new MediaStream(audioTracks);
      const source = audioCtx.createMediaStreamSource(audioOnlyStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      this.audioCtx = audioCtx;
      this.source = source;
      this.analyser = analyser;
      this.buffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => undefined);
      }

      this.timerId = window.setInterval(() => {
        if (!this.analyser || !this.buffer) {
          return;
        }
        this.analyser.getByteTimeDomainData(this.buffer);
        let sumSquares = 0;
        for (let i = 0; i < this.buffer.length; i += 1) {
          const normalized = (this.buffer[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / this.buffer.length);
        const levelPct = Math.min(100, Math.round(rms * 320));
        onLevel(levelPct);
      }, 90);

      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  public stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // Ignore disconnect errors when context is already closed.
      }
      this.source = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      this.analyser = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.buffer = null;
  }
}
