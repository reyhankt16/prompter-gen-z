import { ICONS } from './icons';
import {
  canPromptNativeInstall,
  detectInstallPlatform,
  isIosNonSafari,
  triggerNativeInstall
} from './install';

export interface InstallSheetController {
  backdrop: HTMLElement;
  open: () => void;
  close: () => void;
  sync: () => void;
  destroy: () => void;
}

/** Build the interactive Install App bottom sheet for Android and iOS. */
export function createInstallSheet(
  onInstalled: () => void,
  onCloseReturnFocus: () => void
): InstallSheetController {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.hidden = true;

  const sheet = document.createElement('div');
  sheet.className = 'settings-sheet install-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'install-sheet-title');

  const header = document.createElement('div');
  header.className = 'sheet-header';

  const title = document.createElement('h2');
  title.id = 'install-sheet-title';
  title.className = 'sheet-title';
  title.textContent = 'Install Prompter Gen Z';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-only-btn';
  closeBtn.setAttribute('aria-label', 'Tutup panduan install');
  closeBtn.innerHTML = ICONS.close;

  header.append(title, closeBtn);

  const lead = document.createElement('p');
  lead.className = 'install-lead';
  lead.textContent =
    'Pasang di layar utama HP agar terbuka layar penuh tanpa address bar browser.';

  const nativeBox = document.createElement('div');
  nativeBox.className = 'install-native-box';
  nativeBox.hidden = true;

  const nativeBtn = document.createElement('button');
  nativeBtn.type = 'button';
  nativeBtn.className = 'btn btn-primary btn-install-now';
  nativeBtn.innerHTML = `${ICONS.download}<span>Install Langsung Sekarang</span>`;
  nativeBox.append(nativeBtn);

  const tabRow = document.createElement('div');
  tabRow.className = 'segmented-row';
  tabRow.setAttribute('role', 'group');
  tabRow.setAttribute('aria-label', 'Pilih sistem operasi HP');

  const androidTab = document.createElement('button');
  androidTab.type = 'button';
  androidTab.className = 'seg-btn';
  androidTab.dataset.os = 'android';
  androidTab.textContent = 'Android';

  const iosTab = document.createElement('button');
  iosTab.type = 'button';
  iosTab.className = 'seg-btn';
  iosTab.dataset.os = 'ios';
  iosTab.textContent = 'iOS (iPhone / iPad)';

  tabRow.append(androidTab, iosTab);

  const androidPanel = document.createElement('div');
  androidPanel.className = 'install-panel';

  const androidHint = document.createElement('p');
  androidHint.className = 'install-panel-hint';
  androidHint.textContent = 'Gunakan Google Chrome atau Microsoft Edge di Android:';

  const androidList = document.createElement('ol');
  androidList.className = 'install-steps';
  for (const stepText of [
    'Buka link aplikasi ini di Google Chrome.',
    'Ketuk menu titik tiga di pojok kanan atas browser.',
    'Pilih "Tambahkan ke layar utama" atau "Install app", lalu ketuk Install.'
  ]) {
    const li = document.createElement('li');
    li.textContent = stepText;
    androidList.append(li);
  }
  androidPanel.append(androidHint, androidList);

  const iosPanel = document.createElement('div');
  iosPanel.className = 'install-panel';

  const iosNotice = document.createElement('p');
  iosNotice.className = 'install-notice';
  iosNotice.textContent =
    'Saat ini Anda tidak memakai Safari. Di iPhone atau iPad, fitur pasang ke layar utama hanya tersedia lewat browser Safari.';
  iosNotice.hidden = !isIosNonSafari();

  const iosHint = document.createElement('p');
  iosHint.className = 'install-panel-hint';
  iosHint.textContent = 'Gunakan browser Safari di iPhone atau iPad:';

  const iosList = document.createElement('ol');
  iosList.className = 'install-steps';
  for (const stepText of [
    'Buka link aplikasi ini menggunakan browser Safari.',
    'Ketuk tombol Share (ikon kotak dengan panah ke atas).',
    'Gulir ke bawah, pilih "Add to Home Screen" (Tambahkan ke Layar Utama), lalu ketuk Add.'
  ]) {
    const li = document.createElement('li');
    li.textContent = stepText;
    iosList.append(li);
  }
  iosPanel.append(iosNotice, iosHint, iosList);

  const footer = document.createElement('div');
  footer.className = 'install-actions-footer';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn btn-ghost btn-copy-link';
  copyBtn.innerHTML = `${ICONS.copy}<span>Salin Link Aplikasi</span>`;

  const copyStatus = document.createElement('p');
  copyStatus.className = 'install-copy-status';
  copyStatus.setAttribute('role', 'status');
  copyStatus.setAttribute('aria-live', 'polite');

  footer.append(copyBtn, copyStatus);

  sheet.append(header, lead, nativeBox, tabRow, androidPanel, iosPanel, footer);
  backdrop.append(sheet);

  let selectedOs: 'android' | 'ios' =
    detectInstallPlatform() === 'ios' ? 'ios' : 'android';

  const syncTabs = (): void => {
    const isIos = selectedOs === 'ios';
    androidTab.setAttribute('aria-pressed', String(!isIos));
    iosTab.setAttribute('aria-pressed', String(isIos));
    androidPanel.hidden = isIos;
    iosPanel.hidden = !isIos;
  };

  const sync = (): void => {
    nativeBox.hidden = !canPromptNativeInstall();
    iosNotice.hidden = !isIosNonSafari();
    syncTabs();
  };

  const open = (): void => {
    selectedOs = detectInstallPlatform() === 'ios' ? 'ios' : 'android';
    copyStatus.textContent = '';
    sync();
    backdrop.hidden = false;
    closeBtn.focus();
  };

  const close = (): void => {
    if (backdrop.hidden) {
      return;
    }
    backdrop.hidden = true;
    onCloseReturnFocus();
  };

  const handleAndroidTab = (): void => {
    selectedOs = 'android';
    syncTabs();
  };

  const handleIosTab = (): void => {
    selectedOs = 'ios';
    syncTabs();
  };

  const handleNativeInstall = async (): Promise<void> => {
    const outcome = await triggerNativeInstall();
    sync();
    if (outcome === 'accepted') {
      onInstalled();
      close();
    }
  };

  const handleCopyLink = async (): Promise<void> => {
    const url = window.location.href;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copyStatus.textContent = 'Link disalin. Buka di Safari (iOS) atau Chrome (Android).';
        return;
      }
    } catch {
      // Fallback message below when clipboard permission is unavailable.
    }
    copyStatus.textContent = `Salin link ini secara manual: ${url}`;
  };

  const handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === backdrop) {
      close();
    }
  };

  const handleKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !backdrop.hidden) {
      event.preventDefault();
      close();
    }
  };

  closeBtn.addEventListener('click', close);
  androidTab.addEventListener('click', handleAndroidTab);
  iosTab.addEventListener('click', handleIosTab);
  nativeBtn.addEventListener('click', handleNativeInstall);
  copyBtn.addEventListener('click', handleCopyLink);
  backdrop.addEventListener('click', handleBackdropClick);
  window.addEventListener('keydown', handleKeydown);

  sync();

  return {
    backdrop,
    open,
    close,
    sync,
    destroy: () => {
      closeBtn.removeEventListener('click', close);
      androidTab.removeEventListener('click', handleAndroidTab);
      iosTab.removeEventListener('click', handleIosTab);
      nativeBtn.removeEventListener('click', handleNativeInstall);
      copyBtn.removeEventListener('click', handleCopyLink);
      backdrop.removeEventListener('click', handleBackdropClick);
      window.removeEventListener('keydown', handleKeydown);
    }
  };
}
