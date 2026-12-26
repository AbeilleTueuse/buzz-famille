import { describe, expect, it, vi } from 'vitest';
import {
  createScreenWakeLockController,
  type NavigatorWakeLockLike,
  type SilentVideoLike,
  type WakeLockEnvironment,
  type WakeLockSentinelLike,
} from '../hooks/useScreenWakeLock';

interface MockEnvHandle {
  env: WakeLockEnvironment;
  trigger: (type: 'pointerdown' | 'click' | 'visibilitychange') => void;
  setVisibility: (state: DocumentVisibilityState) => void;
  listenerCount: (type: 'pointerdown' | 'click' | 'visibilitychange') => number;
  video: {
    created: () => number;
    playCalls: () => number;
    pauseCalls: () => number;
    disposeCalls: () => number;
    setPaused: (paused: boolean) => void;
    setPlayBehavior: (fn: () => Promise<void>) => void;
    emit: (type: 'pause' | 'playing') => void;
  };
  native: {
    requestCalls: () => number;
    releaseCalls: () => number;
    emitRelease: () => void;
    setRequestBehavior: (fn: (type: 'screen') => Promise<WakeLockSentinelLike>) => void;
  };
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function createMockEnv(options: { hasNativeWakeLock: boolean }): MockEnvHandle {
  let visibility: DocumentVisibilityState = 'visible';
  const listeners = new Map<'pointerdown' | 'click' | 'visibilitychange', Set<() => void>>();

  let videoCreated = 0;
  let videoPlayCalls = 0;
  let videoPauseCalls = 0;
  let videoDisposeCalls = 0;
  let videoPaused = true;
  const videoListeners = new Map<'pause' | 'playing', Set<() => void>>();
  let videoPlayBehavior: () => Promise<void> = async () => {
    videoPaused = false;
  };

  let nativeRequestCalls = 0;
  let nativeReleaseCalls = 0;
  const sentinelReleaseListeners = new Set<() => void>();
  let sentinelReleased = false;

  const createSentinel = (): WakeLockSentinelLike => {
    sentinelReleased = false;
    return {
      get released() {
        return sentinelReleased;
      },
      release: async () => {
        nativeReleaseCalls += 1;
        sentinelReleased = true;
      },
      addEventListener: (_type, listener) => {
        sentinelReleaseListeners.add(listener);
      },
      removeEventListener: (_type, listener) => {
        sentinelReleaseListeners.delete(listener);
      },
    };
  };

  let nativeRequestBehavior: (type: 'screen') => Promise<WakeLockSentinelLike> = async () =>
    createSentinel();

  const nativeWakeLock: NavigatorWakeLockLike = {
    request: (type) => {
      nativeRequestCalls += 1;
      return nativeRequestBehavior(type);
    },
  };

  const createSilentVideo = (): SilentVideoLike => {
    videoCreated += 1;
    return {
      get paused() {
        return videoPaused;
      },
      play: async () => {
        videoPlayCalls += 1;
        await videoPlayBehavior();
      },
      pause: () => {
        videoPauseCalls += 1;
        videoPaused = true;
      },
      addEventListener: (type, listener) => {
        let set = videoListeners.get(type);
        if (!set) {
          set = new Set();
          videoListeners.set(type, set);
        }
        set.add(listener);
      },
      removeEventListener: (type, listener) => {
        videoListeners.get(type)?.delete(listener);
      },
      dispose: () => {
        videoDisposeCalls += 1;
        videoPaused = true;
        videoListeners.clear();
      },
    };
  };

  const env: WakeLockEnvironment = {
    getVisibilityState: () => visibility,
    getNativeWakeLock: () => (options.hasNativeWakeLock ? nativeWakeLock : undefined),
    createSilentVideo,
    addListener: (type, listener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
  };

  return {
    env,
    trigger: (type) => {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener();
      }
    },
    setVisibility: (state) => {
      visibility = state;
    },
    listenerCount: (type) => listeners.get(type)?.size ?? 0,
    video: {
      created: () => videoCreated,
      playCalls: () => videoPlayCalls,
      pauseCalls: () => videoPauseCalls,
      disposeCalls: () => videoDisposeCalls,
      setPaused: (paused) => {
        videoPaused = paused;
      },
      setPlayBehavior: (fn) => {
        videoPlayBehavior = fn;
      },
      emit: (type) => {
        for (const listener of [...(videoListeners.get(type) ?? [])]) {
          listener();
        }
      },
    },
    native: {
      requestCalls: () => nativeRequestCalls,
      releaseCalls: () => nativeReleaseCalls,
      emitRelease: () => {
        sentinelReleased = true;
        for (const listener of [...sentinelReleaseListeners]) {
          listener();
        }
      },
      setRequestBehavior: (fn) => {
        nativeRequestBehavior = fn;
      },
    },
  };
}

describe('createScreenWakeLockController', () => {
  it('waits for first user interaction before requesting native wake lock', async () => {
    const mock = createMockEnv({ hasNativeWakeLock: true });
    const controller = createScreenWakeLockController(mock.env);

    controller.start();
    expect(mock.native.requestCalls()).toBe(0);
    expect(mock.video.created()).toBe(0);
    expect(controller.getMode()).toBe('idle');

    // visibilitychange before any interaction must not trigger acquisition
    mock.trigger('visibilitychange');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(0);

    // First gesture activates native wake lock
    mock.trigger('pointerdown');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(1);
    expect(mock.video.created()).toBe(0);
    expect(controller.getMode()).toBe('native');

    // Rapid follow-up click must not duplicate request
    mock.trigger('click');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(1);

    controller.dispose();
  });

  it('re-arms native wake lock on visibilitychange after release and releases on dispose', async () => {
    const mock = createMockEnv({ hasNativeWakeLock: true });
    const controller = createScreenWakeLockController(mock.env);

    controller.start();
    mock.trigger('click');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(1);
    expect(controller.getMode()).toBe('native');

    // Browser releases wake lock when tab goes to background
    mock.setVisibility('hidden');
    mock.native.emitRelease();
    expect(controller.getMode()).toBe('idle');

    // Returning to foreground re-arms native wake lock
    mock.setVisibility('visible');
    mock.trigger('visibilitychange');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(2);
    expect(controller.getMode()).toBe('native');

    controller.dispose();
    await flushAsync();
    expect(mock.native.releaseCalls()).toBe(1);
    expect(mock.listenerCount('pointerdown')).toBe(0);
    expect(mock.listenerCount('click')).toBe(0);
    expect(mock.listenerCount('visibilitychange')).toBe(0);
    expect(controller.getMode()).toBe('idle');
  });

  it('falls back to silent looping video when navigator.wakeLock is unavailable', async () => {
    const mock = createMockEnv({ hasNativeWakeLock: false });
    const controller = createScreenWakeLockController(mock.env);

    controller.start();
    mock.trigger('pointerdown');
    await flushAsync();
    expect(mock.video.created()).toBe(1);
    expect(mock.video.playCalls()).toBe(1);
    expect(controller.getMode()).toBe('video');
    expect(controller.isNeedsGesture()).toBe(false);

    // Follow-up click while playing must not call play() twice
    mock.trigger('click');
    await flushAsync();
    expect(mock.video.playCalls()).toBe(1);

    // Simulate OS pausing video on background, then rejecting resume without gesture
    mock.video.setPaused(true);
    mock.video.emit('pause');
    expect(controller.isNeedsGesture()).toBe(true);
    expect(controller.getMode()).toBe('idle');

    mock.video.setPlayBehavior(async () => {
      throw new Error('NotAllowedError');
    });
    mock.setVisibility('visible');
    mock.trigger('visibilitychange');
    await flushAsync();
    expect(mock.video.playCalls()).toBe(2);
    expect(controller.isNeedsGesture()).toBe(true);

    // Next user gesture resumes playback cleanly
    mock.video.setPlayBehavior(async () => {
      mock.video.setPaused(false);
    });
    mock.trigger('pointerdown');
    await flushAsync();
    expect(mock.video.playCalls()).toBe(3);
    expect(controller.isNeedsGesture()).toBe(false);
    expect(controller.getMode()).toBe('video');

    controller.dispose();
    expect(mock.video.disposeCalls()).toBe(1);
    expect(mock.listenerCount('pointerdown')).toBe(0);
    expect(mock.listenerCount('click')).toBe(0);
    expect(mock.listenerCount('visibilitychange')).toBe(0);
  });

  it('falls back to silent video when native wakeLock.request rejects, then switches back if native succeeds later', async () => {
    const mock = createMockEnv({ hasNativeWakeLock: true });
    const sentinel = {
      released: false,
      release: vi.fn(async () => {}),
    };
    mock.native.setRequestBehavior(async () => {
      throw new Error('NotAllowedError');
    });

    const controller = createScreenWakeLockController(mock.env);
    controller.start();

    mock.trigger('pointerdown');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(1);
    expect(mock.video.created()).toBe(1);
    expect(mock.video.playCalls()).toBe(1);
    expect(controller.getMode()).toBe('video');

    // On visibility return, native wake lock succeeds -> silent video is paused
    mock.native.setRequestBehavior(async () => sentinel);
    mock.trigger('visibilitychange');
    await flushAsync();
    expect(mock.native.requestCalls()).toBe(2);
    expect(mock.video.pauseCalls()).toBe(1);
    expect(controller.getMode()).toBe('native');

    controller.dispose();
    await flushAsync();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(mock.video.disposeCalls()).toBe(1);
  });

  it('swallows errors cleanly when both native wake lock and video fallback fail', async () => {
    const mock = createMockEnv({ hasNativeWakeLock: true });
    mock.native.setRequestBehavior(async () => {
      throw new Error('SecurityError');
    });
    mock.video.setPlayBehavior(async () => {
      throw new Error('NotAllowedError');
    });

    const controller = createScreenWakeLockController(mock.env);
    controller.start();

    mock.trigger('click');
    await flushAsync();
    expect(controller.getMode()).toBe('idle');
    expect(controller.isNeedsGesture()).toBe(true);

    controller.dispose();
  });
});
