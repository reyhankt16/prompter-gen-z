import { startFrontCamera, stopCameraStream } from './camera';
import { ICONS } from './icons';
import { attachPrompterKeyboard } from './keyboard';
import {
  RecordedVideo,
  VideoRecorder,
  formatDuration,
  formatFileSize,
  isRecordingSupported
} from './recorder';
import { TeleprompterScroller } from './scroller';
import { PrompterSettings, sanitizeSettings } from './state';
import { ScreenWakeLock } from './wakelock';

export interface PrompterView {
  destroy: () => void;
}

export function mountPrompter(
  root: HTMLElement,
  script: string,
  initialSettings: PrompterSettings,
  onSettingsChange: (settings: PrompterSettings) => void,
  onExit: () => void
): PrompterView {
  let settings: PrompterSettings = sanitizeSettings(initialSettings);
  root.innerHTML = '';

  const screen = document.createElement('main');
  screen.className = 'prompter-screen';

  const pageTitle = document.createElement('h1');
  pageTitle.className = 'sr-only';
  pageTitle.textContent = 'Prompter Gen Z';

  // Camera preview layer
  const videoEl = document.createElement('video');
  videoEl.className = 'camera-feed';
  videoEl.width = 1280;
  videoEl.height = 720;
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.autoplay = true;

  const cameraTapZone = document.createElement('button');
  cameraTapZone.type = 'button';
  cameraTapZone.className = 'camera-tap-zone';
  cameraTapZone.setAttribute('aria-label', 'Tampilkan atau sembunyikan kontrol');

  // Top script overlay band
  const scriptBand = document.createElement('section');
  scriptBand.className = 'script-band';
  scriptBand.setAttribute('aria-label', 'Area naskah teleprompter');

  const topBar = document.createElement('div');
  topBar.className = 'prompter-top-bar';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'back-btn';
  backBtn.innerHTML = `${ICONS.back}<span>Editor</span>`;
  backBtn.setAttribute('aria-label', 'Kembali ke editor');

  const recBadge = document.createElement('div');
  recBadge.className = 'rec-badge';
  recBadge.hidden = true;
  recBadge.setAttribute('aria-live', 'polite');

  const recDot = document.createElement('span');
  recDot.className = 'rec-dot';
  recDot.setAttribute('aria-hidden', 'true');

  const recTimerText = document.createElement('span');
  recTimerText.textContent = 'REC 00:00';
  recBadge.append(recDot, recTimerText);

  topBar.append(backBtn, recBadge);

  const scriptViewport = document.createElement('div');
  scriptViewport.className = 'script-viewport';

  const readingGuide = document.createElement('div');
  readingGuide.className = 'reading-guide';
  readingGuide.setAttribute('aria-hidden', 'true');

  const scriptTrack = document.createElement('div');
  scriptTrack.className = 'script-track';

  const scriptContent = document.createElement('div');
  scriptContent.className = 'script-content';

  const paragraphs = script
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    const pEl = document.createElement('p');
    pEl.className = 'script-paragraph';
    // Render safely via textContent so script markup cannot execute.
    pEl.textContent = para;
    scriptContent.appendChild(pEl);
  }

  scriptTrack.appendChild(scriptContent);
  scriptViewport.append(readingGuide, scriptTrack);

  const progressRail = document.createElement('div');
  progressRail.className = 'progress-rail';
  progressRail.setAttribute('aria-hidden', 'true');

  const progressFill = document.createElement('div');
  progressFill.className = 'progress-fill';
  progressRail.appendChild(progressFill);

  scriptBand.append(topBar, scriptViewport, progressRail);

  // Camera loading / error / audio notice layer
  const statusLayer = document.createElement('div');
  statusLayer.className = 'camera-status-layer';

  const loadingCard = document.createElement('div');
  loadingCard.className = 'status-card';
  const loadingText = document.createElement('p');
  loadingText.textContent = 'Menyiapkan kamera...';
  loadingCard.appendChild(loadingText);

  const errorCard = document.createElement('div');
  errorCard.className = 'status-card';
  errorCard.hidden = true;
  const errorText = document.createElement('p');
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'btn btn-secondary';
  retryBtn.textContent = 'Coba Lagi';
  errorCard.append(errorText, retryBtn);

  const audioNoticeCard = document.createElement('div');
  audioNoticeCard.className = 'status-card';
  audioNoticeCard.hidden = true;
  const audioNoticeText = document.createElement('p');
  audioNoticeText.textContent = 'Mikrofon tidak aktif. Video akan direkam tanpa suara.';
  audioNoticeCard.appendChild(audioNoticeText);

  statusLayer.append(loadingCard, errorCard, audioNoticeCard);

  // Countdown overlay
  const countdownBtn = document.createElement('button');
  countdownBtn.type = 'button';
  countdownBtn.className = 'countdown-overlay';
  countdownBtn.hidden = true;
  countdownBtn.setAttribute('aria-label', 'Batalkan hitung mundur');

  const countdownNum = document.createElement('span');
  countdownNum.className = 'countdown-number';
  countdownNum.textContent = '3';

  const countdownHint = document.createElement('span');
  countdownHint.className = 'countdown-hint';
  countdownHint.textContent = 'Tap untuk batal';
  countdownBtn.append(countdownNum, countdownHint);

  // Ended banner
  const endedBanner = document.createElement('div');
  endedBanner.className = 'ended-banner';
  endedBanner.hidden = true;
  const endedLabel = document.createElement('span');
  endedLabel.textContent = 'Naskah selesai';
  const replayEndBtn = document.createElement('button');
  replayEndBtn.type = 'button';
  replayEndBtn.className = 'btn btn-secondary';
  replayEndBtn.textContent = 'Ulang dari awal';
  endedBanner.append(endedLabel, replayEndBtn);

  // Bottom thumb control bar
  const controlsBar = document.createElement('div');
  controlsBar.className = 'prompter-controls';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'ctrl-btn';
  resetBtn.innerHTML = ICONS.reset;
  resetBtn.setAttribute('aria-label', 'Ulang dari awal');

  const recBtn = document.createElement('button');
  recBtn.type = 'button';
  recBtn.className = 'ctrl-btn ctrl-btn-rec';
  recBtn.innerHTML = ICONS.record;
  recBtn.setAttribute('aria-label', 'Mulai rekam video');
  recBtn.disabled = true;

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'ctrl-btn ctrl-btn-play';
  playBtn.innerHTML = ICONS.play;
  playBtn.setAttribute('aria-label', 'Mulai gulir');

  const mirrorBtn = document.createElement('button');
  mirrorBtn.type = 'button';
  mirrorBtn.className = 'ctrl-btn';
  mirrorBtn.innerHTML = ICONS.flip;
  mirrorBtn.setAttribute('aria-label', 'Cermin kamera');
  mirrorBtn.setAttribute('aria-pressed', String(settings.mirrorCamera));

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'ctrl-btn';
  settingsBtn.innerHTML = ICONS.sliders;
  settingsBtn.setAttribute('aria-label', 'Buka pengaturan');
  settingsBtn.setAttribute('aria-expanded', 'false');

  controlsBar.append(resetBtn, recBtn, playBtn, mirrorBtn, settingsBtn);

  // Settings bottom sheet
  const sheetBackdrop = document.createElement('div');
  sheetBackdrop.className = 'sheet-backdrop';
  sheetBackdrop.hidden = true;

  const sheetDialog = document.createElement('div');
  sheetDialog.className = 'settings-sheet';
  sheetDialog.setAttribute('role', 'dialog');
  sheetDialog.setAttribute('aria-modal', 'true');
  sheetDialog.setAttribute('aria-labelledby', 'settings-title');

  const sheetHeader = document.createElement('div');
  sheetHeader.className = 'sheet-header';
  const sheetTitle = document.createElement('h2');
  sheetTitle.id = 'settings-title';
  sheetTitle.className = 'sheet-title';
  sheetTitle.textContent = 'Pengaturan';
  const closeSheetBtn = document.createElement('button');
  closeSheetBtn.type = 'button';
  closeSheetBtn.className = 'icon-only-btn';
  closeSheetBtn.innerHTML = ICONS.close;
  closeSheetBtn.setAttribute('aria-label', 'Tutup pengaturan');
  sheetHeader.append(sheetTitle, closeSheetBtn);

  // Font size control
  const fontRow = document.createElement('div');
  fontRow.className = 'setting-row';
  const fontHead = document.createElement('div');
  fontHead.className = 'setting-head';
  const fontLabel = document.createElement('label');
  fontLabel.htmlFor = 'ctrl-font';
  fontLabel.textContent = 'Ukuran tulisan';
  const fontVal = document.createElement('span');
  fontVal.className = 'setting-value';
  fontHead.append(fontLabel, fontVal);

  const fontGroup = document.createElement('div');
  fontGroup.className = 'range-group';
  const fontMinusBtn = document.createElement('button');
  fontMinusBtn.type = 'button';
  fontMinusBtn.className = 'step-btn';
  fontMinusBtn.textContent = 'A-';
  fontMinusBtn.setAttribute('aria-label', 'Perkecil tulisan');
  const fontRange = document.createElement('input');
  fontRange.type = 'range';
  fontRange.id = 'ctrl-font';
  fontRange.min = '20';
  fontRange.max = '96';
  fontRange.step = '2';
  const fontPlusBtn = document.createElement('button');
  fontPlusBtn.type = 'button';
  fontPlusBtn.className = 'step-btn';
  fontPlusBtn.textContent = 'A+';
  fontPlusBtn.setAttribute('aria-label', 'Perbesar tulisan');
  fontGroup.append(fontMinusBtn, fontRange, fontPlusBtn);
  fontRow.append(fontHead, fontGroup);

  // Speed control
  const speedRow = document.createElement('div');
  speedRow.className = 'setting-row';
  const speedHead = document.createElement('div');
  speedHead.className = 'setting-head';
  const speedLabel = document.createElement('label');
  speedLabel.htmlFor = 'ctrl-speed';
  speedLabel.textContent = 'Kecepatan gulir';
  const speedVal = document.createElement('span');
  speedVal.className = 'setting-value';
  speedHead.append(speedLabel, speedVal);

  const speedGroup = document.createElement('div');
  speedGroup.className = 'range-group';
  const speedMinusBtn = document.createElement('button');
  speedMinusBtn.type = 'button';
  speedMinusBtn.className = 'step-btn';
  speedMinusBtn.textContent = '-';
  speedMinusBtn.setAttribute('aria-label', 'Perlambat gulir');
  const speedRange = document.createElement('input');
  speedRange.type = 'range';
  speedRange.id = 'ctrl-speed';
  speedRange.min = '1';
  speedRange.max = '10';
  speedRange.step = '0.5';
  const speedPlusBtn = document.createElement('button');
  speedPlusBtn.type = 'button';
  speedPlusBtn.className = 'step-btn';
  speedPlusBtn.textContent = '+';
  speedPlusBtn.setAttribute('aria-label', 'Percepat gulir');
  speedGroup.append(speedMinusBtn, speedRange, speedPlusBtn);
  speedRow.append(speedHead, speedGroup);

  // Band height control
  const bandRow = document.createElement('div');
  bandRow.className = 'setting-row';
  const bandHead = document.createElement('div');
  bandHead.className = 'setting-head';
  const bandLabel = document.createElement('label');
  bandLabel.htmlFor = 'ctrl-band';
  bandLabel.textContent = 'Tinggi area script';
  const bandVal = document.createElement('span');
  bandVal.className = 'setting-value';
  bandHead.append(bandLabel, bandVal);
  const bandRange = document.createElement('input');
  bandRange.type = 'range';
  bandRange.id = 'ctrl-band';
  bandRange.min = '25';
  bandRange.max = '65';
  bandRange.step = '1';
  bandRow.append(bandHead, bandRange);

  // Overlay opacity control
  const opacityRow = document.createElement('div');
  opacityRow.className = 'setting-row';
  const opacityHead = document.createElement('div');
  opacityHead.className = 'setting-head';
  const opacityLabel = document.createElement('label');
  opacityLabel.htmlFor = 'ctrl-opacity';
  opacityLabel.textContent = 'Kepekatan latar script';
  const opacityVal = document.createElement('span');
  opacityVal.className = 'setting-value';
  opacityHead.append(opacityLabel, opacityVal);
  const opacityRange = document.createElement('input');
  opacityRange.type = 'range';
  opacityRange.id = 'ctrl-opacity';
  opacityRange.min = '35';
  opacityRange.max = '95';
  opacityRange.step = '5';
  opacityRow.append(opacityHead, opacityRange);

  // Text alignment control
  const alignRow = document.createElement('div');
  alignRow.className = 'setting-row';
  const alignHead = document.createElement('div');
  alignHead.className = 'setting-head';
  const alignLabel = document.createElement('span');
  alignLabel.textContent = 'Perataan teks';
  alignHead.appendChild(alignLabel);
  const alignGroup = document.createElement('div');
  alignGroup.className = 'segmented-row';
  const alignCenterBtn = document.createElement('button');
  alignCenterBtn.type = 'button';
  alignCenterBtn.className = 'seg-btn';
  alignCenterBtn.innerHTML = `${ICONS.alignCenter}<span>Tengah</span>`;
  const alignLeftBtn = document.createElement('button');
  alignLeftBtn.type = 'button';
  alignLeftBtn.className = 'seg-btn';
  alignLeftBtn.innerHTML = `${ICONS.alignLeft}<span>Kiri</span>`;
  alignGroup.append(alignCenterBtn, alignLeftBtn);
  alignRow.append(alignHead, alignGroup);

  // Countdown toggle
  const countdownRow = document.createElement('div');
  countdownRow.className = 'toggle-row';
  const countdownLabel = document.createElement('label');
  countdownLabel.htmlFor = 'ctrl-countdown';
  countdownLabel.textContent = 'Hitung mundur 3 detik';
  const countdownInput = document.createElement('input');
  countdownInput.type = 'checkbox';
  countdownInput.id = 'ctrl-countdown';
  countdownRow.append(countdownLabel, countdownInput);

  // Mirror toggle
  const mirrorRow = document.createElement('div');
  mirrorRow.className = 'toggle-row';
  const mirrorLabel = document.createElement('label');
  mirrorLabel.htmlFor = 'ctrl-mirror';
  mirrorLabel.textContent = 'Cermin kamera depan';
  const mirrorInput = document.createElement('input');
  mirrorInput.type = 'checkbox';
  mirrorInput.id = 'ctrl-mirror';
  mirrorRow.append(mirrorLabel, mirrorInput);

  sheetDialog.append(
    sheetHeader,
    fontRow,
    speedRow,
    bandRow,
    opacityRow,
    alignRow,
    countdownRow,
    mirrorRow
  );
  sheetBackdrop.appendChild(sheetDialog);

  // Recorded video modal
  const recModalBackdrop = document.createElement('div');
  recModalBackdrop.className = 'sheet-backdrop';
  recModalBackdrop.hidden = true;

  const recModal = document.createElement('div');
  recModal.className = 'settings-sheet';
  recModal.setAttribute('role', 'dialog');
  recModal.setAttribute('aria-modal', 'true');
  recModal.setAttribute('aria-labelledby', 'recording-title');

  const recModalHeader = document.createElement('div');
  recModalHeader.className = 'sheet-header';
  const recModalTitle = document.createElement('h2');
  recModalTitle.id = 'recording-title';
  recModalTitle.className = 'sheet-title';
  recModalTitle.textContent = 'Rekaman Selesai';
  const closeRecModalBtn = document.createElement('button');
  closeRecModalBtn.type = 'button';
  closeRecModalBtn.className = 'icon-only-btn';
  closeRecModalBtn.innerHTML = ICONS.close;
  closeRecModalBtn.setAttribute('aria-label', 'Tutup hasil rekaman');
  recModalHeader.append(recModalTitle, closeRecModalBtn);

  const recordedPreview = document.createElement('video');
  recordedPreview.className = 'recorded-preview';
  recordedPreview.controls = true;
  recordedPreview.playsInline = true;
  recordedPreview.width = 360;
  recordedPreview.height = 640;

  const recordedMeta = document.createElement('p');
  recordedMeta.className = 'recorded-meta';

  const modalActions = document.createElement('div');
  modalActions.className = 'modal-actions';

  const downloadLink = document.createElement('a');
  downloadLink.className = 'btn btn-primary';
  downloadLink.innerHTML = `${ICONS.download}<span>Download Video</span>`;

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'btn btn-secondary';
  shareBtn.textContent = 'Simpan atau Bagikan';
  shareBtn.hidden = true;

  const retakeBtn = document.createElement('button');
  retakeBtn.type = 'button';
  retakeBtn.className = 'btn btn-ghost';
  retakeBtn.textContent = 'Rekam Ulang';

  modalActions.append(downloadLink, shareBtn, retakeBtn);
  recModal.append(recModalHeader, recordedPreview, recordedMeta, modalActions);
  recModalBackdrop.appendChild(recModal);

  screen.append(
    pageTitle,
    videoEl,
    cameraTapZone,
    scriptBand,
    statusLayer,
    countdownBtn,
    endedBanner,
    controlsBar,
    sheetBackdrop,
    recModalBackdrop
  );
  root.appendChild(screen);

  // Runtime state
  let activeStream: MediaStream | null = null;
  let controlsHidden = false;
  let hideTimerId: number | null = null;
  let countdownTimerId: number | null = null;
  let isCountingDown = false;
  let lastRecorded: RecordedVideo | null = null;
  let isDestroyed = false;

  const wakeLock = new ScreenWakeLock();
  const recorder = new VideoRecorder();

  const scroller = new TeleprompterScroller({
    onOffsetChange: (offset, progress) => {
      scriptTrack.style.transform = `translate3d(0, ${-offset}px, 0)`;
      progressFill.style.width = `${(progress * 100).toFixed(2)}%`;
    },
    onReachEnd: () => {
      endedBanner.hidden = false;
      syncPlayButton();
      showControls(false);
    }
  });

  const clearHideTimer = (): void => {
    if (hideTimerId !== null) {
      window.clearTimeout(hideTimerId);
      hideTimerId = null;
    }
  };

  const applyControlVisibility = (): void => {
    controlsBar.classList.toggle('is-hidden', controlsHidden);
    topBar.classList.toggle('is-hidden', controlsHidden);
  };

  const scheduleAutoHide = (): void => {
    clearHideTimer();
    if (!scroller.isPlaying() || !sheetBackdrop.hidden || !recModalBackdrop.hidden || isCountingDown) {
      return;
    }
    hideTimerId = window.setTimeout(() => {
      if (scroller.isPlaying() && sheetBackdrop.hidden && recModalBackdrop.hidden) {
        controlsHidden = true;
        applyControlVisibility();
      }
    }, 3000);
  };

  const showControls = (withAutoHide = true): void => {
    controlsHidden = false;
    applyControlVisibility();
    if (withAutoHide) {
      scheduleAutoHide();
    } else {
      clearHideTimer();
    }
  };

  const syncPlayButton = (): void => {
    const playing = scroller.isPlaying();
    playBtn.innerHTML = playing ? ICONS.pause : ICONS.play;
    playBtn.setAttribute('aria-label', playing ? 'Jeda gulir' : 'Mulai gulir');
  };

  const syncRecordButton = (): void => {
    const recording = recorder.isRecording();
    recBtn.classList.toggle('is-recording', recording);
    recBtn.innerHTML = recording ? ICONS.stop : ICONS.record;
    recBtn.setAttribute('aria-label', recording ? 'Hentikan rekaman' : 'Mulai rekam video');
    recBadge.hidden = !recording;
  };

  const recalculateMetrics = (preserveRatio: boolean): void => {
    const viewportHeight = scriptViewport.clientHeight;
    if (viewportHeight <= 0) {
      return;
    }
    const guideTop = Math.round(viewportHeight * 0.28);
    readingGuide.style.top = `${guideTop}px`;
    scriptTrack.style.paddingTop = `${guideTop}px`;
    scriptTrack.style.paddingBottom = `${Math.max(48, viewportHeight - guideTop)}px`;

    const maxOffset = Math.max(0, scriptTrack.scrollHeight - viewportHeight);
    scroller.setMaxOffset(maxOffset, preserveRatio);
  };

  const applySettings = (preserveRatio = true): void => {
    screen.style.setProperty('--band-height', `${settings.bandHeightPct}dvh`);
    screen.style.setProperty('--band-opacity', String(settings.overlayOpacity / 100));
    scriptContent.style.fontSize = `${settings.fontSize}px`;
    scriptContent.style.textAlign = settings.textAlign;
    videoEl.classList.toggle('is-mirrored', settings.mirrorCamera);

    mirrorBtn.setAttribute('aria-pressed', String(settings.mirrorCamera));
    fontRange.value = String(settings.fontSize);
    fontVal.textContent = `${settings.fontSize}px`;
    speedRange.value = String(settings.speed);
    speedVal.textContent = `${settings.speed}x`;
    bandRange.value = String(settings.bandHeightPct);
    bandVal.textContent = `${settings.bandHeightPct}%`;
    opacityRange.value = String(settings.overlayOpacity);
    opacityVal.textContent = `${settings.overlayOpacity}%`;
    alignCenterBtn.setAttribute('aria-pressed', String(settings.textAlign === 'center'));
    alignLeftBtn.setAttribute('aria-pressed', String(settings.textAlign === 'left'));
    countdownInput.checked = settings.countdownSec === 3;
    mirrorInput.checked = settings.mirrorCamera;

    scroller.setConfig(settings.speed, settings.fontSize);
    requestAnimationFrame(() => recalculateMetrics(preserveRatio));
  };

  const updateSettings = (patch: Partial<PrompterSettings>): void => {
    settings = sanitizeSettings({ ...settings, ...patch });
    onSettingsChange(settings);
    applySettings(true);
  };

  const cancelCountdown = (): void => {
    if (countdownTimerId !== null) {
      window.clearInterval(countdownTimerId);
      countdownTimerId = null;
    }
    isCountingDown = false;
    countdownBtn.hidden = true;
  };

  const startPlaybackNow = (): void => {
    endedBanner.hidden = true;
    scroller.play();
    syncPlayButton();
    scheduleAutoHide();
  };

  const startPlaybackWithOptionalCountdown = (): void => {
    if (isCountingDown) {
      return;
    }
    if (scroller.isAtEnd()) {
      scroller.reset();
    }
    endedBanner.hidden = true;

    if (settings.countdownSec === 0) {
      startPlaybackNow();
      return;
    }

    isCountingDown = true;
    showControls(false);
    let remaining = settings.countdownSec;
    countdownNum.textContent = String(remaining);
    countdownBtn.hidden = false;

    countdownTimerId = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelCountdown();
        startPlaybackNow();
      } else {
        countdownNum.textContent = String(remaining);
      }
    }, 1000);
  };

  const pausePlayback = (): void => {
    cancelCountdown();
    scroller.pause();
    syncPlayButton();
    showControls(false);
  };

  const togglePlay = (): void => {
    if (isCountingDown) {
      cancelCountdown();
      showControls(false);
      return;
    }
    if (scroller.isPlaying()) {
      pausePlayback();
    } else {
      startPlaybackWithOptionalCountdown();
    }
  };

  const resetToTop = (): void => {
    cancelCountdown();
    endedBanner.hidden = true;
    scroller.reset();
    syncPlayButton();
    showControls(false);
  };

  const openSettingsSheet = (): void => {
    pausePlayback();
    sheetBackdrop.hidden = false;
    settingsBtn.setAttribute('aria-expanded', 'true');
    closeSheetBtn.focus();
  };

  const closeSettingsSheet = (): void => {
    sheetBackdrop.hidden = true;
    settingsBtn.setAttribute('aria-expanded', 'false');
    settingsBtn.focus();
  };

  const revokeLastRecorded = (): void => {
    if (lastRecorded) {
      URL.revokeObjectURL(lastRecorded.url);
      lastRecorded = null;
    }
    recordedPreview.removeAttribute('src');
    recordedPreview.load();
  };

  const openRecordedModal = (video: RecordedVideo): void => {
    revokeLastRecorded();
    lastRecorded = video;
    recordedPreview.src = video.url;
    recordedMeta.textContent = `${formatDuration(video.durationSec)} · ${formatFileSize(video.blob.size)} · ${video.extension.toUpperCase()}`;

    downloadLink.href = video.url;
    downloadLink.download = video.filename;

    // Show Web Share option when device supports sharing video files (useful on iOS).
    const file = new File([video.blob], video.filename, { type: video.mimeType });
    const canShareFile =
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    shareBtn.hidden = !canShareFile;

    recModalBackdrop.hidden = false;
    downloadLink.focus();
  };

  const closeRecordedModal = (): void => {
    recModalBackdrop.hidden = true;
    recordedPreview.pause();
    recBtn.focus();
  };

  const toggleRecording = async (): Promise<void> => {
    if (!activeStream || !isRecordingSupported()) {
      return;
    }

    if (recorder.isRecording()) {
      try {
        const result = await recorder.stop();
        syncRecordButton();
        if (scroller.isPlaying()) {
          pausePlayback();
        }
        openRecordedModal(result);
      } catch (err) {
        syncRecordButton();
        errorText.textContent = err instanceof Error ? err.message : 'Gagal menyimpan rekaman.';
        errorCard.hidden = false;
      }
      return;
    }

    try {
      recTimerText.textContent = 'REC 00:00';
      recorder.start(activeStream, (elapsedSec) => {
        recTimerText.textContent = `REC ${formatDuration(elapsedSec)}`;
      });
      syncRecordButton();
    } catch (err) {
      syncRecordButton();
      errorText.textContent = err instanceof Error ? err.message : 'Gagal memulai rekaman.';
      errorCard.hidden = false;
    }
  };

  const initCamera = async (): Promise<void> => {
    loadingCard.hidden = false;
    errorCard.hidden = true;
    audioNoticeCard.hidden = true;
    recBtn.disabled = true;

    stopCameraStream(activeStream, videoEl);
    activeStream = null;

    const result = await startFrontCamera(videoEl);
    if (isDestroyed) {
      stopCameraStream(result.stream, videoEl);
      return;
    }

    loadingCard.hidden = true;
    if (!result.stream) {
      errorText.textContent = result.errorMessage ?? 'Kamera tidak tersedia.';
      errorCard.hidden = false;
      recBtn.disabled = true;
      return;
    }

    activeStream = result.stream;
    audioNoticeCard.hidden = result.hasAudio;
    recBtn.disabled = !isRecordingSupported();
  };

  // Pointer drag / tap on script viewport
  let activePointerId: number | null = null;
  let pointerStartY = 0;
  let pointerLastY = 0;
  let pointerMoved = false;

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') {
      return;
    }
    activePointerId = e.pointerId;
    pointerStartY = e.clientY;
    pointerLastY = e.clientY;
    pointerMoved = false;
    scriptViewport.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (activePointerId !== e.pointerId) {
      return;
    }
    const deltaSinceStart = Math.abs(e.clientY - pointerStartY);
    if (deltaSinceStart > 6) {
      pointerMoved = true;
    }
    if (pointerMoved) {
      if (scroller.isPlaying()) {
        pausePlayback();
      }
      const stepY = e.clientY - pointerLastY;
      scroller.scrollBy(-stepY);
      endedBanner.hidden = !scroller.isAtEnd();
    }
    pointerLastY = e.clientY;
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (activePointerId !== e.pointerId) {
      return;
    }
    if (scriptViewport.hasPointerCapture(e.pointerId)) {
      scriptViewport.releasePointerCapture(e.pointerId);
    }
    activePointerId = null;
    if (!pointerMoved) {
      togglePlay();
    }
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (scroller.isPlaying()) {
      pausePlayback();
    }
    scroller.scrollBy(e.deltaY);
    endedBanner.hidden = !scroller.isAtEnd();
  };

  // Event listeners
  scriptViewport.addEventListener('pointerdown', onPointerDown);
  scriptViewport.addEventListener('pointermove', onPointerMove);
  scriptViewport.addEventListener('pointerup', onPointerUp);
  scriptViewport.addEventListener('pointercancel', onPointerUp);
  scriptViewport.addEventListener('wheel', onWheel, { passive: false });

  cameraTapZone.addEventListener('click', () => {
    if (controlsHidden) {
      showControls(true);
    } else if (scroller.isPlaying()) {
      controlsHidden = true;
      applyControlVisibility();
      clearHideTimer();
    }
  });

  backBtn.addEventListener('click', () => {
    onExit();
  });

  playBtn.addEventListener('click', togglePlay);
  resetBtn.addEventListener('click', resetToTop);
  replayEndBtn.addEventListener('click', resetToTop);
  countdownBtn.addEventListener('click', cancelCountdown);
  recBtn.addEventListener('click', () => {
    void toggleRecording();
  });

  mirrorBtn.addEventListener('click', () => {
    updateSettings({ mirrorCamera: !settings.mirrorCamera });
    scheduleAutoHide();
  });

  settingsBtn.addEventListener('click', openSettingsSheet);
  closeSheetBtn.addEventListener('click', closeSettingsSheet);
  sheetBackdrop.addEventListener('click', (e) => {
    if (e.target === sheetBackdrop) {
      closeSettingsSheet();
    }
  });

  retryBtn.addEventListener('click', () => {
    void initCamera();
  });

  closeRecModalBtn.addEventListener('click', closeRecordedModal);
  recModalBackdrop.addEventListener('click', (e) => {
    if (e.target === recModalBackdrop) {
      closeRecordedModal();
    }
  });

  retakeBtn.addEventListener('click', () => {
    closeRecordedModal();
    resetToTop();
  });

  shareBtn.addEventListener('click', async () => {
    if (!lastRecorded || typeof navigator.share !== 'function') {
      return;
    }
    try {
      const file = new File([lastRecorded.blob], lastRecorded.filename, {
        type: lastRecorded.mimeType
      });
      await navigator.share({
        files: [file],
        title: 'Video Prompter Gen Z'
      });
    } catch {
      // User cancelled native share sheet.
    }
  });

  fontRange.addEventListener('input', () => {
    updateSettings({ fontSize: Number(fontRange.value) });
  });
  fontMinusBtn.addEventListener('click', () => {
    updateSettings({ fontSize: settings.fontSize - 4 });
  });
  fontPlusBtn.addEventListener('click', () => {
    updateSettings({ fontSize: settings.fontSize + 4 });
  });

  speedRange.addEventListener('input', () => {
    updateSettings({ speed: Number(speedRange.value) });
  });
  speedMinusBtn.addEventListener('click', () => {
    updateSettings({ speed: settings.speed - 0.5 });
  });
  speedPlusBtn.addEventListener('click', () => {
    updateSettings({ speed: settings.speed + 0.5 });
  });

  bandRange.addEventListener('input', () => {
    updateSettings({ bandHeightPct: Number(bandRange.value) });
  });

  opacityRange.addEventListener('input', () => {
    updateSettings({ overlayOpacity: Number(opacityRange.value) });
  });

  alignCenterBtn.addEventListener('click', () => {
    updateSettings({ textAlign: 'center' });
  });
  alignLeftBtn.addEventListener('click', () => {
    updateSettings({ textAlign: 'left' });
  });

  countdownInput.addEventListener('change', () => {
    updateSettings({ countdownSec: countdownInput.checked ? 3 : 0 });
  });

  mirrorInput.addEventListener('change', () => {
    updateSettings({ mirrorCamera: mirrorInput.checked });
  });

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden' && scroller.isPlaying()) {
      pausePlayback();
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const resizeObserver = new ResizeObserver(() => {
    recalculateMetrics(true);
  });
  resizeObserver.observe(scriptViewport);

  const detachKeyboard = attachPrompterKeyboard({
    onTogglePlay: togglePlay,
    onSpeedDelta: (delta) => updateSettings({ speed: settings.speed + delta }),
    onFontDelta: (delta) => updateSettings({ fontSize: settings.fontSize + delta }),
    onReset: resetToTop,
    onEscape: () => {
      if (!recModalBackdrop.hidden) {
        closeRecordedModal();
      } else if (!sheetBackdrop.hidden) {
        closeSettingsSheet();
      } else {
        onExit();
      }
    }
  });

  applySettings(false);
  void wakeLock.enable();
  void initCamera();

  return {
    destroy: () => {
      isDestroyed = true;
      cancelCountdown();
      clearHideTimer();
      recorder.abort();
      scroller.destroy();
      detachKeyboard();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      scriptViewport.removeEventListener('pointerdown', onPointerDown);
      scriptViewport.removeEventListener('pointermove', onPointerMove);
      scriptViewport.removeEventListener('pointerup', onPointerUp);
      scriptViewport.removeEventListener('pointercancel', onPointerUp);
      scriptViewport.removeEventListener('wheel', onWheel);
      stopCameraStream(activeStream, videoEl);
      revokeLastRecorded();
      void wakeLock.disable();
    }
  };
}
