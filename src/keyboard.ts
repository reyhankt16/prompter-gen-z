export interface PrompterKeyHandlers {
  onTogglePlay: () => void;
  onSpeedDelta: (delta: number) => void;
  onFontDelta: (delta: number) => void;
  onReset: () => void;
  onEscape: () => void;
}

export function attachPrompterKeyboard(handlers: PrompterKeyHandlers): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
      if (event.key === 'Escape') {
        handlers.onEscape();
      }
      return;
    }

    switch (event.key) {
      case ' ':
      case 'Spacebar':
        // Let Space activate focused buttons natively instead of hijacking play/pause.
        if (target && target.tagName === 'BUTTON') {
          return;
        }
        event.preventDefault();
        handlers.onTogglePlay();
        break;
      case 'ArrowUp':
        event.preventDefault();
        handlers.onSpeedDelta(0.5);
        break;
      case 'ArrowDown':
        event.preventDefault();
        handlers.onSpeedDelta(-0.5);
        break;
      case '+':
      case '=':
        event.preventDefault();
        handlers.onFontDelta(2);
        break;
      case '-':
      case '_':
        event.preventDefault();
        handlers.onFontDelta(-2);
        break;
      case 'r':
      case 'R':
        event.preventDefault();
        handlers.onReset();
        break;
      case 'Escape':
        event.preventDefault();
        handlers.onEscape();
        break;
      default:
        break;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
