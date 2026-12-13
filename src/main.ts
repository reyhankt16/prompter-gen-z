import './styles.css';
import { EditorView, mountEditor } from './editor';
import { initInstallListener } from './install';
import { PrompterView, mountPrompter } from './prompter';
import { PrompterSettings, loadState, saveScript, saveSettings } from './state';

initInstallListener();

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Elemen #app tidak ditemukan.');
}

const state = loadState();
let activeEditor: EditorView | null = null;
let activePrompter: PrompterView | null = null;

function resetViewportForNavigation(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  if (
    typeof window.scrollTo === 'function' &&
    (window.scrollX !== 0 ||
      window.scrollY !== 0 ||
      document.documentElement.scrollTop !== 0 ||
      document.body.scrollTop !== 0)
  ) {
    window.scrollTo(0, 0);
  }
}

function showEditor(): void {
  activePrompter?.destroy();
  activePrompter = null;
  document.documentElement.classList.remove('is-prompter-active');
  resetViewportForNavigation();
  activeEditor = mountEditor(
    appRoot as HTMLElement,
    state.script,
    state.settings.speed,
    (nextScript) => {
      state.script = nextScript;
      saveScript(nextScript);
    },
    (scriptToRun) => {
      state.script = scriptToRun;
      saveScript(scriptToRun);
      showPrompter();
    }
  );
}

function showPrompter(): void {
  activeEditor?.destroy();
  activeEditor = null;
  document.documentElement.classList.add('is-prompter-active');
  resetViewportForNavigation();
  activePrompter = mountPrompter(
    appRoot as HTMLElement,
    state.script,
    state.settings,
    (nextSettings: PrompterSettings) => {
      state.settings = nextSettings;
      saveSettings(nextSettings);
    },
    () => {
      showEditor();
    }
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => undefined);
  });
}

showEditor();
