import {
  AudioLevelMonitor,
  CameraActualInfo,
  CameraFpsMonitor,
  MediaDeviceInventory,
  applyAudioOutputDevice,
  buildCameraMismatchNote,
  formatResolutionTier,
  isAudioOutputSelectionSupported,
  listMediaDevices,
  startCamera,
  stopCameraStream
} from './camera';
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

function createCameraVideoElement(mirrored: boolean): HTMLVideoElement {
  const el = document.createElement('video');
  el.className = 'camera-feed';
  el.playsInline = true;
  el.muted = true;
  el.autoplay = true;
  el.classList.toggle('is-mirrored', mirrored);
  return el;
}

function createCameraGridOverlay(): HTMLDivElement {
  const grid = document.createElement('div');
  grid.className = 'camera-grid';
  grid.setAttribute('aria-hidden', 'true');

  const lines = ['grid-line-v1', 'grid-line-v2', 'grid-line-h1', 'grid-line-h2'];
  for (const lineClass of lines) {
    const line = document.createElement('span');
    line.className = `camera-grid-line ${lineClass}`;
    grid.appendChild(line);
  }
  return grid;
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

  // Camera preview layer (recreated per stream swap to avoid mobile SurfaceTexture shrink bugs)
  let videoEl = createCameraVideoElement(settings.mirrorCamera);
  const cameraGrid = createCameraGridOverlay();
  cameraGrid.hidden = !settings.showGrid;

  // Optional headphone-only live audio monitor element
  const monitorAudioEl = document.createElement('audio');
  monitorAudioEl.autoplay = true;
  monitorAudioEl.muted = false;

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

  const topStatusGroup = document.createElement('div');
  topStatusGroup.className = 'top-status-group';

  const camStatusPill = document.createElement('div');
  camStatusPill.className = 'cam-status-pill';
  camStatusPill.hidden = true;

  const camStatusText = document.createElement('span');
  camStatusText.className = 'cam-status-text';
  camStatusText.textContent = '1080p · 30fps';

  const micMeterWrap = document.createElement('div');
  micMeterWrap.className = 'mic-meter';
  micMeterWrap.setAttribute('role', 'status');
  micMeterWrap.setAttribute('aria-label', 'Status mikrofon');

  const micIconEl = document.createElement('span');
  micIconEl.className = 'mic-meter-icon';
  micIconEl.innerHTML = ICONS.mic;

  const micMeterTrack = document.createElement('span');
  micMeterTrack.className = 'mic-meter-track';
  micMeterTrack.setAttribute('aria-hidden', 'true');

  const micMeterFill = document.createElement('span');
  micMeterFill.className = 'mic-meter-fill';
  micMeterTrack.appendChild(micMeterFill);

  const micStateText = document.createElement('span');
  micStateText.className = 'mic-state-text';
  micStateText.textContent = 'Mic mati';
  micStateText.hidden = true;

  micMeterWrap.append(micIconEl, micMeterTrack, micStateText);
  camStatusPill.append(camStatusText, micMeterWrap);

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

  const gridBtn = document.createElement('button');
  gridBtn.type = 'button';
  gridBtn.className = 'top-icon-btn';
  gridBtn.innerHTML = ICONS.grid;
  gridBtn.setAttribute('aria-label', 'Garis bantu grid 3x3');
  gridBtn.setAttribute('aria-pressed', String(settings.showGrid));

  topStatusGroup.append(gridBtn, camStatusPill, recBadge);
  topBar.append(backBtn, topStatusGroup);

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
  const enableMicBtn = document.createElement('button');
  enableMicBtn.type = 'button';
  enableMicBtn.className = 'btn btn-secondary';
  enableMicBtn.textContent = 'Aktifkan Mic';
  audioNoticeCard.append(audioNoticeText, enableMicBtn);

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

  // Camera section
  const camSection = document.createElement('section');
  camSection.className = 'settings-section';
  camSection.setAttribute('aria-labelledby', 'settings-cam-heading');

  const camSectionTitle = document.createElement('h3');
  camSectionTitle.id = 'settings-cam-heading';
  camSectionTitle.className = 'settings-section-title';
  camSectionTitle.textContent = 'Kamera';

  const recordingLockHint = document.createElement('p');
  recordingLockHint.className = 'setting-hint setting-lock-note';
  recordingLockHint.textContent = 'Pengaturan kamera dan audio dikunci selama rekaman berjalan.';
  recordingLockHint.hidden = true;

  // Lens facing control
  const facingRow = document.createElement('div');
  facingRow.className = 'setting-row';
  const facingHead = document.createElement('div');
  facingHead.className = 'setting-head';
  const facingLabel = document.createElement('span');
  facingLabel.className = 'setting-group-label';
  facingLabel.textContent = 'Lensa kamera';
  facingHead.appendChild(facingLabel);
  const facingGroup = document.createElement('div');
  facingGroup.className = 'segmented-row';
  const facingFrontBtn = document.createElement('button');
  facingFrontBtn.type = 'button';
  facingFrontBtn.className = 'seg-btn';
  facingFrontBtn.textContent = 'Depan';
  const facingBackBtn = document.createElement('button');
  facingBackBtn.type = 'button';
  facingBackBtn.className = 'seg-btn';
  facingBackBtn.textContent = 'Belakang';
  facingGroup.append(facingFrontBtn, facingBackBtn);
  facingRow.append(facingHead, facingGroup);

  // Specific camera lens selector (shown when device exposes multiple cameras)
  const videoDeviceRow = document.createElement('div');
  videoDeviceRow.className = 'setting-row';
  videoDeviceRow.hidden = true;
  const videoDeviceLabel = document.createElement('label');
  videoDeviceLabel.htmlFor = 'ctrl-camera-device';
  videoDeviceLabel.className = 'setting-group-label';
  videoDeviceLabel.textContent = 'Pilih perangkat kamera';
  const videoDeviceSelect = document.createElement('select');
  videoDeviceSelect.id = 'ctrl-camera-device';
  videoDeviceSelect.className = 'setting-select';
  videoDeviceRow.append(videoDeviceLabel, videoDeviceSelect);

  // Resolution preset
  const resRow = document.createElement('div');
  resRow.className = 'setting-row';
  const resHead = document.createElement('div');
  resHead.className = 'setting-head';
  const resLabel = document.createElement('span');
  resLabel.className = 'setting-group-label';
  resLabel.textContent = 'Resolusi video';
  resHead.appendChild(resLabel);
  const resGroup = document.createElement('div');
  resGroup.className = 'segmented-row segmented-row-3';
  const res1080Btn = document.createElement('button');
  res1080Btn.type = 'button';
  res1080Btn.className = 'seg-btn';
  res1080Btn.textContent = '1080p';
  const res2kBtn = document.createElement('button');
  res2kBtn.type = 'button';
  res2kBtn.className = 'seg-btn';
  res2kBtn.textContent = '2K';
  const res4kBtn = document.createElement('button');
  res4kBtn.type = 'button';
  res4kBtn.className = 'seg-btn';
  res4kBtn.textContent = '4K';
  resGroup.append(res1080Btn, res2kBtn, res4kBtn);
  resRow.append(resHead, resGroup);

  // FPS preset
  const fpsRow = document.createElement('div');
  fpsRow.className = 'setting-row';
  const fpsHead = document.createElement('div');
  fpsHead.className = 'setting-head';
  const fpsLabel = document.createElement('span');
  fpsLabel.className = 'setting-group-label';
  fpsLabel.textContent = 'Frame rate';
  fpsHead.appendChild(fpsLabel);
  const fpsGroup = document.createElement('div');
  fpsGroup.className = 'segmented-row';
  const fps30Btn = document.createElement('button');
  fps30Btn.type = 'button';
  fps30Btn.className = 'seg-btn';
  fps30Btn.textContent = '30 fps';
  const fps60Btn = document.createElement('button');
  fps60Btn.type = 'button';
  fps60Btn.className = 'seg-btn';
  fps60Btn.textContent = '60 fps';
  fpsGroup.append(fps30Btn, fps60Btn);
  fpsRow.append(fpsHead, fpsGroup);

  // Actual camera sensor readout
  const actualCamInfo = document.createElement('p');
  actualCamInfo.className = 'setting-hint setting-actual-readout';
  actualCamInfo.setAttribute('aria-live', 'polite');
  actualCamInfo.textContent = 'Kamera belum aktif.';

  const camCapabilityInfo = document.createElement('p');
  camCapabilityInfo.className = 'setting-hint';
  camCapabilityInfo.hidden = true;

  const camMismatchNote = document.createElement('p');
  camMismatchNote.className = 'setting-hint setting-lock-note';
  camMismatchNote.hidden = true;

  // Mirror toggle
  const mirrorRow = document.createElement('div');
  mirrorRow.className = 'toggle-row';
  const mirrorLabel = document.createElement('label');
  mirrorLabel.htmlFor = 'ctrl-mirror';
  mirrorLabel.textContent = 'Cermin pratinjau kamera';
  const mirrorInput = document.createElement('input');
  mirrorInput.type = 'checkbox';
  mirrorInput.id = 'ctrl-mirror';
  mirrorRow.append(mirrorLabel, mirrorInput);

  // 3x3 framing grid toggle
  const gridRow = document.createElement('div');
  gridRow.className = 'toggle-row';
  const gridLabel = document.createElement('label');
  gridLabel.htmlFor = 'ctrl-grid';
  gridLabel.textContent = 'Garis bantu grid 3x3';
  const gridInput = document.createElement('input');
  gridInput.type = 'checkbox';
  gridInput.id = 'ctrl-grid';
  gridRow.append(gridLabel, gridInput);

  camSection.append(
    camSectionTitle,
    recordingLockHint,
    facingRow,
    videoDeviceRow,
    resRow,
    fpsRow,
    actualCamInfo,
    camCapabilityInfo,
    camMismatchNote,
    mirrorRow,
    gridRow
  );

  // Audio section
  const audioSection = document.createElement('section');
  audioSection.className = 'settings-section';
  audioSection.setAttribute('aria-labelledby', 'settings-audio-heading');

  const audioSectionTitle = document.createElement('h3');
  audioSectionTitle.id = 'settings-audio-heading';
  audioSectionTitle.className = 'settings-section-title';
  audioSectionTitle.textContent = 'Audio (Input & Output)';

  const audioEnabledRow = document.createElement('div');
  audioEnabledRow.className = 'toggle-row';
  const audioEnabledLabel = document.createElement('label');
  audioEnabledLabel.htmlFor = 'ctrl-audio-enabled';
  audioEnabledLabel.textContent = 'Rekam suara (Mikrofon)';
  const audioEnabledInput = document.createElement('input');
  audioEnabledInput.type = 'checkbox';
  audioEnabledInput.id = 'ctrl-audio-enabled';
  audioEnabledRow.append(audioEnabledLabel, audioEnabledInput);

  const micSelectRow = document.createElement('div');
  micSelectRow.className = 'setting-row';
  const micSelectLabel = document.createElement('label');
  micSelectLabel.htmlFor = 'ctrl-audio-input';
  micSelectLabel.className = 'setting-group-label';
  micSelectLabel.textContent = 'Input mikrofon';
  const audioInputSelect = document.createElement('select');
  audioInputSelect.id = 'ctrl-audio-input';
  audioInputSelect.className = 'setting-select';
  micSelectRow.append(micSelectLabel, audioInputSelect);

  const voiceEnhancementRow = document.createElement('div');
  voiceEnhancementRow.className = 'toggle-row';
  const voiceEnhancementLabel = document.createElement('label');
  voiceEnhancementLabel.htmlFor = 'ctrl-voice-enhancement';
  voiceEnhancementLabel.textContent = 'Peredam noise & auto-gain';
  const voiceEnhancementInput = document.createElement('input');
  voiceEnhancementInput.type = 'checkbox';
  voiceEnhancementInput.id = 'ctrl-voice-enhancement';
  voiceEnhancementRow.append(voiceEnhancementLabel, voiceEnhancementInput);

  const outputSelectRow = document.createElement('div');
  outputSelectRow.className = 'setting-row';
  const outputSelectLabel = document.createElement('label');
  outputSelectLabel.htmlFor = 'ctrl-audio-output';
  outputSelectLabel.className = 'setting-group-label';
  outputSelectLabel.textContent = 'Output suara (Playback / Monitor)';
  const audioOutputSelect = document.createElement('select');
  audioOutputSelect.id = 'ctrl-audio-output';
  audioOutputSelect.className = 'setting-select';
  const audioOutputRoutingHint = document.createElement('p');
  audioOutputRoutingHint.className = 'setting-hint';
  audioOutputRoutingHint.textContent =
    'Di browser seperti Safari iOS, rute output suara (Speaker, AirPods, Bluetooth) mengikuti pengaturan sistem perangkat.';
  outputSelectRow.append(outputSelectLabel, audioOutputSelect, audioOutputRoutingHint);

  const audioMonitorRow = document.createElement('div');
  audioMonitorRow.className = 'toggle-row';
  const audioMonitorLabel = document.createElement('label');
  audioMonitorLabel.htmlFor = 'ctrl-audio-monitor';
  audioMonitorLabel.textContent = 'Monitor suara live (Earphone)';
  const audioMonitorInput = document.createElement('input');
  audioMonitorInput.type = 'checkbox';
  audioMonitorInput.id = 'ctrl-audio-monitor';
  audioMonitorRow.append(audioMonitorLabel, audioMonitorInput);

  const audioMonitorHint = document.createElement('p');
  audioMonitorHint.className = 'setting-hint';
  audioMonitorHint.textContent =
    'Gunakan earphone atau headset saat mengaktifkan monitor suara agar tidak bergema.';

  audioSection.append(
    audioSectionTitle,
    audioEnabledRow,
    micSelectRow,
    voiceEnhancementRow,
    outputSelectRow,
    audioMonitorRow,
    audioMonitorHint
  );

  sheetDialog.append(
    sheetHeader,
    fontRow,
    speedRow,
    bandRow,
    opacityRow,
    alignRow,
    countdownRow,
    camSection,
    audioSection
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
  recordedPreview.muted = false;
  recordedPreview.volume = 1;

  const recordedMeta = document.createElement('p');
  recordedMeta.className = 'recorded-meta';

  const recordedAudioWarn = document.createElement('p');
  recordedAudioWarn.className = 'setting-hint';
  recordedAudioWarn.textContent = 'Rekaman ini tidak memiliki jalur suara karena mikrofon nonaktif.';
  recordedAudioWarn.hidden = true;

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
  recModal.append(recModalHeader, recordedPreview, recordedMeta, recordedAudioWarn, modalActions);
  recModalBackdrop.appendChild(recModal);

  screen.append(
    pageTitle,
    videoEl,
    cameraGrid,
    monitorAudioEl,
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
  let activeActualInfo: CameraActualInfo | null = null;
  let activeHasAudio = false;
  let liveMeasuredFps: number | null = null;
  let detachVideoListeners: (() => void) | null = null;
  let cameraRequestSeq = 0;
  let controlsHidden = false;
  let hideTimerId: number | null = null;
  let countdownTimerId: number | null = null;
  let isCountingDown = false;
  let lastRecorded: RecordedVideo | null = null;
  let isDestroyed = false;

  const wakeLock = new ScreenWakeLock();
  const recorder = new VideoRecorder();
  const audioLevelMonitor = new AudioLevelMonitor();
  const fpsMonitor = new CameraFpsMonitor();

  const syncViewportLayout = (): void => {
    if (
      typeof window.scrollTo === 'function' &&
      (window.scrollX !== 0 ||
        window.scrollY !== 0 ||
        document.documentElement.scrollTop !== 0 ||
        document.body.scrollTop !== 0)
    ) {
      window.scrollTo(0, 0);
    }
    recalculateMetrics(true);
  };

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

  const syncMediaLockState = (): void => {
    const locked = recorder.isRecording();
    recordingLockHint.hidden = !locked;

    facingFrontBtn.disabled = locked;
    facingBackBtn.disabled = locked;
    videoDeviceSelect.disabled = locked;
    res1080Btn.disabled = locked;
    res2kBtn.disabled = locked;
    res4kBtn.disabled = locked;
    fps30Btn.disabled = locked;
    fps60Btn.disabled = locked;
    audioEnabledInput.disabled = locked;
    audioInputSelect.disabled = locked || !settings.audioEnabled;
    voiceEnhancementInput.disabled = locked || !settings.audioEnabled;
    audioOutputSelect.disabled = locked;
    audioMonitorInput.disabled = locked || !settings.audioEnabled;
  };

  const syncRecordButton = (): void => {
    const recording = recorder.isRecording();
    recBtn.classList.toggle('is-recording', recording);
    recBtn.innerHTML = recording ? ICONS.stop : ICONS.record;
    recBtn.setAttribute('aria-label', recording ? 'Hentikan rekaman' : 'Mulai rekam video');
    recBadge.hidden = !recording;
    syncMediaLockState();
  };

  const updateMicVisualState = (hasAudio: boolean, levelPct = 0): void => {
    micIconEl.innerHTML = hasAudio ? ICONS.mic : ICONS.micOff;
    micMeterWrap.classList.toggle('is-muted', !hasAudio);
    micMeterTrack.hidden = !hasAudio;
    micStateText.hidden = hasAudio;
    micMeterFill.style.width = `${Math.max(0, Math.min(100, levelPct))}%`;
    micMeterWrap.setAttribute(
      'aria-label',
      hasAudio ? 'Mikrofon aktif' : 'Mikrofon tidak aktif'
    );
  };

  const syncCameraReadout = (): void => {
    if (!activeActualInfo) {
      camStatusPill.hidden = true;
      actualCamInfo.textContent = 'Kamera belum aktif.';
      camCapabilityInfo.hidden = true;
      camMismatchNote.hidden = true;
      updateMicVisualState(false, 0);
      return;
    }

    const displayFps = liveMeasuredFps ?? activeActualInfo.fps;
    const tier = formatResolutionTier(activeActualInfo.width, activeActualInfo.height);
    const fpsPart = displayFps ? ` · ${displayFps}fps` : '';
    camStatusText.textContent = `${tier}${fpsPart}`;
    camStatusPill.hidden = false;

    const labelPart = activeActualInfo.cameraLabel ? ` (${activeActualInfo.cameraLabel})` : '';
    const fpsLong = displayFps ? ` @ ${displayFps} fps` : '';
    actualCamInfo.textContent = `Aktif: ${activeActualInfo.width}x${activeActualInfo.height}${fpsLong}${labelPart}`;

    const caps = activeActualInfo.capabilities;
    if (caps && (caps.maxWidth || caps.maxHeight || caps.maxFps)) {
      const dimPart =
        caps.maxWidth && caps.maxHeight ? `${caps.maxWidth}x${caps.maxHeight}` : 'Resolusi dinamis';
      const capFpsPart = caps.maxFps ? ` · maks ${caps.maxFps} fps` : '';
      camCapabilityInfo.textContent = `Batas lensa di browser: ${dimPart}${capFpsPart}`;
      camCapabilityInfo.hidden = false;
    } else {
      camCapabilityInfo.hidden = true;
    }

    const liveMismatch = buildCameraMismatchNote(
      settings.videoResolution,
      settings.videoFps,
      activeActualInfo.width,
      activeActualInfo.height,
      displayFps,
      caps
    );
    const note = liveMismatch ?? activeActualInfo.mismatchNote;
    if (note) {
      camMismatchNote.textContent = note;
      camMismatchNote.hidden = false;
    } else {
      camMismatchNote.hidden = true;
    }
  };

  const stopAudioMonitor = (): void => {
    audioLevelMonitor.stop();
    monitorAudioEl.pause();
    monitorAudioEl.srcObject = null;
    updateMicVisualState(false, 0);
  };

  const syncAudioMonitorPlayback = (): void => {
    if (!activeStream || !activeHasAudio || !settings.audioMonitoring) {
      monitorAudioEl.pause();
      monitorAudioEl.srcObject = null;
      return;
    }
    const audioTracks = activeStream.getAudioTracks();
    if (audioTracks.length === 0) {
      monitorAudioEl.pause();
      monitorAudioEl.srcObject = null;
      return;
    }
    monitorAudioEl.srcObject = new MediaStream(audioTracks);
    monitorAudioEl.muted = false;
    monitorAudioEl.volume = 1;
    void applyAudioOutputDevice(monitorAudioEl, settings.audioOutputId);
    void monitorAudioEl.play().catch(() => undefined);
  };

  const populateSelectOptions = (
    selectEl: HTMLSelectElement,
    defaultLabel: string,
    items: Array<{ deviceId: string; label: string }>,
    selectedId: string
  ): void => {
    selectEl.innerHTML = '';
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = defaultLabel;
    selectEl.appendChild(defaultOpt);

    let foundSelected = selectedId === '';
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.deviceId;
      opt.textContent = item.label;
      if (item.deviceId === selectedId) {
        foundSelected = true;
      }
      selectEl.appendChild(opt);
    }

    selectEl.value = foundSelected ? selectedId : '';
  };

  const applyDeviceInventory = (inventory: MediaDeviceInventory): void => {
    videoDeviceRow.hidden = inventory.cameras.length <= 1;
    populateSelectOptions(
      videoDeviceSelect,
      'Otomatis (sesuai lensa)',
      inventory.cameras,
      settings.videoDeviceId
    );
    populateSelectOptions(
      audioInputSelect,
      'Mikrofon default perangkat',
      inventory.microphones,
      settings.audioInputId
    );

    const canSelectOutput =
      inventory.supportsAudioOutputSelection || isAudioOutputSelectionSupported();
    audioOutputSelect.hidden = !canSelectOutput;
    audioOutputRoutingHint.hidden = canSelectOutput;
    if (canSelectOutput) {
      populateSelectOptions(
        audioOutputSelect,
        'Speaker / Output default',
        inventory.speakers,
        settings.audioOutputId
      );
    }
  };

  const refreshMediaDevices = async (): Promise<void> => {
    const inventory = await listMediaDevices();
    if (isDestroyed) {
      return;
    }
    applyDeviceInventory(inventory);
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
    cameraGrid.hidden = !settings.showGrid;

    mirrorBtn.setAttribute('aria-pressed', String(settings.mirrorCamera));
    gridBtn.setAttribute('aria-pressed', String(settings.showGrid));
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
    gridInput.checked = settings.showGrid;

    facingFrontBtn.setAttribute('aria-pressed', String(settings.cameraFacing === 'user'));
    facingBackBtn.setAttribute('aria-pressed', String(settings.cameraFacing === 'environment'));
    res1080Btn.setAttribute('aria-pressed', String(settings.videoResolution === '1080p'));
    res2kBtn.setAttribute('aria-pressed', String(settings.videoResolution === '2k'));
    res4kBtn.setAttribute('aria-pressed', String(settings.videoResolution === '4k'));
    fps30Btn.setAttribute('aria-pressed', String(settings.videoFps === 30));
    fps60Btn.setAttribute('aria-pressed', String(settings.videoFps === 60));

    audioEnabledInput.checked = settings.audioEnabled;
    voiceEnhancementInput.checked = settings.voiceEnhancement;
    audioMonitorInput.checked = settings.audioMonitoring;
    videoDeviceSelect.value = settings.videoDeviceId;
    audioInputSelect.value = settings.audioInputId;
    audioOutputSelect.value = settings.audioOutputId;

    syncMediaLockState();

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
    void refreshMediaDevices();
    closeSheetBtn.focus();
  };

  const closeSettingsSheet = (): void => {
    sheetBackdrop.hidden = true;
    settingsBtn.setAttribute('aria-expanded', 'false');
    settingsBtn.focus();
    syncViewportLayout();
  };

  const revokeLastRecorded = (): void => {
    if (lastRecorded) {
      URL.revokeObjectURL(lastRecorded.url);
      lastRecorded = null;
    }
    recordedPreview.onloadedmetadata = null;
    recordedPreview.removeAttribute('src');
    recordedPreview.load();
  };

  const formatRecordedMetaText = (
    video: RecordedVideo,
    width: number,
    height: number
  ): string => {
    const audioLabel = video.hasAudio ? 'Dengan suara' : 'Tanpa suara';
    const fpsPart = video.fps ? ` · ${video.fps}fps` : '';
    const tier = formatResolutionTier(width, height);
    return `${formatDuration(video.durationSec)} · ${formatFileSize(video.blob.size)} · ${video.extension.toUpperCase()} · ${tier} (${width}x${height})${fpsPart} · ${audioLabel}`;
  };

  const openRecordedModal = (video: RecordedVideo): void => {
    revokeLastRecorded();
    lastRecorded = video;
    if (video.width > 0 && video.height > 0) {
      recordedPreview.style.aspectRatio = `${video.width} / ${video.height}`;
    } else {
      recordedPreview.style.aspectRatio = '9 / 16';
    }
    recordedPreview.onloadedmetadata = () => {
      if (recordedPreview.videoWidth > 0 && recordedPreview.videoHeight > 0 && lastRecorded === video) {
        recordedPreview.style.aspectRatio = `${recordedPreview.videoWidth} / ${recordedPreview.videoHeight}`;
        recordedMeta.textContent = formatRecordedMetaText(
          video,
          recordedPreview.videoWidth,
          recordedPreview.videoHeight
        );
      }
    };
    recordedPreview.src = video.url;
    recordedPreview.muted = false;
    recordedPreview.volume = 1;
    void applyAudioOutputDevice(recordedPreview, settings.audioOutputId);

    recordedMeta.textContent = formatRecordedMetaText(video, video.width, video.height);
    recordedAudioWarn.hidden = video.hasAudio;

    downloadLink.href = video.url;
    downloadLink.download = video.filename;

    // Show Web Share option when device supports sharing video files (useful on iOS).
    let canShareFile = false;
    try {
      const file = new File([video.blob], video.filename, { type: video.mimeType });
      canShareFile =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    } catch {
      canShareFile = false;
    }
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
      recorder.start(
        activeStream,
        (elapsedSec) => {
          recTimerText.textContent = `REC ${formatDuration(elapsedSec)}`;
        },
        {
          width: videoEl.videoWidth > 0 ? videoEl.videoWidth : activeActualInfo?.width,
          height: videoEl.videoHeight > 0 ? videoEl.videoHeight : activeActualInfo?.height,
          fps: liveMeasuredFps ?? activeActualInfo?.fps ?? null
        }
      );
      syncRecordButton();
    } catch (err) {
      syncRecordButton();
      errorText.textContent = err instanceof Error ? err.message : 'Gagal memulai rekaman.';
      errorCard.hidden = false;
    }
  };

  const attachVideoElementListeners = (targetVideo: HTMLVideoElement): (() => void) => {
    const syncActualVideoDimensions = (): void => {
      if (isDestroyed || targetVideo !== videoEl) {
        return;
      }
      if (activeActualInfo && targetVideo.videoWidth > 0 && targetVideo.videoHeight > 0) {
        if (
          activeActualInfo.width !== targetVideo.videoWidth ||
          activeActualInfo.height !== targetVideo.videoHeight
        ) {
          activeActualInfo = {
            ...activeActualInfo,
            width: targetVideo.videoWidth,
            height: targetVideo.videoHeight
          };
          syncCameraReadout();
        }
      }
      syncViewportLayout();
    };

    targetVideo.addEventListener('loadedmetadata', syncActualVideoDimensions);
    targetVideo.addEventListener('resize', syncActualVideoDimensions);
    return () => {
      targetVideo.removeEventListener('loadedmetadata', syncActualVideoDimensions);
      targetVideo.removeEventListener('resize', syncActualVideoDimensions);
    };
  };

  const initCamera = async (): Promise<void> => {
    const reqId = ++cameraRequestSeq;
    loadingCard.hidden = false;
    errorCard.hidden = true;
    audioNoticeCard.hidden = true;
    recBtn.disabled = true;

    fpsMonitor.stop();
    stopAudioMonitor();
    detachVideoListeners?.();
    detachVideoListeners = null;
    stopCameraStream(activeStream, videoEl);
    activeStream = null;
    activeActualInfo = null;
    activeHasAudio = false;
    liveMeasuredFps = null;
    syncCameraReadout();

    // Swap in a fresh <video> element so mobile browsers never reuse a shrunk SurfaceTexture rect.
    const nextVideoEl = createCameraVideoElement(settings.mirrorCamera);
    videoEl.replaceWith(nextVideoEl);
    videoEl = nextVideoEl;
    detachVideoListeners = attachVideoElementListeners(videoEl);

    const result = await startCamera(videoEl, {
      facingMode: settings.cameraFacing,
      resolution: settings.videoResolution,
      fps: settings.videoFps,
      videoDeviceId: settings.videoDeviceId,
      audioEnabled: settings.audioEnabled,
      audioInputId: settings.audioInputId,
      voiceEnhancement: settings.voiceEnhancement
    });

    if (isDestroyed || reqId !== cameraRequestSeq) {
      stopCameraStream(result.stream, null);
      return;
    }

    loadingCard.hidden = true;
    if (!result.stream) {
      errorText.textContent = result.errorMessage ?? 'Kamera tidak tersedia.';
      errorCard.hidden = false;
      recBtn.disabled = true;
      syncCameraReadout();
      return;
    }

    activeStream = result.stream;
    activeActualInfo = result.actual;
    if (activeActualInfo && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      activeActualInfo = {
        ...activeActualInfo,
        width: videoEl.videoWidth,
        height: videoEl.videoHeight
      };
    }
    activeHasAudio = result.hasAudio;
    syncCameraReadout();
    syncViewportLayout();

    fpsMonitor.start(videoEl, (measuredFps) => {
      if (isDestroyed || reqId !== cameraRequestSeq) {
        return;
      }
      const prevFps = liveMeasuredFps ?? activeActualInfo?.fps ?? 0;
      if (liveMeasuredFps === null || Math.abs(measuredFps - prevFps) >= 2) {
        liveMeasuredFps = measuredFps;
        syncCameraReadout();
      }
    });

    if (result.hasAudio) {
      updateMicVisualState(true, 0);
      audioLevelMonitor.start(result.stream, (levelPct) => {
        if (!isDestroyed && activeHasAudio) {
          updateMicVisualState(true, levelPct);
        }
      });
      syncAudioMonitorPlayback();
      audioNoticeCard.hidden = true;
    } else {
      updateMicVisualState(false, 0);
      if (result.audioMutedBySetting) {
        audioNoticeCard.hidden = true;
      } else {
        audioNoticeText.textContent =
          result.audioErrorMessage ?? 'Mikrofon tidak aktif. Video akan direkam tanpa suara.';
        audioNoticeCard.hidden = false;
      }
    }

    recBtn.disabled = !isRecordingSupported();
    void refreshMediaDevices();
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
    try {
      scriptViewport.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on browsers that restrict synthetic/cancelled touches.
    }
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
    try {
      if (scriptViewport.hasPointerCapture(e.pointerId)) {
        scriptViewport.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors when touch was cancelled by the OS.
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

  gridBtn.addEventListener('click', () => {
    updateSettings({ showGrid: !settings.showGrid });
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

  enableMicBtn.addEventListener('click', () => {
    updateSettings({ audioEnabled: true });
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

  gridInput.addEventListener('change', () => {
    updateSettings({ showGrid: gridInput.checked });
  });

  facingFrontBtn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ cameraFacing: 'user', mirrorCamera: true, videoDeviceId: '' });
    void initCamera();
  });

  facingBackBtn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ cameraFacing: 'environment', mirrorCamera: false, videoDeviceId: '' });
    void initCamera();
  });

  videoDeviceSelect.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoDeviceId: videoDeviceSelect.value });
    void initCamera();
  });

  res1080Btn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoResolution: '1080p' });
    void initCamera();
  });

  res2kBtn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoResolution: '2k' });
    void initCamera();
  });

  res4kBtn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoResolution: '4k' });
    void initCamera();
  });

  fps30Btn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoFps: 30 });
    void initCamera();
  });

  fps60Btn.addEventListener('click', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ videoFps: 60 });
    void initCamera();
  });

  audioEnabledInput.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ audioEnabled: audioEnabledInput.checked });
    void initCamera();
  });

  audioInputSelect.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ audioInputId: audioInputSelect.value });
    void initCamera();
  });

  voiceEnhancementInput.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ voiceEnhancement: voiceEnhancementInput.checked });
    void initCamera();
  });

  audioOutputSelect.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ audioOutputId: audioOutputSelect.value });
    void applyAudioOutputDevice(monitorAudioEl, settings.audioOutputId);
    void applyAudioOutputDevice(recordedPreview, settings.audioOutputId);
  });

  audioMonitorInput.addEventListener('change', () => {
    if (recorder.isRecording()) {
      return;
    }
    updateSettings({ audioMonitoring: audioMonitorInput.checked });
    syncAudioMonitorPlayback();
  });

  const handleDeviceChange = (): void => {
    void refreshMediaDevices();
  };
  navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden' && scroller.isPlaying()) {
      pausePlayback();
    } else if (document.visibilityState === 'visible') {
      syncViewportLayout();
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('resize', syncViewportLayout);
  window.addEventListener('orientationchange', syncViewportLayout);
  window.visualViewport?.addEventListener('resize', syncViewportLayout);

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
  syncViewportLayout();
  applyDeviceInventory({
    cameras: [],
    microphones: [],
    speakers: [],
    supportsAudioOutputSelection: isAudioOutputSelectionSupported()
  });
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
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', syncViewportLayout);
      window.removeEventListener('orientationchange', syncViewportLayout);
      window.visualViewport?.removeEventListener('resize', syncViewportLayout);
      scriptViewport.removeEventListener('pointerdown', onPointerDown);
      scriptViewport.removeEventListener('pointermove', onPointerMove);
      scriptViewport.removeEventListener('pointerup', onPointerUp);
      scriptViewport.removeEventListener('pointercancel', onPointerUp);
      scriptViewport.removeEventListener('wheel', onWheel);
      fpsMonitor.stop();
      detachVideoListeners?.();
      detachVideoListeners = null;
      stopAudioMonitor();
      stopCameraStream(activeStream, videoEl);
      revokeLastRecorded();
      void wakeLock.disable();
    }
  };
}
