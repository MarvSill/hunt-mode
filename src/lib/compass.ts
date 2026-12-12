import { useEffect, useState } from 'react';

// Blickrichtung des Handys in Grad ab Norden. Die Karte hört direkt zu (onCompass) und dreht nur den Lichtkegel;
// so muss nicht bei jeder Drehung die ganze Spielansicht neu gezeichnet werden.

const listeners = new Set<(deg: number) => void>();
let current: number | null = null;

export const getCompass = () => current;
export function onCompass(fn: (deg: number) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

const RAD = Math.PI / 180;
const norm = (d: number) => ((d % 360) + 360) % 360;

/**
 * Richtung aus den Drehwinkeln (alpha, beta, gamma). Nimmt die Summe aus Oberkante und Rückseite des Handys:
 * stimmt flach in der Hand genauso wie aufrecht gehalten (alpha allein kippt beim Aufrichten weg).
 */
export function headingFromAngles(alpha: number, beta: number, gamma: number, screenAngle = 0): number | null {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD, s = screenAngle * RAD;
  const right = [Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g), Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g)];
  const top = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)];
  const back = [-(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g)), -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g))];
  // Quer gehaltenes Handy: "oben" ist dann eine Seitenkante.
  const e = top[0] * Math.cos(s) + right[0] * Math.sin(s) + back[0];
  const n = top[1] * Math.cos(s) + right[1] * Math.sin(s) + back[1];
  if (Math.hypot(e, n) < 0.05) return null;
  return norm(Math.atan2(e, n) / RAD);
}

// Android ohne Magnetsensor: es gibt nur Drehungen ohne Nord-Bezug. Beim Gehen gleicht die GPS-Laufrichtung das aus.
let relative: number | null = null;
let offset: number | null = null;
export function calibrateCompass(gpsHeading: number) {
  if (relative !== null) offset = norm(gpsHeading - relative);
}

/** Startet den Kompass, solange `on` gilt. Gibt zurück, ob schon eine Richtung da ist. */
export function useCompass(on: boolean): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!on) return;
    let lastAt = 0;
    let absolute = false;
    const emit = (v: number) => {
      const now = Date.now();
      const diff = current === null ? 360 : Math.abs(((v - current + 540) % 360) - 180);
      if (now - lastAt < 100 || diff < 3) return;
      lastAt = now;
      current = v;
      setHas(true);
      for (const fn of listeners) fn(v);
    };
    const handle = (ev: Event) => {
      const e = ev as DeviceOrientationEvent & { webkitCompassHeading?: number };
      if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
        absolute = true;
        emit(norm(e.webkitCompassHeading + (screen.orientation?.angle ?? 0)));
        return;
      }
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      const v = headingFromAngles(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? 0);
      if (v == null) return;
      if (e.absolute || ev.type === 'deviceorientationabsolute') {
        absolute = true;
        relative = null;
        emit(v);
      } else if (!absolute) {
        relative = v;
        if (offset !== null) emit(norm(v + offset));
      }
    };
    // Beide Ereignisse: je nach Android-Handy und Browser kommt nur eines davon.
    window.addEventListener('deviceorientationabsolute', handle);
    window.addEventListener('deviceorientation', handle);
    // iPhone: der Kompass braucht einmal eine Erlaubnis, die nur nach einem echten Antippen gefragt werden darf.
    // iOS zählt dafür erst das Loslassen (touchend/click), nicht das Berühren. Bis es klappt, bei jedem Antippen erneut.
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    const ask = () => {
      void D!.requestPermission!().then((r) => { if (r === 'granted' || r === 'denied') stopAsking(); }, () => undefined);
    };
    const stopAsking = () => {
      document.removeEventListener('touchend', ask);
      document.removeEventListener('click', ask);
    };
    if (typeof D?.requestPermission === 'function') {
      document.addEventListener('touchend', ask);
      document.addEventListener('click', ask);
    }
    return () => {
      window.removeEventListener('deviceorientationabsolute', handle);
      window.removeEventListener('deviceorientation', handle);
      stopAsking();
      current = null;
      relative = null;
      offset = null;
      setHas(false);
    };
  }, [on]);
  return has;
}
