import { useCallback, useEffect, useState } from 'react';

interface DocumentWithWebkitFullscreen extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface HTMLElementWithWebkitFullscreen extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const nav = navigator as NavigatorWithStandalone;
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

function detectFullscreenSupported(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const doc = document as DocumentWithWebkitFullscreen;
  const el = document.documentElement as HTMLElementWithWebkitFullscreen;
  const hasRequest =
    typeof el.requestFullscreen === 'function' ||
    typeof el.webkitRequestFullscreen === 'function';
  const enabled = doc.fullscreenEnabled !== false && doc.webkitFullscreenEnabled !== false;
  return hasRequest && enabled;
}

function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const doc = document as DocumentWithWebkitFullscreen;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

export interface FullscreenState {
  isFullscreen: boolean;
  isSupported: boolean;
  isStandalone: boolean;
  toggleFullscreen: () => Promise<boolean>;
}

export function useFullscreen(): FullscreenState {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isDocumentFullscreen());
  const [isSupported, setIsSupported] = useState<boolean>(() => detectFullscreenSupported());
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());

  useEffect(() => {
    setIsSupported(detectFullscreenSupported());
    setIsStandalone(detectStandalone());
    setIsFullscreen(isDocumentFullscreen());

    const onChange = (): void => {
      setIsFullscreen(isDocumentFullscreen());
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (): void => {
      setIsStandalone(detectStandalone());
    };

    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    mediaQuery.addEventListener?.('change', onDisplayModeChange);

    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
      mediaQuery.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async (): Promise<boolean> => {
    if (!detectFullscreenSupported()) {
      return false;
    }

    const doc = document as DocumentWithWebkitFullscreen;
    const el = document.documentElement as HTMLElementWithWebkitFullscreen;

    try {
      if (isDocumentFullscreen()) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
        return true;
      }

      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  return {
    isFullscreen,
    isSupported,
    isStandalone,
    toggleFullscreen,
  };
}
