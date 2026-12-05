import { ICONS } from './icons';
import {
  canPromptNativeInstall,
  isAppInstalled,
  subscribeInstallState,
  triggerNativeInstall
} from './install';
import { createInstallSheet } from './installSheet';
import {
  SAMPLE_SCRIPT,
  countWords,
  estimateReadingSeconds,
  formatEstimateLabel
} from './state';

export interface EditorView {
  destroy: () => void;
}

export function mountEditor(
  root: HTMLElement,
  initialScript: string,
  speedLevel: number,
  onScriptChange: (script: string) => void,
  onStartPrompter: (script: string) => void
): EditorView {
  root.innerHTML = '';

  const shell = document.createElement('div');
  shell.className = 'editor-shell';

  const header = document.createElement('header');
  header.className = 'editor-header';

  const title = document.createElement('h1');
  title.className = 'editor-title';
  title.textContent = 'Prompter Gen Z';

  const headerActions = document.createElement('div');
  headerActions.className = 'editor-header-actions';

  const saveStatus = document.createElement('p');
  saveStatus.className = 'save-status';
  saveStatus.textContent = initialScript.trim() ? 'Tersimpan di perangkat' : 'Siap menulis';

  const installBtn = document.createElement('button');
  installBtn.type = 'button';
  installBtn.className = 'btn btn-secondary btn-install';
  installBtn.innerHTML = `${ICONS.download}<span>Install App</span>`;

  headerActions.append(saveStatus, installBtn);
  header.append(title, headerActions);

  const main = document.createElement('main');
  main.className = 'editor-main';

  const metaRow = document.createElement('div');
  metaRow.className = 'editor-meta-row';

  const label = document.createElement('label');
  label.className = 'editor-label';
  label.htmlFor = 'script-input';
  label.textContent = 'Naskah kamu';

  const metrics = document.createElement('span');
  metrics.className = 'script-metrics';

  metaRow.append(label, metrics);

  const textarea = document.createElement('textarea');
  textarea.id = 'script-input';
  textarea.className = 'script-textarea';
  textarea.placeholder = 'Tulis atau tempel naskah di sini...';
  textarea.value = initialScript;

  const emptyHint = document.createElement('p');
  emptyHint.className = 'editor-empty-hint';
  emptyHint.textContent =
    'Belum ada naskah. Ketik naskah sendiri atau pakai contoh di bawah untuk langsung coba.';

  const actionsRow = document.createElement('div');
  actionsRow.className = 'editor-actions-row';

  const utilityGroup = document.createElement('div');
  utilityGroup.className = 'editor-utility-group';

  const sampleBtn = document.createElement('button');
  sampleBtn.type = 'button';
  sampleBtn.className = 'btn btn-secondary';
  sampleBtn.textContent = 'Pakai contoh script';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn btn-ghost';
  clearBtn.textContent = 'Bersihkan';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'btn btn-ghost';
  undoBtn.textContent = 'Kembalikan';
  undoBtn.hidden = true;

  utilityGroup.append(sampleBtn, clearBtn, undoBtn);

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'btn btn-primary btn-start';
  startBtn.textContent = 'Mulai Prompting';

  const installSheet = createInstallSheet(
    () => {
      saveStatus.textContent = 'Aplikasi terpasang';
      syncInstallVisibility();
    },
    () => {
      if (!installBtn.hidden) {
        installBtn.focus();
      }
    }
  );

  actionsRow.append(utilityGroup, startBtn);
  main.append(metaRow, textarea, emptyHint, actionsRow);
  shell.append(header, main, installSheet.backdrop);
  root.append(shell);

  let lastClearedScript = '';

  const syncUi = (value: string): void => {
    const words = countWords(value);
    const isEmpty = words === 0;

    if (isEmpty) {
      metrics.textContent = '0 kata';
    } else {
      const est = formatEstimateLabel(estimateReadingSeconds(words, speedLevel));
      metrics.textContent = `${words} kata · ${est}`;
    }

    emptyHint.hidden = !isEmpty;
    clearBtn.hidden = isEmpty;
    sampleBtn.hidden = !isEmpty;
    startBtn.disabled = isEmpty;
  };

  const handleInput = (): void => {
    const value = textarea.value;
    lastClearedScript = '';
    undoBtn.hidden = true;
    onScriptChange(value);
    saveStatus.textContent = value.trim() ? 'Tersimpan di perangkat' : 'Siap menulis';
    syncUi(value);
  };

  const handleSample = (): void => {
    textarea.value = SAMPLE_SCRIPT;
    lastClearedScript = '';
    undoBtn.hidden = true;
    onScriptChange(SAMPLE_SCRIPT);
    saveStatus.textContent = 'Tersimpan di perangkat';
    syncUi(SAMPLE_SCRIPT);
    textarea.focus();
  };

  const handleClear = (): void => {
    lastClearedScript = textarea.value;
    textarea.value = '';
    onScriptChange('');
    saveStatus.textContent = 'Naskah dibersihkan';
    undoBtn.hidden = !lastClearedScript.trim();
    syncUi('');
    textarea.focus();
  };

  const handleUndo = (): void => {
    if (!lastClearedScript) {
      return;
    }
    textarea.value = lastClearedScript;
    onScriptChange(lastClearedScript);
    saveStatus.textContent = 'Tersimpan di perangkat';
    lastClearedScript = '';
    undoBtn.hidden = true;
    syncUi(textarea.value);
    textarea.focus();
  };

  const handleStart = (): void => {
    if (!textarea.value.trim()) {
      return;
    }
    onStartPrompter(textarea.value);
  };

  const syncInstallVisibility = (): void => {
    installBtn.hidden = isAppInstalled();
    installSheet.sync();
  };

  const handleInstallClick = async (): Promise<void> => {
    if (canPromptNativeInstall()) {
      const outcome = await triggerNativeInstall();
      syncInstallVisibility();
      if (outcome === 'accepted') {
        saveStatus.textContent = 'Aplikasi terpasang';
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    installSheet.open();
  };

  const unsubscribeInstall = subscribeInstallState(syncInstallVisibility);
  syncInstallVisibility();

  textarea.addEventListener('input', handleInput);
  sampleBtn.addEventListener('click', handleSample);
  clearBtn.addEventListener('click', handleClear);
  undoBtn.addEventListener('click', handleUndo);
  startBtn.addEventListener('click', handleStart);
  installBtn.addEventListener('click', handleInstallClick);

  syncUi(initialScript);

  return {
    destroy: () => {
      unsubscribeInstall();
      installSheet.destroy();
      textarea.removeEventListener('input', handleInput);
      sampleBtn.removeEventListener('click', handleSample);
      clearBtn.removeEventListener('click', handleClear);
      undoBtn.removeEventListener('click', handleUndo);
      startBtn.removeEventListener('click', handleStart);
      installBtn.removeEventListener('click', handleInstallClick);
    }
  };
}
