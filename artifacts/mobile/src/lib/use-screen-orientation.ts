import * as ScreenOrientation from 'expo-screen-orientation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { ScreenMode } from './orientation-policy';

export type ScreenOrientationControl = Readonly<{
  screenMode: ScreenMode;
  supportsPortraitDown: boolean;
  enterPortraitDown: () => Promise<boolean>;
  restorePortraitUp: () => Promise<void>;
}>;

const ORIENTATION_WAIT_MS = 500;

function waitForPortraitDown(isStillValid: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let subscription: ScreenOrientation.Subscription | null = null;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      subscription?.remove();
      resolve(ok);
    };

    const timer = setTimeout(() => {
      if (!isStillValid()) {
        finish(false);
        return;
      }
      void ScreenOrientation.getOrientationAsync()
        .then((current) =>
          finish(
            isStillValid() &&
              current === ScreenOrientation.Orientation.PORTRAIT_DOWN,
          ),
        )
        .catch(() => finish(false));
    }, ORIENTATION_WAIT_MS);

    subscription = ScreenOrientation.addOrientationChangeListener((event) => {
      if (!isStillValid()) {
        finish(false);
        return;
      }
      if (
        event.orientationInfo.orientation ===
        ScreenOrientation.Orientation.PORTRAIT_DOWN
      ) {
        finish(true);
      }
    });

    void ScreenOrientation.getOrientationAsync()
      .then((current) => {
        if (!isStillValid()) {
          finish(false);
          return;
        }
        if (current === ScreenOrientation.Orientation.PORTRAIT_DOWN) {
          finish(true);
        }
      })
      .catch(() => {
        // Wait for listener or timeout.
      });
  });
}

/**
 * Controls runtime PORTRAIT_UP / PORTRAIT_DOWN locking for top-half keyboard
 * editing. Always invalidates in-flight inversions and restores PORTRAIT_UP
 * when the app backgrounds or unmounts so the user is never stuck upside down.
 */
export function useScreenOrientationControl(): ScreenOrientationControl {
  const [screenMode, setScreenMode] = useState<ScreenMode>('portrait_up');
  const [supportsPortraitDown, setSupportsPortraitDown] = useState(false);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  const restorePortraitUp = useCallback(async () => {
    requestIdRef.current++;
    if (mountedRef.current) setScreenMode('portrait_up');
    try {
      await ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP,
      );
    } catch {
      // Orientation locking may be unavailable on web or restricted hosts.
    }
  }, []);

  const enterPortraitDown = useCallback(async (): Promise<boolean> => {
    if (!supportsPortraitDown || AppState.currentState !== 'active') {
      return false;
    }
    const reqId = ++requestIdRef.current;
    const isStillValid = () =>
      mountedRef.current &&
      requestIdRef.current === reqId &&
      AppState.currentState === 'active';

    try {
      await ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_DOWN,
      );
      if (!isStillValid()) {
        await restorePortraitUp();
        return false;
      }
      const inverted = await waitForPortraitDown(isStillValid);
      if (!inverted || !isStillValid()) {
        await restorePortraitUp();
        return false;
      }
      setScreenMode('portrait_down');
      return true;
    } catch {
      await restorePortraitUp();
      return false;
    }
  }, [restorePortraitUp, supportsPortraitDown]);

  useEffect(() => {
    mountedRef.current = true;
    const init = async () => {
      try {
        await ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_UP,
        );
      } catch {
        // Ignore on platforms where locking is a no-op.
      }

      // iPhones without a Home button reject PORTRAIT_DOWN at the OS level;
      // only check runtime capability on Android and iPad.
      const isIphone = Platform.OS === 'ios' && !Platform.isPad;
      if (isIphone) {
        if (mountedRef.current) setSupportsPortraitDown(false);
        return;
      }

      try {
        const supported = await ScreenOrientation.supportsOrientationLockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_DOWN,
        );
        if (mountedRef.current) setSupportsPortraitDown(supported);
      } catch {
        if (mountedRef.current) setSupportsPortraitDown(false);
      }
    };
    void init();

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        void restorePortraitUp();
      }
    });

    return () => {
      mountedRef.current = false;
      sub.remove();
      void restorePortraitUp();
    };
  }, [restorePortraitUp]);

  return {
    screenMode,
    supportsPortraitDown,
    enterPortraitDown,
    restorePortraitUp,
  };
}
