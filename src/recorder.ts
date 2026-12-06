export interface RecordedVideo {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  filename: string;
  durationSec: number;
  hasAudio: boolean;
  width: number;
  height: number;
}

export interface BitratePreset {
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}

export function selectBitratePreset(width: number, height: number): BitratePreset {
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);

  if (longEdge >= 3840 || shortEdge >= 2160) {
    return { videoBitsPerSecond: 22_000_000, audioBitsPerSecond: 128_000 };
  }
  if (longEdge >= 1920 || shortEdge >= 1080) {
    return { videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 128_000 };
  }
  return { videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 };
}

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
];

export function selectSupportedMimeType(
  isTypeSupported: (mime: string) => boolean
): string {
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Continue checking fallback candidates.
    }
  }
  return '';
}

export function extensionForMimeType(mimeType: string): 'mp4' | 'webm' {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function buildRecordingFilename(extension: 'mp4' | 'webm', date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('') + '-' + [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('');
  return `prompter-gen-z-${stamp}.${extension}`;
}

export function isRecordingSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';
}

export class VideoRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAtMs = 0;
  private timerId: number | null = null;
  private activeMimeType = '';
  private activeHasAudio = false;
  private activeWidth = 1280;
  private activeHeight = 720;
  private onTick: ((elapsedSec: number) => void) | null = null;

  public isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  public start(stream: MediaStream, onTick: (elapsedSec: number) => void): void {
    if (!isRecordingSupported()) {
      throw new Error('Browser ini tidak mendukung perekaman video.');
    }
    if (this.isRecording()) {
      return;
    }

    this.chunks = [];
    this.onTick = onTick;
    this.activeMimeType = selectSupportedMimeType((m) => MediaRecorder.isTypeSupported(m));
    this.activeHasAudio = stream.getAudioTracks().length > 0;

    const videoTrack = stream.getVideoTracks()[0];
    const vSettings =
      videoTrack && typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
    this.activeWidth =
      typeof vSettings.width === 'number' && vSettings.width > 0 ? vSettings.width : 1280;
    this.activeHeight =
      typeof vSettings.height === 'number' && vSettings.height > 0 ? vSettings.height : 720;

    const bitrates = selectBitratePreset(this.activeWidth, this.activeHeight);
    const fullOptions: MediaRecorderOptions = {
      ...(this.activeMimeType ? { mimeType: this.activeMimeType } : {}),
      videoBitsPerSecond: bitrates.videoBitsPerSecond,
      ...(this.activeHasAudio ? { audioBitsPerSecond: bitrates.audioBitsPerSecond } : {})
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, fullOptions);
    } catch {
      try {
        recorder = new MediaRecorder(
          stream,
          this.activeMimeType ? { mimeType: this.activeMimeType } : {}
        );
      } catch {
        recorder = new MediaRecorder(stream);
      }
    }
    this.recorder = recorder;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    // Request timeslice chunks every second so iOS Safari and Android flush reliably.
    try {
      recorder.start(1000);
    } catch (err) {
      this.recorder = null;
      this.chunks = [];
      throw err;
    }

    this.startedAtMs = Date.now();
    this.onTick(0);
    this.timerId = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - this.startedAtMs) / 1000);
      this.onTick?.(elapsed);
    }, 500);
  }

  public stop(): Promise<RecordedVideo> {
    return new Promise((resolve, reject) => {
      const recorder = this.recorder;
      if (!recorder || recorder.state === 'inactive') {
        this.cleanupTimer();
        reject(new Error('Tidak ada rekaman yang sedang berjalan.'));
        return;
      }

      const durationSec = Math.max(1, Math.round((Date.now() - this.startedAtMs) / 1000));

      recorder.onerror = () => {
        this.cleanupTimer();
        this.recorder = null;
        reject(new Error('Gagal menyelesaikan rekaman video.'));
      };

      recorder.onstop = () => {
        this.cleanupTimer();
        const mimeType = recorder.mimeType || this.activeMimeType || 'video/webm';
        const extension = extensionForMimeType(mimeType);
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        this.recorder = null;

        if (blob.size === 0) {
          reject(new Error('File rekaman kosong. Coba rekam beberapa detik lagi.'));
          return;
        }

        const url = URL.createObjectURL(blob);
        resolve({
          blob,
          url,
          mimeType,
          extension,
          filename: buildRecordingFilename(extension),
          durationSec,
          hasAudio: this.activeHasAudio,
          width: this.activeWidth,
          height: this.activeHeight
        });
      };

      recorder.stop();
    });
  }

  public abort(): void {
    this.cleanupTimer();
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore stop error on abort.
      }
    }
    this.recorder = null;
    this.chunks = [];
  }

  private cleanupTimer(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }
}
