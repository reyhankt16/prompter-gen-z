export interface CameraStartResult {
  stream: MediaStream | null;
  hasAudio: boolean;
  errorMessage: string | null;
}

function describeCameraError(err: unknown): string {
  if (!window.isSecureContext) {
    return 'Kamera butuh koneksi HTTPS agar bisa aktif di HP.';
  }
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser lalu coba lagi.';
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'Kamera depan tidak ditemukan di perangkat ini.';
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.';
      default:
        return 'Kamera gagal dibuka. Pastikan browser mengizinkan akses kamera.';
    }
  }
  return 'Kamera tidak tersedia. Prompter tetap bisa dipakai dengan latar gelap.';
}

export async function startFrontCamera(
  videoEl: HTMLVideoElement
): Promise<CameraStartResult> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      stream: null,
      hasAudio: false,
      errorMessage: window.isSecureContext
        ? 'Browser ini belum mendukung akses kamera.'
        : 'Kamera butuh koneksi HTTPS agar bisa aktif.'
    };
  }

  // Required on iOS Safari so preview stays inline instead of opening native player.
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.autoplay = true;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: true
    });
    videoEl.srcObject = stream;
    await videoEl.play().catch(() => undefined);
    return {
      stream,
      hasAudio: stream.getAudioTracks().length > 0,
      errorMessage: null
    };
  } catch (firstErr) {
    // Retry video-only when microphone permission is denied or unavailable.
    try {
      const videoOnlyStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
      videoEl.srcObject = videoOnlyStream;
      await videoEl.play().catch(() => undefined);
      return {
        stream: videoOnlyStream,
        hasAudio: false,
        errorMessage: null
      };
    } catch {
      return {
        stream: null,
        hasAudio: false,
        errorMessage: describeCameraError(firstErr)
      };
    }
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
