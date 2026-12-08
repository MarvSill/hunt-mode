import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type GameState, type Notification } from './engine';
import { db, errorText } from './supabase';
import { translateServer } from '../i18n/server';
import { isNative } from './native';

// Lädt game_state() und hält ihn aktuell: Realtime auf game_ticks (Änderungszähler),
// dazu ein Client-Tick alle 15 s, falls pg_cron fehlt oder die Verbindung hängt.
// Zuschauer holen den Spielstand alle 2 s (alle anderen alle 5 s), damit sie das Spiel möglichst live sehen.
export function useGameState(gameId: string | undefined, onNew?: (n: Notification[]) => void) {
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const lastNote = useRef<number | null>(null);
  const inflight = useRef(false);
  const again = useRef(false);
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;
  const stateRef = useRef<GameState | null>(null);
  stateRef.current = state;

  const load = useCallback(async () => {
    if (!gameId) return;
    if (inflight.current) {
      again.current = true;
      return;
    }
    inflight.current = true;
    try {
      const t0 = Date.now();
      const s = await api.state(gameId);
      const t1 = Date.now();
      // Meldungen vom Server in der eingestellten Sprache anzeigen.
      s.notifications = s.notifications.map((n) => ({ ...n, title: translateServer(n.title), body: translateServer(n.body) }));
      s.game.pause_reason = translateServer(s.game.pause_reason);
      // Spielzeit (inkl. Probelauf-Vorlauf) relativ zur Gerätezeit.
      setOffsetMs(new Date(s.now).getTime() - (t0 + t1) / 2);
      setState(s);
      setError(null);
      const maxId = s.notifications[0]?.id ?? 0;
      if (lastNote.current !== null && maxId > lastNote.current) {
        const fresh = s.notifications.filter((n) => n.id > (lastNote.current ?? 0)).reverse();
        onNewRef.current?.(fresh);
      }
      lastNote.current = Math.max(lastNote.current ?? 0, maxId);
    } catch (err) {
      setError(errorText(err));
    } finally {
      inflight.current = false;
      if (again.current) {
        again.current = false;
        setTimeout(() => void load(), 300);
      }
    }
  }, [gameId]);

  useEffect(() => {
    if (!gameId) return;
    void load();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const throttled = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, 300);
    };
    const channel = db()
      .channel(`game:${gameId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_ticks', filter: `game_id=eq.${gameId}` }, throttled)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `game_id=eq.${gameId}` }, throttled)
      .subscribe();
    // Handy-App: auch im Hintergrund weiter nachschauen, damit Ping-Alarme ankommen (die Live-Verbindung schläft dort oft ein).
    // Alle 5 s den Spielstand holen (neue Pings kommen so schnell an); den Spieltakt selbst nur jedes dritte Mal anstossen.
    let n = 0;
    let last = 0;
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible' && !isNative) return;
      const every = stateRef.current?.me.role === 'zuschauer' ? 2000 : 5000;
      if (Date.now() - last < every - 200) return;
      last = Date.now();
      n++;
      if (n % 3 === 0) void api.tick(gameId).then(load, () => void load());
      else void load();
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(tick);
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void db().removeChannel(channel);
    };
  }, [gameId, load]);

  return { state, error, reload: load, offsetMs };
}

// Laufende Uhr in Spielzeit.
export function useNow(offsetMs: number, everyMs = 1000) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    setNow(Date.now() + offsetMs);
    const t = setInterval(() => setNow(Date.now() + offsetMs), everyMs);
    return () => clearInterval(t);
  }, [offsetMs, everyMs]);
  return now;
}
