import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountEditor } from '../editor';
import {
  canPromptNativeInstall,
  detectInstallPlatform,
  initInstallListener,
  isAppInstalled,
  isIosNonSafari,
  resetInstallStateForTest
} from '../install';

describe('PWA install helper and sheet', () => {
  let root: HTMLElement;

  beforeEach(() => {
    resetInstallStateForTest();
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
    resetInstallStateForTest();
    vi.restoreAllMocks();
  });

  it('detects iOS, iPadOS, Android, and desktop user agents', () => {
    expect(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)).toBe('ios');
    expect(detectInstallPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(detectInstallPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe('android');
    expect(detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('desktop');
  });

  it('identifies iOS non-Safari browsers accurately', () => {
    expect(isIosNonSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) CriOS/120.0', 5)).toBe(true);
    expect(isIosNonSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FxiOS/120.0', 5)).toBe(true);
    expect(isIosNonSafari('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Safari/604.1', 5)).toBe(false);
    expect(isIosNonSafari('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120.0', 5)).toBe(false);
  });

  it('opens install sheet, switches Android/iOS tabs, copies link, and closes on Escape', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });

    const view = mountEditor(root, '', 3.5, vi.fn(), vi.fn());
    const installBtn = root.querySelector('.btn-install') as HTMLButtonElement;
    const backdrop = root.querySelector('.sheet-backdrop') as HTMLElement;
    const androidTab = root.querySelector('button[data-os="android"]') as HTMLButtonElement;
    const iosTab = root.querySelector('button[data-os="ios"]') as HTMLButtonElement;
    const copyBtn = root.querySelector('.btn-copy-link') as HTMLButtonElement;
    const copyStatus = root.querySelector('.install-copy-status') as HTMLElement;

    expect(installBtn.hidden).toBe(false);
    expect(backdrop.hidden).toBe(true);

    installBtn.click();
    expect(backdrop.hidden).toBe(false);
    expect(androidTab.getAttribute('aria-pressed')).toBe('true');
    expect(iosTab.getAttribute('aria-pressed')).toBe('false');

    iosTab.click();
    expect(iosTab.getAttribute('aria-pressed')).toBe('true');
    expect(androidTab.getAttribute('aria-pressed')).toBe('false');

    copyBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(copyStatus.textContent).toContain('Link disalin');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(backdrop.hidden).toBe(true);
    expect(document.activeElement).toBe(installBtn);

    view.destroy();
  });

  it('triggers native install prompt on beforeinstallprompt and hides button when accepted', async () => {
    initInstallListener();
    const view = mountEditor(root, '', 3.5, vi.fn(), vi.fn());

    const installBtn = root.querySelector('.btn-install') as HTMLButtonElement;
    const saveStatus = root.querySelector('.save-status') as HTMLElement;

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const promptEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    promptEvent.prompt = promptMock;
    promptEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

    window.dispatchEvent(promptEvent);
    expect(promptEvent.defaultPrevented).toBe(true);
    expect(canPromptNativeInstall()).toBe(true);

    installBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(isAppInstalled()).toBe(true);
    expect(installBtn.hidden).toBe(true);
    expect(saveStatus.textContent).toBe('Aplikasi terpasang');

    view.destroy();
  });
});
