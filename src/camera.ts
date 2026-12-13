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

export interface CameraCapabilitiesInfo {
  maxWidth: number | null;
  maxHeight: number | null;
  maxFps: number | null;
  supportedResolutions: VideoResolutionPreset[];
  supports60fps: boolean | null;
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
  capabilities: CameraCapabilitiesInfo | null;
  mismatchNote: string | null;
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

type InternalResolutionTier = VideoResolutionPreset | '720p';

const INTERNAL_RESOLUTION_DIMENSIONS: Record<
  InternalResolutionTier,
  { width: number; height: number; label: string }
> = {
  '720p': { width: 1280, height: 720, label: '720p' },
  '1080p': { width: 1920, height: 1080, label: '1080p' },
  '2k': { width: 2560, height: 1440, label: '2K' },
  '4k': { width: 3840, height: 2160, label: '4K' }
};

export const VIDEO_RESOLUTION_DIMENSIONS: Record<
  VideoResolutionPreset,
  { width: number; height: number; label: string }
> = {
  '1080p': INTERNAL_RESOLUTION_DIMENSIONS['1080p'],
  '2k': INTERNAL_RESOLUTION_DIMENSIONS['2k'],
  '4k': INTERNAL_RESOLUTION_DIMENSIONS['4k']
};

export function formatResolutionTier(width: number, height: number): string {
  const longEdge = Math.max(width, height);
  if (longEdge >= 3840) {
    return '4K';
  }
  if (longEdge >= 2560) {
    return '2K';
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

interface VideoConstraintCandidate {
  resolution: InternalResolutionTier | null;
  targetFps: VideoFpsOption | null;
  strictResolution: boolean;
  strictFps: boolean;
  portraitDimensions: boolean;
  disableResizeMode: boolean;
}

function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return window.innerHeight > window.innerWidth;
}

function supportsResizeModeConstraint(): boolean {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getSupportedConstraints !== 'function'
  ) {
    return false;
  }
  try {
    const supported = navigator.mediaDevices.getSupportedConstraints() as MediaTrackSupportedConstraints & {
      resizeMode?: boolean;
    };
    return Boolean(supported?.resizeMode);
  } catch {
    return false;
  }
}

function buildResolutionFallbackOrder(requested: VideoResolutionPreset): InternalResolutionTier[] {
  if (requested === '4k') {
    return ['4k', '2k', '1080p', '720p'];
  }
  if (requested === '2k') {
    return ['2k', '1080p', '720p'];
  }
  return ['1080p', '720p'];
}

function buildCandidatePlan(
  requestedResolution: VideoResolutionPreset,
  requestedFps: VideoFpsOption,
  isPortrait: boolean,
  supportsResizeMode: boolean
): VideoConstraintCandidate[] {
  const resLadder = buildResolutionFallbackOrder(requestedResolution);
  const orientations = isPortrait ? [true, false] : [false];
  const candidates: VideoConstraintCandidate[] = [];

  if (requestedFps === 60) {
    // Prioritize locking 60fps across strict resolution tiers before dropping to 30fps.
    for (const res of resLadder) {
      for (const portraitDimensions of orientations) {
        candidates.push({
          resolution: res,
          targetFps: 60,
          strictResolution: true,
          strictFps: true,
          portraitDimensions,
          disableResizeMode: supportsResizeMode
        });
      }
    }

    // Retry strict 60fps without rigid resolution min bounds for non-16:9 sensors (e.g. 4:3).
    candidates.push({
      resolution: requestedResolution,
      targetFps: 60,
      strictResolution: false,
      strictFps: true,
      portraitDimensions: isPortrait,
      disableResizeMode: false
    });
    if (requestedResolution !== '1080p') {
      candidates.push({
        resolution: '1080p',
        targetFps: 60,
        strictResolution: false,
        strictFps: true,
        portraitDimensions: isPortrait,
        disableResizeMode: false
      });
    }
    candidates.push({
      resolution: null,
      targetFps: 60,
      strictResolution: false,
      strictFps: true,
      portraitDimensions: false,
      disableResizeMode: false
    });

    // Fall back to highest supported resolution at soft 60fps then 30fps if 60fps is unavailable.
    candidates.push({
      resolution: requestedResolution,
      targetFps: 60,
      strictResolution: true,
      strictFps: false,
      portraitDimensions: false,
      disableResizeMode: false
    });
    for (const res of resLadder) {
      for (const portraitDimensions of orientations) {
        candidates.push({
          resolution: res,
          targetFps: 30,
          strictResolution: true,
          strictFps: false,
          portraitDimensions,
          disableResizeMode: supportsResizeMode
        });
      }
    }
  } else {
    for (const res of resLadder) {
      for (const portraitDimensions of orientations) {
        candidates.push({
          resolution: res,
          targetFps: 30,
          strictResolution: true,
          strictFps: false,
          portraitDimensions,
          disableResizeMode: supportsResizeMode
        });
      }
    }
  }

  candidates.push({
    resolution: requestedResolution,
    targetFps: 30,
    strictResolution: false,
    strictFps: false,
    portraitDimensions: isPortrait,
    disableResizeMode: false
  });
  candidates.push({
    resolution: null,
    targetFps: null,
    strictResolution: false,
    strictFps: false,
    portraitDimensions: false,
    disableResizeMode: false
  });

  return candidates;
}

function buildVideoConstraint(
  facingMode: CameraFacingMode,
  candidate: VideoConstraintCandidate,
  videoDeviceId: string
): MediaTrackConstraints {
  const constraint: MediaTrackConstraints & { resizeMode?: string } = videoDeviceId
    ? { deviceId: { exact: videoDeviceId } }
    : { facingMode: { ideal: facingMode } };

  if (candidate.resolution) {
    const dims = INTERNAL_RESOLUTION_DIMENSIONS[candidate.resolution];
    const targetWidth = candidate.portraitDimensions ? dims.height : dims.width;
    const targetHeight = candidate.portraitDimensions ? dims.width : dims.height;

    if (candidate.strictResolution) {
      // Allow 10% tolerance for vendor sensor modes (e.g. 2560x1440 vs 2304x1440) while blocking tier drops.
      constraint.width = { min: Math.round(targetWidth * 0.9), ideal: targetWidth };
      constraint.height = { min: Math.round(targetHeight * 0.9), ideal: targetHeight };
    } else {
      constraint.width = { ideal: targetWidth };
      constraint.height = { ideal: targetHeight };
    }
  }

  if (candidate.targetFps === 60) {
    constraint.frameRate = candidate.strictFps
      ? { min: 55, ideal: 60 }
      : { ideal: 60 };
  } else if (candidate.targetFps === 30) {
    constraint.frameRate = { ideal: 30 };
  }

  if (candidate.disableResizeMode) {
    constraint.resizeMode = 'none';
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

function resolutionRank(width: number, height: number): number {
  const longEdge = Math.max(width, height);
  if (longEdge >= 3840) {
    return 4;
  }
  if (longEdge >= 2560) {
    return 3;
  }
  if (longEdge >= 1920) {
    return 2;
  }
  return 1;
}

function requestedResolutionRank(preset: VideoResolutionPreset): number {
  if (preset === '4k') {
    return 4;
  }
  if (preset === '2k') {
    return 3;
  }
  return 2;
}

export function extractCameraCapabilities(
  videoTrack: MediaStreamTrack | undefined
): CameraCapabilitiesInfo | null {
  if (!videoTrack || typeof videoTrack.getCapabilities !== 'function') {
    return null;
  }

  try {
    const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
      width?: { max?: number };
      height?: { max?: number };
      frameRate?: { max?: number };
    };
    const maxWidth =
      typeof caps.width?.max === 'number' && Number.isFinite(caps.width.max) && caps.width.max > 0
        ? Math.round(caps.width.max)
        : null;
    const maxHeight =
      typeof caps.height?.max === 'number' && Number.isFinite(caps.height.max) && caps.height.max > 0
        ? Math.round(caps.height.max)
        : null;
    const maxFps =
      typeof caps.frameRate?.max === 'number' &&
      Number.isFinite(caps.frameRate.max) &&
      caps.frameRate.max > 0
        ? Math.round(caps.frameRate.max)
        : null;

    if (maxWidth === null && maxHeight === null && maxFps === null) {
      return null;
    }

    const supportedResolutions: VideoResolutionPreset[] = [];
    if (maxWidth !== null && maxHeight !== null) {
      const longMax = Math.max(maxWidth, maxHeight);
      if (longMax >= 1920) {
        supportedResolutions.push('1080p');
      }
      if (longMax >= 2560) {
        supportedResolutions.push('2k');
      }
      if (longMax >= 3840) {
        supportedResolutions.push('4k');
      }
    }

    return {
      maxWidth,
      maxHeight,
      maxFps,
      supportedResolutions,
      supports60fps: maxFps !== null ? maxFps >= 55 : null
    };
  } catch {
    return null;
  }
}

export function buildCameraMismatchNote(
  requestedResolution: VideoResolutionPreset,
  requestedFps: VideoFpsOption,
  actualWidth: number,
  actualHeight: number,
  actualFps: number | null,
  capabilities: CameraCapabilitiesInfo | null
): string | null {
  const targetRank = requestedResolutionRank(requestedResolution);
  const actualRank = resolutionRank(actualWidth, actualHeight);
  const resShortfall = actualRank < targetRank;
  const fpsShortfall = requestedFps === 60 && actualFps !== null && actualFps < 55;

  if (!resShortfall && !fpsShortfall) {
    return null;
  }

  const reqLabel = VIDEO_RESOLUTION_DIMENSIONS[requestedResolution].label;
  const actTier = formatResolutionTier(actualWidth, actualHeight);

  if (resShortfall && !fpsShortfall && requestedFps === 60) {
    return `Lensa/browser ini belum membuka ${reqLabel} di 60 fps, sehingga menjaga 60 fps di ${actTier}.`;
  }

  if (fpsShortfall && !resShortfall) {
    if (capabilities?.maxFps !== null && capabilities?.maxFps !== undefined && capabilities.maxFps < 55) {
      return `Sensor/browser untuk lensa ini hanya membuka maks ${capabilities.maxFps} fps. Coba pilih lensa belakang utama di menu perangkat kamera.`;
    }
    return `Perangkat belum mengunci 60 fps pada mode ini (berjalan di ${actualFps} fps). Pastikan cahaya cukup atau coba lensa belakang utama.`;
  }

  if (fpsShortfall && resShortfall) {
    const capText =
      capabilities?.maxWidth && capabilities?.maxHeight
        ? `Maks lensa di browser: ${capabilities.maxWidth}x${capabilities.maxHeight}${capabilities.maxFps ? ` @ ${capabilities.maxFps} fps` : ''}.`
        : `Berjalan di ${actualWidth}x${actualHeight}${actualFps ? ` @ ${actualFps} fps` : ''}.`;
    return `${reqLabel} ${requestedFps}fps tidak tersedia pada lensa ini. ${capText}`;
  }

  if (capabilities?.maxWidth && capabilities?.maxHeight) {
    return `Lensa di browser melaporkan batas ${capabilities.maxWidth}x${capabilities.maxHeight}, aktif di ${actualWidth}x${actualHeight}.`;
  }
  return `Resolusi disesuaikan ke ${actualWidth}x${actualHeight} sesuai kemampuan lensa.`;
}

function extractActualInfo(
  stream: MediaStream,
  fallbackPreset: VideoResolutionPreset,
  requestedFps: VideoFpsOption,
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

  const capabilities = extractCameraCapabilities(videoTrack);
  const mismatchNote = buildCameraMismatchNote(
    fallbackPreset,
    requestedFps,
    width,
    height,
    fps,
    capabilities
  );

  return {
    width,
    height,
    fps,
    facingMode,
    cameraLabel: videoTrack?.label ?? '',
    micLabel: audioTrack?.label ?? '',
    videoDeviceId: typeof vSettings.deviceId === 'string' ? vSettings.deviceId : '',
    audioDeviceId: typeof aSettings.deviceId === 'string' ? aSettings.deviceId : '',
    capabilities,
    mismatchNote
  };
}

async function tryPromoteTrackCapabilities(
  stream: MediaStream,
  requestedResolution: VideoResolutionPreset,
  requestedFps: VideoFpsOption
): Promise<void> {
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') {
    return;
  }

  const caps = extractCameraCapabilities(videoTrack);
  const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
  const currentWidth = typeof settings.width === 'number' ? settings.width : 0;
  const currentHeight = typeof settings.height === 'number' ? settings.height : 0;
  const currentFps = typeof settings.frameRate === 'number' ? settings.frameRate : 0;

  const targetDims = VIDEO_RESOLUTION_DIMENSIONS[requestedResolution];
  const needsFpsBoost =
    requestedFps === 60 && currentFps > 0 && currentFps < 55 && Boolean(caps?.supports60fps);
  const currentRank = currentWidth > 0 && currentHeight > 0 ? resolutionRank(currentWidth, currentHeight) : 0;
  const targetRank = requestedResolutionRank(requestedResolution);
  const maxLongEdge =
    caps?.maxWidth && caps?.maxHeight ? Math.max(caps.maxWidth, caps.maxHeight) : 0;
  const needsResBoost =
    currentRank > 0 &&
    currentRank < targetRank &&
    maxLongEdge >= Math.round(targetDims.width * 0.9);

  if (!needsFpsBoost && !needsResBoost) {
    return;
  }

  const patch: MediaTrackConstraints = {};
  if (needsResBoost) {
    const isPortraitStream = currentHeight > currentWidth;
    const w = isPortraitStream ? targetDims.height : targetDims.width;
    const h = isPortraitStream ? targetDims.width : targetDims.height;
    patch.width = { min: Math.round(w * 0.9), ideal: w };
    patch.height = { min: Math.round(h * 0.9), ideal: h };
  }
  if (needsFpsBoost) {
    patch.frameRate = { min: 55, ideal: 60 };
  }

  try {
    await videoTrack.applyConstraints(patch);
  } catch {
    // Keep the already-working stream if hardware rejects post-start promotion.
  }
}

async function acquireStreamWithFallback(
  facingMode: CameraFacingMode,
  resolution: VideoResolutionPreset,
  fps: VideoFpsOption,
  videoDeviceId: string,
  audioConstraint: MediaTrackConstraints | false
): Promise<MediaStream> {
  const candidates = buildCandidatePlan(
    resolution,
    fps,
    isPortraitViewport(),
    supportsResizeModeConstraint()
  );
  const deviceAttempts = videoDeviceId ? [videoDeviceId, ''] : [''];

  let lastError: unknown = null;

  for (const devId of deviceAttempts) {
    for (const candidate of candidates) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraint(facingMode, candidate, devId),
          audio: audioConstraint
        });
        await tryPromoteTrackCapabilities(stream, resolution, fps);
        return stream;
      } catch (err) {
        lastError = err;
        if (!isConstraintOrDeviceError(err)) {
          throw err;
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
      const actual = extractActualInfo(stream, resolution, fps, facingMode);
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
      const actual = extractActualInfo(stream, resolution, fps, facingMode);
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
    const actual = extractActualInfo(videoOnlyStream, resolution, fps, facingMode);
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
  return startCamera(videoEl, { facingMode: 'user', resolution: '1080p', fps: 30 });
}

interface VideoFrameCallbackApi {
  requestVideoFrameCallback?: (callback: (now: number, metadata: unknown) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
}

/**
 * Measures live decoded camera FPS via requestVideoFrameCallback when available.
 */
export class CameraFpsMonitor {
  private handle: number | null = null;
  private videoEl: VideoFrameCallbackApi | null = null;
  private windowStartMs = 0;
  private frameCount = 0;

  public start(videoEl: HTMLVideoElement, onFps: (measuredFps: number) => void): boolean {
    this.stop();
    const target = videoEl as unknown as VideoFrameCallbackApi;
    if (typeof target.requestVideoFrameCallback !== 'function') {
      return false;
    }

    this.videoEl = target;
    this.windowStartMs = 0;
    this.frameCount = 0;

    const tick = (now: number): void => {
      if (!this.videoEl || this.videoEl !== target) {
        return;
      }
      if (this.windowStartMs === 0) {
        this.windowStartMs = now;
        this.frameCount = 0;
      } else {
        this.frameCount += 1;
        const elapsed = now - this.windowStartMs;
        if (elapsed >= 1000 && this.frameCount >= 4) {
          const fps = Math.round((this.frameCount * 1000) / elapsed);
          this.windowStartMs = now;
          this.frameCount = 0;
          if (fps > 0 && fps <= 240) {
            onFps(fps);
          }
        }
      }

      if (typeof target.requestVideoFrameCallback === 'function') {
        this.handle = target.requestVideoFrameCallback(tick);
      }
    };

    this.handle = target.requestVideoFrameCallback(tick);
    return true;
  }

  public stop(): void {
    if (
      this.handle !== null &&
      this.videoEl &&
      typeof this.videoEl.cancelVideoFrameCallback === 'function'
    ) {
      try {
        this.videoEl.cancelVideoFrameCallback(this.handle);
      } catch {
        // Ignore cancellation errors on detached video nodes.
      }
    }
    this.handle = null;
    this.videoEl = null;
    this.windowStartMs = 0;
    this.frameCount = 0;
  }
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
