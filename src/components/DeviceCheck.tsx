import { useEffect, useState } from 'react';
import { api } from '../lib/engine';
import { errorText } from '../lib/supabase';
import { t } from '../i18n';
import { ensureNotifyPermission, isNative } from '../lib/native';

interface Result { gps: boolean; accuracy: number | null; battery: number | null; notifications: string; wakeLock: boolean; camera: boolean; clock_ms: number | null }

// Gerätecheck vor dem Start (6.2): GPS-Fix, Akku, Benachrichtigungen, Bildschirm-wach, Kamera.
export default function DeviceCheck({ gameId, minBattery }: { gameId: string; minBattery: number }) {
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Prüft selbst beim Öffnen der Lobby; sichtbar ist der Check nur, wenn etwas nicht stimmt.
  useEffect(() => { void run(); }, [gameId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run() {
    setBusy(true);
    setErr(null);
    const r: Result = { gps: false, accuracy: null, battery: null, notifications: t('nicht unterstützt'), wakeLock: false, camera: false, clock_ms: null };
    try {
      const p = await new Promise<GeolocationPosition>((ok, fail) =>
        navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: true, timeout: 20000 }));
      r.gps = true;
      r.accuracy = Math.round(p.coords.accuracy);
      // Erster Standort gleich an den Server (Lobby-Position)
      await api.report(gameId, [{ lat: p.coords.latitude, lng: p.coords.longitude, acc: r.accuracy, age_s: 0 }]).catch(() => undefined);
    } catch {
      r.gps = false;
    }
    try {
      const b = await (navigator as Navigator & { getBattery?: () => Promise<{ level: number }> }).getBattery?.();
      if (b) r.battery = Math.round(b.level * 100);
    } catch {
      // kein Akku-Wert
    }
    // Handy-App: die Erlaubnis des Handys zählt (iPhone und Android), nicht die des Browsers.
    if (isNative) {
      r.notifications = (await ensureNotifyPermission()) ? 'granted' : 'denied';
    } else if (typeof Notification !== 'undefined') {
      r.notifications = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    }
    // In der Handy-App läuft alles auch bei gesperrtem Bildschirm weiter.
    r.wakeLock = isNative || 'wakeLock' in navigator;
    r.camera = !!navigator.mediaDevices?.getUserMedia;
    try {
      const t0 = Date.now();
      const s = await api.state(gameId);
      r.clock_ms = Math.round(new Date(s.server_now).getTime() - (t0 + Date.now()) / 2);
    } catch {
      // ohne Uhrvergleich
    }
    setRes(r);
    try {
      await api.deviceCheck(gameId, { ...r, ok: r.gps && (r.battery == null || r.battery >= minBattery) });
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(false);
  }

  const allOk = !!res && res.gps && (res.battery == null || res.battery >= minBattery) && res.notifications === 'granted'
    && (res.clock_ms == null || Math.abs(res.clock_ms) < 30000);
  if (!res || (allOk && !err)) return null;
  const items = [
    !res.gps && <li key="g">✗ {t('Standort')} {isNative ? t('nicht erlaubt: bitte in den Einstellungen des Handys freigeben') : t('nicht erlaubt: bitte im Browser freigeben')}</li>,
    res.battery != null && res.battery < minBattery && <li key="b">✗ {t('Akku')} {res.battery} %{t(' (mind. {0} % nötig)', { 0: minBattery })}</li>,
    res.notifications !== 'granted' && <li key="n">✗ {t('Benachrichtigungen:')} {res.notifications === 'denied' ? (isNative ? t('blockiert: bitte in den Einstellungen des Handys für Hunt Mode erlauben') : t('blockiert')) : res.notifications}</li>,
    res.clock_ms != null && Math.abs(res.clock_ms) >= 30000 && <li key="c">✗ {t('Uhr')} {t('weicht {0} s ab', { 0: Math.round(res.clock_ms / 1000) })}</li>,
  ].filter(Boolean);
  return (
    <div className="notice error stack" style={{ marginTop: 8 }}>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <strong className="spacer">📱 {t('Handy-Check')}</strong>
        <button className="small" onClick={run} disabled={busy}>{busy ? t('Prüfe …') : t('Nochmals prüfen')}</button>
      </div>
      {items.length > 0 && <ul className="list small">{items}</ul>}
      {err && <div>{err}</div>}
    </div>
  );
}
