import { useEffect, useState } from 'react';
import { platform } from './native';

/** Immer die neuste Android-App (die GitHub Action ersetzt die Datei bei jeder Veröffentlichung). */
export const APK_URL = 'https://github.com/MarvSill/hunt-mode/releases/download/android-app/hunt-mode.apk';
const RELEASE_API = 'https://api.github.com/repos/MarvSill/hunt-mode/releases/tags/android-app';
const RECHECK_MS = 30 * 60_000;

/** Nummer der bereitgestellten Version aus dem Beschrieb, z. B. „Version 1.148 (2026-12-29)“ → 148 (früher „1.0.78“ → 78). */
export function latestBuild(body: unknown): number | null {
  const m = typeof body === 'string' ? /Version 1\.(?:0\.)?(\d+)/.exec(body) : null;
  return m ? Number(m[1]) : null;
}

let lastCheck = 0;
let lastResult = false;

async function updateAvailable(): Promise<boolean> {
  if (platform !== 'android') return false;
  if (lastCheck && Date.now() - lastCheck < RECHECK_MS) return lastResult;
  const { App } = await import('@capacitor/app');
  const [info, res] = await Promise.all([App.getInfo(), fetch(RELEASE_API)]);
  if (!res.ok) return lastResult;
  const latest = latestBuild(((await res.json()) as { body?: unknown }).body);
  lastCheck = Date.now();
  lastResult = latest !== null && Number(info.build) < latest;
  return lastResult;
}

/** Android-App: gibt es eine neuere Version? In der Web-App und auf dem iPhone immer false. */
export function useAndroidUpdate(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => void updateAvailable().then((v) => { if (alive) setAvailable(v); }, () => undefined); // ohne Netz: später wieder
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    check();
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return available;
}
