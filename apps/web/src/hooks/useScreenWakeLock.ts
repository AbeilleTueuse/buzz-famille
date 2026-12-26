import { useEffect } from 'react';

/**
 * Micro-vidéo MP4 H.264 silencieuse (16×16, 1 fps, 1 s, baseline + faststart, ~1,4 Ko)
 * utilisée comme repli lorsque `navigator.wakeLock` est indisponible (ex. LAN HTTP)
 * ou refusé par le navigateur (ex. Safari iOS).
 */
const SILENT_MP4_DATA_URI =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMQbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAjp0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAGybWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABXW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAR1zdGJsAAAAuXN0c2QAAAAAAAAAAQAAAKlhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zNS4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAL2F2Y0MBQsAK/+EAFmdCwArZHsBEAAADAAQAAAMACDxImSABAAZoy4BlLIAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAUGAAAFBgAAAAYc3R0cwAAAAAAAAABAAAAAQAAQAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAFHN0c3oAAAAAAAACgwAAAAEAAAAUc3RjbwAAAAAAAAABAAADQAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjAuMTguMTAwAAAACGZyZWUAAAKLbWRhdAAAAnAGBf//bNxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxNzIgYzFjOTkzMSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTUxLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAALZYiEBXyYoAAhI4A=';

export type ScreenWakeLockMode = 'idle' | 'native' | 'video';

export interface WakeLockSentinelLike {
  readonly released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

export interface NavigatorWakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

export interface SilentVideoLike {
  readonly paused: boolean;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (type: 'pause' | 'playing', listener: () => void) => void;
  removeEventListener: (type: 'pause' | 'playing', listener: () => void) => void;
  dispose: () => void;
}

export interface WakeLockEnvironment {
  getVisibilityState: () => DocumentVisibilityState;
  getNativeWakeLock: () => NavigatorWakeLockLike | undefined;
  createSilentVideo: () => SilentVideoLike;
  addListener: (
    type: 'pointerdown' | 'click' | 'visibilitychange',
    listener: () => void,
    options?: AddEventListenerOptions,
  ) => void;
  removeListener: (
    type: 'pointerdown' | 'click' | 'visibilitychange',
    listener: () => void,
  ) => void;
}

export interface ScreenWakeLockController {
  start: () => void;
  dispose: () => void;
  getMode: () => ScreenWakeLockMode;
  isNeedsGesture: () => boolean;
}

function createDomSilentVideo(doc: Document): SilentVideoLike {
  const video = doc.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.tabIndex = -1;
  video.setAttribute('muted', '');
  video.setAttribute('loop', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.setAttribute('aria-hidden', 'true');
  video.style.position = 'fixed';
  video.style.left = '0';
  video.style.bottom = '0';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0.01';
  video.style.pointerEvents = 'none';
  video.style.zIndex = '-1';
  video.src = SILENT_MP4_DATA_URI;

  doc.body.appendChild(video);

  return {
    get paused(): boolean {
      return video.paused;
    },
    play: async (): Promise<void> => {
      await video.play();
    },
    pause: (): void => {
      video.pause();
    },
    addEventListener: (type, listener): void => {
      video.addEventListener(type, listener);
    },
    removeEventListener: (type, listener): void => {
      video.removeEventListener(type, listener);
    },
    dispose: (): void => {
      try {
        video.pause();
      } catch {
        // Ignoré lors du démontage
      }
      video.removeAttribute('src');
      if (typeof video.load === 'function') {
        try {
          video.load();
        } catch {
          // Ignoré dans certains environnements restreints
        }
      }
      video.remove();
    },
  };
}

function createBrowserEnvironment(doc: Document, nav: Navigator): WakeLockEnvironment {
  return {
    getVisibilityState: () => doc.visibilityState,
    getNativeWakeLock: () => {
      if ('wakeLock' in nav && nav.wakeLock && typeof nav.wakeLock.request === 'function') {
        return nav.wakeLock;
      }
      return undefined;
    },
    createSilentVideo: () => createDomSilentVideo(doc),
    addListener: (type, listener, options) => {
      doc.addEventListener(type, listener, options);
    },
    removeListener: (type, listener) => {
      doc.removeEventListener(type, listener);
    },
  };
}

export function createScreenWakeLockController(
  env: WakeLockEnvironment,
): ScreenWakeLockController {
  let started = false;
  let disposed = false;
  let activated = false;
  let mode: ScreenWakeLockMode = 'idle';

  let nativeSentinel: WakeLockSentinelLike | null = null;
  let nativeRequestInFlight = false;
  let nativeFallbackActive = false;

  let video: SilentVideoLike | null = null;
  let videoPlayInFlight = false;
  let videoNeedsGesture = false;

  const onSentinelRelease = (): void => {
    nativeSentinel = null;
    if (mode === 'native') {
      mode = 'idle';
    }
  };

  const onVideoPause = (): void => {
    if (disposed || mode !== 'video') {
      return;
    }
    videoNeedsGesture = true;
    mode = 'idle';
  };

  const onVideoPlaying = (): void => {
    if (disposed) {
      return;
    }
    videoNeedsGesture = false;
    mode = 'video';
  };

  const releaseNativeLock = (): void => {
    const sentinel = nativeSentinel;
    nativeSentinel = null;
    if (sentinel) {
      sentinel.removeEventListener?.('release', onSentinelRelease);
      void sentinel.release().catch(() => {});
    }
    if (mode === 'native') {
      mode = 'idle';
    }
  };

  const pauseSilentVideo = (): void => {
    if (video && !video.paused) {
      try {
        video.pause();
      } catch {
        // Ignoré
      }
    }
    videoNeedsGesture = false;
    if (mode === 'video') {
      mode = 'idle';
    }
  };

  const ensureSilentVideo = (): SilentVideoLike => {
    if (!video) {
      video = env.createSilentVideo();
      video.addEventListener('pause', onVideoPause);
      video.addEventListener('playing', onVideoPlaying);
    }
    return video;
  };

  const startSilentVideo = async (): Promise<void> => {
    if (disposed || env.getVisibilityState() !== 'visible' || videoPlayInFlight) {
      return;
    }
    const target = ensureSilentVideo();
    if (!target.paused && !videoNeedsGesture) {
      mode = 'video';
      return;
    }

    videoPlayInFlight = true;
    try {
      await target.play();
      if (disposed) {
        return;
      }
      videoNeedsGesture = false;
      mode = 'video';
    } catch {
      // Autoplay ou reprise bloquée : on réessaiera au prochain geste utilisateur
      if (!disposed) {
        videoNeedsGesture = true;
        if (mode === 'video') {
          mode = 'idle';
        }
      }
    } finally {
      videoPlayInFlight = false;
    }
  };

  const requestNativeLock = async (): Promise<void> => {
    const wakeLock = env.getNativeWakeLock();
    if (
      disposed ||
      !wakeLock ||
      env.getVisibilityState() !== 'visible' ||
      nativeRequestInFlight ||
      (nativeSentinel && !nativeSentinel.released)
    ) {
      return;
    }

    nativeRequestInFlight = true;
    try {
      const sentinel = await wakeLock.request('screen');
      if (disposed) {
        void sentinel.release().catch(() => {});
        return;
      }
      nativeSentinel = sentinel;
      nativeFallbackActive = false;
      mode = 'native';
      sentinel.addEventListener?.('release', onSentinelRelease);
      // Si le verrou natif réussit après un repli vidéo, on stoppe la vidéo inutile
      pauseSilentVideo();
    } catch {
      // Verrou natif refusé ou bloqué (contexte non sécurisé, batterie faible, etc.) :
      // bascule automatiquement sur le repli vidéo silencieuse.
      if (!disposed) {
        nativeFallbackActive = true;
        void startSilentVideo();
      }
    } finally {
      nativeRequestInFlight = false;
    }
  };

  const acquire = (fromUserGesture: boolean): void => {
    if (disposed || !activated || env.getVisibilityState() !== 'visible') {
      return;
    }

    const wakeLock = env.getNativeWakeLock();
    if (wakeLock) {
      if (nativeSentinel && !nativeSentinel.released) {
        return;
      }
      if (!nativeFallbackActive || !fromUserGesture) {
        void requestNativeLock();
        return;
      }
      void startSilentVideo();
      return;
    }

    void startSilentVideo();
  };

  const onUserInteraction = (): void => {
    activated = true;
    acquire(true);
  };

  const onVisibilityChange = (): void => {
    if (disposed || !activated) {
      return;
    }
    if (env.getVisibilityState() === 'visible') {
      // Au retour sur l'onglet, on retente toujours le verrou natif s'il est disponible
      // (sinon on relance la vidéo silencieuse, ou on attend le prochain geste si refusé).
      acquire(false);
    }
  };

  return {
    start: (): void => {
      if (started || disposed) {
        return;
      }
      started = true;
      env.addListener('pointerdown', onUserInteraction, { passive: true });
      env.addListener('click', onUserInteraction, { passive: true });
      env.addListener('visibilitychange', onVisibilityChange);
    },
    dispose: (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      if (started) {
        env.removeListener('pointerdown', onUserInteraction);
        env.removeListener('click', onUserInteraction);
        env.removeListener('visibilitychange', onVisibilityChange);
      }
      releaseNativeLock();
      if (video) {
        video.removeEventListener('pause', onVideoPause);
        video.removeEventListener('playing', onVideoPlaying);
        video.dispose();
        video = null;
      }
      mode = 'idle';
      videoNeedsGesture = false;
    },
    getMode: (): ScreenWakeLockMode => mode,
    isNeedsGesture: (): boolean => videoNeedsGesture,
  };
}

/**
 * Empêche la mise en veille automatique de l'écran sur mobile (`/play`).
 *
 * Stratégie hybride :
 * 1. Utilise `navigator.wakeLock.request('screen')` en contexte sécurisé (HTTPS / localhost).
 * 2. Bascule automatiquement sur une micro-vidéo MP4 silencieuse en boucle si l'API
 *    native est absente (ex. LAN HTTP `http://192.168.x.x`) ou refusée.
 *
 * L'activation attend la première interaction utilisateur (`pointerdown` / `click`) et
 * le verrou est ré-armé automatiquement au retour sur l'onglet (`visibilitychange`).
 */
export function useScreenWakeLock(enabled = true): void {
  useEffect(() => {
    if (
      !enabled ||
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      typeof navigator === 'undefined'
    ) {
      return;
    }

    const controller = createScreenWakeLockController(createBrowserEnvironment(document, navigator));
    controller.start();

    return () => {
      controller.dispose();
    };
  }, [enabled]);
}
