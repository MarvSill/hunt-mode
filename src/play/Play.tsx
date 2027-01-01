import { Grip } from '../components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import Icon, { type IconName } from '../components/Icon';
import MapView, { type Marker } from '../components/MapView';
import RulesSummary from '../components/RulesSummary';
import { api, clock, countdown, ITEM_LABELS, SOURCE_LABELS, STATE_LABELS, type GameState, type MapFeature, type Notification } from '../lib/engine';
import { errorText } from '../lib/supabase';
import { useTracker } from '../lib/tracker';
import { useGameState, useNow } from '../lib/useGame';
import { calibrateCompass, getCompass, useCompass } from '../lib/compass';
import { alarmKindOf, ring, unlockAudio, vibrate, VIBRATION } from '../lib/alarm';
import AlarmSettingsBox from './AlarmSettings';
import Chat from './Chat';
import EmergencyBox from './EmergencyBox';
import { colorFor, Confirm, nameOf, tagOf } from './common';
import { CallButtons } from './EmergencyBox';
import { ClaimSheet } from './HunterPanel';
import { activeJokers, CatchAsk, JokerBox, jokerIcon, PlayerAlerts, PlayerMore } from './PlayerPanel';
import Result from './Result';
import { t, lazy } from '../i18n';
import { isNative, nativeNotify, openAppSettings } from '../lib/native';
import NumberField from '../components/NumberField';
import MapStylePicker from '../components/MapStylePicker';
import { SpeedhuntButtons, SpeedhuntDialog } from './SpeedhuntMap';
import Loader from '../components/Loader';
import Swipe from '../components/Swipe';
import SafetyNotice, { needsSafety } from './SafetyNotice';
import SpectatorPanel, { speedText } from './SpectatorPanel';
import HunterDraw from './HunterDraw';
import { setMapSettings, useMapSettings } from '../lib/mapStyle';
import { DeviceAlert, useOutsideVibration, useRadarAlarm } from './Alerts';
import { emergencyText } from '../lib/emergency';

/** Wie viele Pings je Spieler auf der Karte: 1 = nur der letzte, 0 = alle. Jeder wählt selbst (nur auf diesem Gerät). */
function loadPingCount(): number {
  try {
    const v = localStorage.getItem('hm-pings');
    if (v === 'last') return 1;
    if (v === 'all' || v === null) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

const RING_LAST = '#ffd60a';
const RING_BLITZ = '#ff3b30';

// Leiste unten: Karte · Chat · Einstellungen (Spiel steuern, Status, Meldungen, Ton, Regeln). Zuschauer zusätzlich: Übersicht.
type Tab = 'karte' | 'aktionen' | 'chat' | 'mehr';
const TABS: [Tab, string, IconName][] = lazy([['karte', 'Karte', 'map'], ['aktionen', 'Aktionen', 'bolt'], ['chat', 'Chat', 'chat'], ['mehr', 'Einstellungen', 'gear']]);

function beep(critical: boolean) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = critical ? 880 : 660;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (critical ? 0.6 : 0.2));
  } catch {
    // ohne Ton
  }
}

/** Eigener Standort: immer rot, für alle (Spieler und Hunter). */
/** Eigener Punkt: in der eigenen Farbe (Spieler wie die eigenen Pings, Hunter rot), nie im Hunter-Rot für Spieler. */
const ownColor = (s: GameState) => colorFor(s, s.me.id);

/**
 * Spieler sehen diese Meldungen nicht (das Handy klingelt trotzdem): beim Ping und bei der Blitzjagd wissen sie es ohnehin,
 * zwei Meldungen auf einmal wären unnötig.
 */
const SILENT_FOR_PLAYERS = ['ping', 'speedhunt_start', 'speedhunt_query'];
function silentFor(role: string | undefined, kind: string) {
  return role === 'spieler' && SILENT_FOR_PLAYERS.includes(kind);
}

/**
 * Alle Meldungen stehen im Verlauf (Einstellungen → Meldungen). Ist die App offen, erscheinen sie als Hinweis oben in der App
 * (ausser was man auf der Karte ohnehin sieht, siehe NOT_AS_TOAST). Ist die App im Hintergrund, kommen sie als Benachrichtigung
 * des Handys (PUSH_KINDS je Rolle). Gleichzeitige Meldungen werden zu einer zusammengefasst.
 */
/**
 * In der App (als Hinweis oben): alle Meldungen ausser dem, was man direkt auf der Karte oder am Bildschirm sieht
 * (Zone wird kleiner, Pause/Weiter, Warten auf den Sicherheitshinweis, Fang-Frage und Spielende haben eigene Fenster).
 */
const NOT_AS_TOAST = new Set(['zone_active', 'zone_announce', 'zone_added', 'day_reset', 'safety_wait', 'catch_decide', 'catch_confirm', 'game_end', 'pause', 'resume', 'ping']);
const toastFor = (kind: string) => !NOT_AS_TOAST.has(kind);
const PUSH_KINDS: Record<string, Set<string>> = {
  // Spieler: bei jedem Ping und jeder Blitzjagd klingelt das Handy (Regel), dazu Fang bestätigen, Spielfeld verlassen, Fluchtpunkt.
  spieler: new Set(['emergency', 'emergency_end', 'chat', 'catch_decide', 'ping', 'ping_self', 'speedhunt_start', 'speedhunt_query', 'speedhunt_self',
    'speedhunt_target', 'outside', 'outside_warning', 'danger_warning', 'danger_live', 'exit_reveal', 'exit_open', 'hunt_begin', 'pause', 'resume', 'catch_gps', 'catch_confirm']),
  hunter: new Set(['emergency', 'emergency_end', 'chat', 'ping', 'hunt_begin', 'catch_rejected', 'catch_gps', 'pause', 'resume', 'ping_regeneration', 'ping_missing',
    'catch', 'give_up', 'exit_reached', 'exit_reveal', 'outside', 'danger_live', 'joker', 'time_up']),
  zuschauer: new Set(['emergency', 'emergency_end']),
};
const pushFor = (role: string | undefined, kind: string) => !!PUSH_KINDS[role ?? 'zuschauer']?.has(kind);
const RANK: Record<string, number> = { kritisch: 0, hoch: 1, normal: 2 };
/** Wie lange ein Hinweis sichtbar bleibt: je nach Länge 3–8 s (Notfall länger), dann verschwindet er von selbst. */
const readMs = (text: string, critical = false) => Math.min(critical ? 12000 : 8000, 3000 + text.length * 50) + (critical ? 3000 : 0);
/** Chat-Meldungen an mich (ohne meine eigenen Nachrichten): für den Punkt am Chat-Reiter. */
const chatNotes = (s: GameState) => s.notifications.filter((n) => n.kind === 'chat' && n.payload?.from !== s.me.id);
/**
 * Kommen mehrere Meldungen gleichzeitig (z. B. Blitzjagd + Abfrage + "dein Standort wurde geteilt"),
 * gibt es nur eine Benachrichtigung: die wichtigste, die anderen Titel stehen im Text.
 */
function onePush(list: Notification[]): Notification[] {
  if (list.length <= 1) return list;
  const sorted = [...list].sort((a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2));
  const top = sorted[0];
  const rest = sorted.slice(1).map((n) => n.title).filter((x, i, a) => x !== top.title && a.indexOf(x) === i);
  return [{ ...top, body: [top.body, ...rest].filter(Boolean).join(' · ') }];
}

/** Farbe des Punkts im Meldungs-Verlauf, je nach Art. */
function noteColor(n: Notification): string {
  const k = n.kind;
  if (n.priority === 'kritisch' || /emergency|danger|out|sos/.test(k)) return '#ff4d57';
  if (/speedhunt/.test(k)) return '#c084fc';
  if (/ping/.test(k)) return '#ff7a45';
  if (/chat/.test(k)) return '#60a5fa';
  if (/item|joker/.test(k)) return '#34d399';
  if (/phase|zone|exit/.test(k) || n.priority === 'hoch') return '#f5b83d';
  return '#5b6677';
}

export default function PlayPage() {
  const { id } = useParams<{ id: string }>();
  const [toasts, setToasts] = useState<Notification[]>([]);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get('tab') === 'chat' ? 'chat' : 'karte'));
  const idRef = useRef(id);
  idRef.current = id;
  // Tipp auf eine Benachrichtigung (?tab=chat): den Reiter öffnen.
  useEffect(() => {
    if (params.get('tab') === 'chat') { setTab('chat'); setParams({}, { replace: true }); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const [chatOpen, setChatOpen] = useState<string | null>(null);
  const goBackRef = useRef<() => void>(() => undefined);
  // Android: Zurück-Taste des Handys wie der Pfeil oben (sonst verlässt man das Spiel aus Versehen).
  useEffect(() => {
    if (!isNative) return;
    const h = CapApp.addListener('backButton', () => goBackRef.current());
    return () => { void h.then((x) => x.remove()); };
  }, []);
  const navigate = useNavigate();
  const [zones, setZones] = useState<MapFeature[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [notifPerm, setNotifPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  const mapVersion = useRef<number | null>(null);
  const [sosAsk, setSosAsk] = useState(false);
  // Weggewischte Meldungen (nur auf diesem Gerät, je Spiel).
  const [hiddenNotes, setHiddenNotesState] = useState<Set<number>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(`hm-notes-hidden-${id}`) ?? '[]') as number[]); } catch { return new Set(); }
  });
  const setHiddenNotes = (v: Set<number>) => {
    setHiddenNotesState(v);
    try { localStorage.setItem(`hm-notes-hidden-${id}`, JSON.stringify([...v].slice(-500))); } catch { /* nur für diese Sitzung */ }
  };
  const hideNote = (n: number) => setHiddenNotes(new Set([...hiddenNotes, n]));
  const [seenChats, setSeenChats] = useState<number | null>(null);

  const roleRef = useRef<string | undefined>(undefined);

  const meRef = useRef<string | undefined>(undefined);
  const tabRef = useRef<string>(tab);
  tabRef.current = tab;
  const lastAlarm = useRef(0);
  useEffect(() => {
    // Browser spielen Töne erst nach einer Berührung der Seite ab. Bei jeder Berührung und beim Zurückkommen in die
    // App wieder einschalten (iOS stellt den Ton nach dem Hintergrund oft stumm).
    const onVisible = () => { if (document.visibilityState === 'visible') unlockAudio(); };
    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const onNew = useCallback((incoming: Notification[]) => {
    // Eigene Chat-Nachricht ist keine Meldung.
    const list = incoming.filter((n) => !(n.kind === 'chat' && n.payload?.from && n.payload.from === meRef.current));
    // Mehrere gleichzeitig (z. B. Blitzjagd + Abfrage): ein Hinweis mit allen Titeln.
    const shown = onePush(list.filter((n) => toastFor(n.kind) && !(n.kind === 'chat' && tabRef.current === 'chat')));
    if (shown.length) setToasts((t) => [...[...shown].reverse(), ...t].slice(0, 4));
    const crit = shown.some((n) => n.priority === 'kritisch');
    const high = shown.some((n) => n.priority !== 'normal');
    // Spieler: bei jedem Ping und jeder Blitzjagd klingeln (höchstens alle 3 s, falls mehrere gleichzeitig kommen).
    // Notfall: bei allen klingeln, egal welche Rolle.
    const sos = list.some((n) => n.kind === 'emergency');
    const player = roleRef.current === 'spieler';
    const alarm = sos ? 'blitzjagd' : player ? alarmKindOf(list.map((n) => n.kind)) : null;
    if (alarm) {
      if (Date.now() - lastAlarm.current > 3000) {
        lastAlarm.current = Date.now();
        ring(alarm);
      }
    } else if (high) {
      vibrate(crit ? [300, 100, 300, 100, 300] : [200]);
      beep(crit);
    }
    // Echte App: Benachrichtigung des Handys nur, wenn die App nicht offen ist (sonst kommt die Meldung nur in der App,
    // nicht doppelt). Ein Tipp darauf öffnet das Spiel, bei Nachrichten direkt den Chat.
    if (isNative) {
      const hidden = document.visibilityState !== 'visible';
      // Stille Meldungen nur, wenn sonst nichts klingelt (damit das Handy im Hintergrund trotzdem alarmiert).
      const send = onePush(list.filter((n) => pushFor(roleRef.current, n.kind)));
      if (hidden) for (const n of send) void nativeNotify(n.id, n.title, n.body, `/spiel/${idRef.current}/live${n.kind === 'chat' ? '?tab=chat' : ''}`);
    }
    // Web-App im Hintergrund: Systembenachrichtigung über den Service Worker (solange die App offen ist).
    else if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void navigator.serviceWorker?.getRegistration().then((reg) => {
        for (const n of onePush(list.filter((x) => pushFor(roleRef.current, x.kind)))) {
          const kind = alarmKindOf([n.kind]);
          const opts = { body: n.body, tag: `hm-${n.id}`, icon: `${import.meta.env.BASE_URL}icon.svg`, requireInteraction: n.priority === 'kritisch' || !!kind, vibrate: kind ? VIBRATION[kind] : undefined };
          if (reg) void reg.showNotification(n.title, opts);
          else new Notification(n.title, opts);
        }
      });
    }
    for (const n of shown) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), readMs(n.title + ' ' + (n.body ?? ''), n.priority === 'kritisch'));
  }, []);

  const { state: s, error, reload, offsetMs } = useGameState(id, onNew);
  const now = useNow(offsetMs);
  // Gefangene (und wer aufgegeben hat) schauen bis zum Spielende wie Zuschauer zu (der Server schickt ihnen die Zuschauer-Ansicht).
  const watching = !!s && s.me.role === 'spieler' && ['gefangen', 'aufgegeben', 'disqualifiziert'].includes(s.me.state)
    && !['beendet', 'archiviert'].includes(s.game.status);
  const role = watching ? 'zuschauer' : s?.me.role;
  roleRef.current = role;
  meRef.current = s?.me.id;
  // Handy-App: vor der ersten Standort-Abfrage ein deutlicher Hinweis, wofür der Standort (auch im Hintergrund) gebraucht wird (Pflicht bei Google Play).
  const [bgOk, setBgOk] = useState(() => !isNative || (() => { try { return localStorage.getItem('hm-bg-consent') === '1'; } catch { return true; } })());
  const wantsTracking = !!s && role !== 'zuschauer' && !['beendet', 'archiviert'].includes(s.game.status)
    && !(role === 'spieler' && ['gefangen', 'disqualifiziert', 'aufgegeben', 'verloren'].includes(s.me.state) && !s.game.config.catch.track_after_catch);
  const tracking = wantsTracking && bgOk;
  const [kick, setKick] = useState(0);
  const [pingCount, setPingCountState] = useState(loadPingCount);
  const [pingCustom, setPingCustom] = useState(() => ![0, 1, 3].includes(loadPingCount()));
  const setPingCount = (v: number) => {
    setPingCountState(v);
    try { localStorage.setItem('hm-pings', String(v)); } catch { /* nur für diese Sitzung */ }
  };
  // Spieler: Pings der anderen Spieler zeigen oder ausblenden (nur auf diesem Gerät).
  const [othersHidden, setOthersHiddenState] = useState(() => { try { return localStorage.getItem('hm-pings-andere') === 'aus'; } catch { return false; } });
  const setOthersHidden = (v: boolean) => {
    setOthersHiddenState(v);
    try { localStorage.setItem('hm-pings-andere', v ? 'aus' : 'an'); } catch { /* nur für diese Sitzung */ }
  };
  // Hunter und Zuschauer: einzelne Spieler auf der Karte aus- und einblenden (z. B. Gefangene oder nur einen Spieler zeigen; nur auf diesem Gerät).
  const [hiddenPlayers, setHiddenPlayersState] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(`hm-spieler-aus-${id}`) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const setHiddenPlayers = (v: Set<string>) => {
    setHiddenPlayersState(v);
    try { localStorage.setItem(`hm-spieler-aus-${id}`, JSON.stringify([...v])); } catch { /* nur für diese Sitzung */ }
  };
  const [blitzOpen, setBlitzOpen] = useState(false);
  const [sheet, setSheet] = useState<null | 'joker' | 'fangen' | 'anzeige'>(null);
  /** Einstellungen: eigene Seite für Meldungen, Ton und Regeln (statt Aufklappen). */
  const [subPage, setSubPage] = useState<null | 'meldungen' | 'ton' | 'regeln'>(null);
  const [pauseReason, setPauseReason] = useState('');
  const tracker = useTracker(id, tracking, kick);
  const hasCompass = useCompass(tracking);
  // Blickrichtung: Kompass (dreht die Karte selbst nach); ohne Kompass beim Gehen die GPS-Laufrichtung.
  const gpsDir = tracker.last && (tracker.last.speed ?? 0) > 0.8 && tracker.last.heading != null && Number.isFinite(tracker.last.heading) ? Math.round(tracker.last.heading) : null;
  const heading = hasCompass ? getCompass() : gpsDir;
  useEffect(() => { if (gpsDir != null) calibrateCompass(gpsDir); }, [gpsDir]);
  const mapSettings = useMapSettings();
  const lat = tracker.last?.lat, lng = tracker.last?.lng;
  const pos = useMemo(() => (lat != null && lng != null ? { lat, lng } : null), [lat, lng]);
  // Pings verblassen langsam: dafür reicht alle 30 s, nicht jede Sekunde.
  const fadeNow = Math.floor(now / 30000) * 30000;
  // Handy-App im Hintergrund: nach jedem gesendeten Standort auch den Spielstand holen (neue Pings und Meldungen).
  useEffect(() => {
    if (isNative && tracker.sentAt && document.visibilityState !== 'visible') void reload();
  }, [tracker.sentAt, reload]);

  // Ausserhalb des Spielfelds oder in einer Gefahrenzone: Dauer-Vibration, bis man wieder drin ist.
  const outside = !!s && role === 'spieler' && !s.game.paused && ['vorsprung', 'laeuft', 'finale'].includes(s.game.status)
    && (s.me.out_pending || s.me.state === 'ausserhalb' || s.me.in_restricted);
  useOutsideVibration(outside);
  useRadarAlarm(role === 'spieler' ? s?.me.radar : undefined, reload);

  // Karte neu laden, wenn sich Zonen ändern (Ankündigung, Exit, neue Sperrzone).
  useEffect(() => {
    if (!s || !id) return;
    if (mapVersion.current === s.game.map_version) return;
    mapVersion.current = s.game.map_version;
    void api.map(id).then(setZones, () => undefined);
  }, [s, id]);

  useEffect(() => {
    if (s?.me.location_requested) setKick((k) => k + 1);
  }, [s?.me.location_requested]);

  // Ping pünktlich: genau wenn ein Ping fällig ist, schickt der Spieler sofort seinen Standort (auch wenn der letzte erst
  // 1 s alt ist), stösst die Engine an und alle schauen die nächsten Sekunden öfter nach. So kommt der Ping ohne Warten.
  const dueAt = s ? (s.me.role === 'spieler' ? s.me.next_ping_at : s.next_silent_ping_at) : null;
  const offsetRef = useRef(offsetMs);
  offsetRef.current = offsetMs;
  const dueDone = useRef<string | null>(null);
  const paused = !!s?.game.paused;
  useEffect(() => {
    if (!dueAt || !id || paused || dueDone.current === dueAt) return;
    const wait = new Date(dueAt).getTime() - (Date.now() + offsetRef.current);
    if (wait < -20000 || wait > 6 * 3600 * 1000) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => {
      dueDone.current = dueAt;
      if (roleRef.current === 'spieler') setKick((k) => k + 1);
      void api.tick(id).then(() => reload(), () => reload());
      for (const extra of [1500, 3000, 5000, 8000, 12000]) setTimeout(() => void reload(), extra);
    }, Math.max(0, wait)));
    return () => timers.forEach(clearTimeout);
  }, [dueAt, id, reload, paused]);

  // Beim Öffnen zählen die schon vorhandenen Nachrichten als gelesen.
  useEffect(() => {
    if (s && seenChats === null) setSeenChats(chatNotes(s).length);
  }, [s, seenChats]);

  // Rückmeldung einer Aktion (z. B. „GPS-Abstand zu gross“) verschwindet nach ein paar Sekunden von selbst.
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), readMs(msg.text, !msg.ok));
    return () => clearTimeout(id);
  }, [msg]);

  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  // Welcher Knopf zuletzt angetippt wurde: er zeigt während der Aktion einen Lade-Kreis.
  const lastTap = useRef<{ el: HTMLElement; at: number } | null>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('button') as HTMLElement | null;
      if (el) lastTap.current = { el, at: Date.now() };
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
  const act = useCallback(async (fn: () => Promise<unknown>, okText?: string) => {
    // Nicht aus Versehen zweimal: solange eine Aktion läuft, wird ein zweites Antippen ignoriert.
    if (busy.current) return false;
    busy.current = true;
    setWorking(true);
    const tap = lastTap.current && Date.now() - lastTap.current.at < 1500 ? lastTap.current.el : null;
    tap?.classList.add('is-loading');
    setMsg(null);
    try {
      await fn();
      if (okText) setMsg({ ok: true, text: okText });
      await reload();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
      return false;
    } finally {
      busy.current = false;
      setWorking(false);
      tap?.classList.remove('is-loading');
    }
  }, [reload]);

  const markers = useMemo<Marker[]>(() => {
    if (!s) return [];
    const list: Marker[] = [];
    const tf = role === 'hunter';
    const spectator = role === 'zuschauer';
    const fade = s.game.config.ping.fade_after_minutes * 60000;
    // Pings je Spieler nummeriert (A1, A2 …), jeder Spieler in seiner Farbe. Der neueste Ping ist gelb umrandet,
    // Blitzjagd-Pings rot. Jeder wählt selbst, wie viele Pings je Spieler zu sehen sind.
    const byPlayer = new Map<string, typeof s.pings>();
    for (const p of [...s.pings].sort((a, b) => a.at.localeCompare(b.at))) {
      if (p.lat == null || p.lng == null) continue;
      if (role === 'spieler' && othersHidden && p.participant_id !== s.me.id) continue;
      if (role !== 'spieler' && hiddenPlayers.has(p.participant_id)) continue;
      byPlayer.set(p.participant_id, [...(byPlayer.get(p.participant_id) ?? []), p]);
    }
    for (const [pid, pings] of byPlayer) {
      const tag = tagOf(s, pid) ?? '';
      const shown = pingCount > 0 ? pings.slice(-pingCount) : pings;
      const first = pings.length - shown.length;
      shown.forEach((p, i) => {
        const nr = first + i + 1;
        const isLast = nr === pings.length;
        const blitz = p.source === 'speedhunt';
        const age = fadeNow - new Date(p.at).getTime();
        const label = `${t('Ping {0}', { 0: `${tag}${nr}` })} · ${SOURCE_LABELS[p.source] ?? p.source}${p.n ? ` ${p.n}` : ''} · ${clock(p.at)}${p.stale_seconds ? t(' ({0} min alt)', { 0: Math.round(p.stale_seconds / 60) }) : ''}${p.is_fake ? t(' · FAKE') : ''}`;
        list.push({
          id: p.id, lat: p.lat!, lng: p.lng!, color: colorFor(s, pid), label, kind: 'ping', accuracy: p.accuracy_m,
          opacity: isLast ? 1 : Math.max(0.45, 1 - age / Math.max(fade, 1)), text: `${tag}${nr}`,
          ring: isLast ? RING_LAST : blitz ? RING_BLITZ : undefined,
        });
      });
    }
    for (const x of s.positions) {
      const isMe = x.participant_id === s.me.id;
      const pp = s.participants.find((q) => q.id === x.participant_id);
      if (!isMe && role !== 'spieler' && hiddenPlayers.has(x.participant_id)) continue;
      list.push({
        // Eigener Punkt: direkt vom GPS des Handys, nicht erst über den Server.
        id: `pos${x.participant_id}`, lat: isMe && pos ? pos.lat : x.lat, lng: isMe && pos ? pos.lng : x.lng, accuracy: x.accuracy_m,
        color: colorFor(s, x.participant_id), kind: isMe ? 'me' : pp?.role === 'spieler' ? 'player' : 'hunter',
        label: `${isMe ? t('Du') : spectator && pp?.tag ? `${pp.tag} · ${pp.name}` : pp?.tag ?? pp?.name ?? '?'}${x.live && !isMe && !spectator ? t(' (LIVE)') : ''}${spectator ? ` · ${speedText(x.speed_mps)}` : ''} · ${clock(x.at)}`,
        pulse: x.live && tf && !isMe, text: pp?.tag ?? undefined, heading: !isMe && spectator && x.heading != null ? x.heading : isMe ? heading ?? undefined : undefined,
      });
    }
    // Eigene Live-Position (schneller als der Server-Stand)
    if (pos && !s.positions.some((x) => x.participant_id === s.me.id)) {
      list.push({ id: 'me', lat: pos.lat, lng: pos.lng, color: ownColor(s), heading: heading ?? undefined, kind: 'me', label: t('Du'), accuracy: tracker.last?.acc, text: s.participants.find((q) => q.id === s.me.id)?.tag ?? undefined });
    }
    for (const e of s.me.effects) {
      if (e.type === 'hunter_snapshot') {
        for (const h of (e.payload.hunters as { name: string; tag?: string; lat: number; lng: number; at?: string }[]) ?? []) {
          list.push({ id: `hs${e.id}${h.name}`, lat: h.lat, lng: h.lng, color: '#f85149', kind: 'hunter', label: t('Hunter {0} · Ping {1} (nicht live)', { 0: h.tag ?? h.name, 1: clock(h.at) }), text: h.tag });
        }
      }
    }
    for (const e of s.emergencies) {
      if (e.lat != null && e.lng != null) list.push({ id: `e${e.id}`, lat: e.lat, lng: e.lng, color: '#ff0000', kind: 'emergency', label: t('NOTFALL {0}', { 0: nameOf(s, e.participant_id) }), pulse: true });
    }
    return list;
  }, [s, fadeNow, pos, role, tracker.last?.acc, pingCount, othersHidden, hiddenPlayers, hasCompass, gpsDir]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) {
    return (
      <div className="app">
        {error ? <div className="notice error">{error}</div> : <Loader inline text={t('Lade Spiel …')} />}
        <Link to={`/spiel/${id}`}>{t('Zurück')}</Link>
      </div>
    );
  }

  const g = s.game;
  const ended = ['beendet', 'archiviert'].includes(g.status);
  const live = ['vorsprung', 'laeuft', 'finale'].includes(g.status);
  // Fluchtpunkt öffnet mit dem Ende der Spielzeit; danach läuft das Spiel bis alle da sind, höchstens bis deadline_at.
  const exitOpenAt = g.ends_at ? new Date(g.ends_at).getTime() : null;
  const finalEnd = g.deadline_at ?? g.ends_at;
  const headline = ended ? t('Spiel beendet') : g.paused ? (g.pause_kind === 'host' ? t('PAUSE') : g.pause_kind === 'sicherheit' ? t('WARTEN AUF ALLE') : t('UNTERBROCHEN: NOTFALL'))
    : g.status === 'vorsprung' ? t('Jagd in {0}', { 0: countdown(g.hunt_start_at, now) })
    : g.status === 'finale' && exitOpenAt && now < exitOpenAt ? t('Fluchtpunkt öffnet in {0}', { 0: countdown(g.ends_at, now) })
    : g.config.exit.enabled && exitOpenAt && now >= exitOpenAt ? t('Fluchtpunkt noch {0} offen', { 0: countdown(finalEnd, now) })
    : ended ? t('Spiel beendet') : t('Ende in {0}', { 0: countdown(g.ends_at, now) });

  const myTag = s.participants.find((p) => p.id === s.me.id)?.tag;
  // Zurück (Pfeil oben und Android-Taste): erst Fenster schliessen, dann aus dem Chat zur Chat-Liste, dann zur Karte, erst dann aus dem Spiel.
  goBackRef.current = () => {
    if (sosAsk) return setSosAsk(false);
    if (sheet) return setSheet(null);
    if (blitzOpen) return setBlitzOpen(false);
    if (tab === 'mehr' && subPage) return setSubPage(null);
    if (tab === 'chat' && chatOpen && role === 'hunter') return setChatOpen(null);
    if (tab !== 'karte') return openTab('karte');
    // Im laufenden Spiel nicht hinaus (kein Zurück), nur aus dem Ergebnis.
    if (ended) navigate('/');
  };
  const roleLabel = role === 'spieler' ? t('Spieler') : role === 'zuschauer' ? t('Zuschauer') : t('Hunter');
  const canSos = !ended && (role !== 'zuschauer' || watching) && s.me.state !== 'notfall';
  const chats = chatNotes(s).length;
  const unseenChat = tab === 'chat' || seenChats === null ? 0 : chats - seenChats;
  function openTab(next: Tab) {
    setTab(next);
    setSubPage(null);
    if (next === 'chat' && s) setSeenChats(chatNotes(s).length);
  }

  // Meldungen (Pause, GPS, Notfall …): im Spiel oben auf der Karte, sonst über dem Inhalt.
  const banners = (
    <>
      {g.paused && g.pause_kind === 'host' && (
        <div className="notice pulse" role="alert" style={{ marginBottom: 8 }}>
          <strong>{t('Spiel pausiert.')}</strong> {g.pause_reason && g.pause_reason !== 'Pause' ? `${g.pause_reason}. ` : ''}{t('Die Zeit steht still. Sobald der Host fortsetzt, geht es genau dort weiter.')}
        </div>
      )}
      {g.paused && (g.pause_kind === 'notfall' || !g.pause_kind) && (
        <div className="notice error pulse" role="alert" style={{ marginBottom: 8 }}>
          <strong>{t('Spiel unterbrochen.')}</strong> {g.pause_reason ?? t('Notfall')}{t('. Geht zum Standort auf der Karte und helft. Sobald der Notfall beendet ist, geht das Spiel weiter.')}
        </div>
      )}
      {/* Nur was man selbst beheben muss. Kurze Aussetzer (warte auf GPS, Senden klappt gerade nicht, offline) holt die App von selbst nach. */}
      {tracking && tracker.status === 'verweigert' && (
        <div className="notice error" style={{ marginBottom: 8 }}>
          {tracker.status === 'verweigert' && isNative ? (
            <>{t('Standort ist blockiert. Erlaube den Standort für Hunt Mode auf „Immer“, sonst kannst du nicht mitspielen.')} <button className="small" onClick={openAppSettings}>{t('Einstellungen öffnen')}</button></>
          ) : tracker.status === 'verweigert' ? t('Standort ist blockiert. Erlaube den Standort in den Browser-Einstellungen, sonst kannst du nicht mitspielen.')
            : tracker.status === 'warte' ? t('Warte auf GPS …') : t('GPS-Problem: {0}', { 0: tracker.error ?? '' })}
        </div>
      )}
      {!ended && !isNative && notifPerm === 'default' && typeof Notification !== 'undefined' && (
        <button className="small block" style={{ marginBottom: 8 }} onClick={() => void Notification.requestPermission().then(setNotifPerm)}>{t('Benachrichtigungen erlauben')}</button>
      )}

      {!ended && <SafetyNotice s={s} act={act} withLocation={wantsTracking && !bgOk} onLocationOk={() => { try { localStorage.setItem('hm-bg-consent', '1'); } catch { /* egal */ } setBgOk(true); }} />}
      {!ended && <DeviceAlert tracker={tracker} tracking={tracking} />}
      {!ended && <EmergencyBox s={s} act={act} showMap={() => setTab('karte')} />}
    </>
  );

  return (
    <div className={`app wide play${!ended && tab === 'karte' ? ' play-full' : ''}`}>
      {wantsTracking && !bgOk && !(!ended && needsSafety(s)) && (
        <BackgroundDisclosure onOk={() => { try { localStorage.setItem('hm-bg-consent', '1'); } catch { /* egal */ } setBgOk(true); }} onLeave={() => navigate('/')} />
      )}
      {ended && (
      <div className="topbar play-top">
        <button type="button" className="iconbtn" aria-label={t('Zurück')} onClick={() => goBackRef.current()}><Icon name="back" size={20} /></button>
        <div className="play-who" data-guide="me">
          {myTag
            ? <span className="av" style={{ width: 36, height: 36, fontSize: 14, color: colorFor(s, s.me.id), background: `${colorFor(s, s.me.id)}22`, borderColor: `${colorFor(s, s.me.id)}66` }}>{myTag}</span>
            : <span className="av" style={{ width: 36, height: 36 }}><Icon name="eye" size={18} /></span>}
          <div style={{ minWidth: 0 }}>
            <div className={`play-role ${role === 'spieler' ? 'spieler' : role === 'zuschauer' ? 'zuschauer' : 'hunter'}`}>{roleLabel}</div>
          </div>
        </div>
        <div className={`play-time${g.paused ? ' paused' : ''}`}>{headline}</div>
        {canSos && <button className="sos" data-guide="sos" aria-label={t('NOTFALL')} onClick={() => setSosAsk(true)}>{t('SOS')}</button>}
      </div>
      )}

      {sosAsk && (
        <div className="overlay sheet" role="dialog" aria-label={t('Notfall melden')} onClick={() => setSosAsk(false)}>
          <div className="card stack sheet-card emergency-card sos-sheet" onClick={(e) => e.stopPropagation()}>
            <Grip />
            <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
              <span className="ri big red"><Icon name="warn" size={28} /></span>
              <strong style={{ fontSize: 24 }}>{t('Notfall melden?')}</strong>
            </div>
            <span className="muted">{t('Das ganze Spiel wird sofort unterbrochen. Alle werden alarmiert, sehen deinen Standort und kommen helfen. Die Hunter sehen auch deinen Notfallkontakt. Bei einem Versehen kannst du den Notfall danach wieder beenden; dann geht das Spiel weiter.')}</span>
            <button className="danger block big" onClick={() => {
              setSosAsk(false);
              void act(() => api.emergency(g.id, pos?.lat, pos?.lng), t('Notfall gemeldet. Bei Gefahr: {0} anrufen.', { 0: emergencyText() }));
            }}>{t('Ja, Notfall melden')}</button>
            <div className="muted small">{t('Bei Gefahr direkt anrufen:')}</div>
            <CallButtons />
            <button className="ghost block" onClick={() => setSosAsk(false)}>{t('Abbrechen')}</button>
          </div>
        </div>
      )}

      {/* Hinweise kommen oben herein (über den Rand des Handys), fest und gut lesbar. Wegwischen nach oben oder zur Seite,
          Chat antippen öffnet den Chat. Sie verschwinden nach ein paar Sekunden von selbst (Verlauf: Einstellungen → Meldungen). */}
      <div className="toasts">
        {msg ? (
          <div className="toast-wrap" key={'msg' + msg.text}>
            <Swipe up className={`toast ${msg.ok ? 'ok' : 'kritisch'}`} role="alert" onDismiss={() => setMsg(null)}>
              <div onClick={() => setMsg(null)}><strong>{msg.text}</strong></div>
            </Swipe>
          </div>
        ) : toasts.slice(0, 1).map((n) => (
          <div className="toast-wrap" key={n.id}>
            <Swipe up className={`toast ${n.priority}`} role="status" onDismiss={() => setToasts((t) => t.filter((x) => x.id !== n.id))}>
              <div onClick={() => { setToasts((t) => t.filter((x) => x.id !== n.id)); if (n.kind === 'chat') openTab('chat'); }}>
                {toasts.length > 1 && <span className="more">+{toasts.length - 1}</span>}
                <strong>{n.title}</strong>{n.body && <div className="small">{n.body}</div>}
              </div>
            </Swipe>
          </div>
        ))}
      </div>

      {!ended && <CatchAsk s={s} act={act} now={now} />}
      {working && <div className="busy-bar" role="progressbar" aria-label={t('Wird ausgeführt …')} />}
      {(ended || tab !== 'karte') && <div className="play-banners">{banners}</div>}
      {ended ? <Result s={s} zones={zones} /> : (
        <>
          <nav className="tabbar" data-guide="tabs">
            {TABS.filter(([id]) => id !== 'aktionen' || role === 'zuschauer').map(([id, label, icon]) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => openTab(id)}>
                <Icon name={icon} />{id === 'aktionen' && role === 'zuschauer' ? t('Übersicht') : label}
                {id === 'chat' && unseenChat > 0 && <span className="pip" aria-label={t('{0} neu', { 0: unseenChat })} />}
              </button>
            ))}
          </nav>
          <div className="play-map" style={{ display: tab === 'karte' ? 'block' : 'none' }}>
            {(() => {
              // Alles auf der Karte: oben wer man ist, Zeit, Ping, SOS und Meldungen; unten die Knöpfe.
              const next = role === 'spieler' ? s.me.next_ping_at : s.next_silent_ping_at;
              const showPing = !!next && !g.paused && g.status !== 'vorsprung' && !(role === 'spieler' && !['aktiv', 'ausserhalb'].includes(s.me.state));
              const blitzNow = s.speedhunts.filter((x) => x.status === 'laeuft');
              const blitzEnd = blitzNow.map((x) => x.deadline_at).filter((x): x is string => !!x).sort().pop();
              const playerActive = role === 'spieler' && ['aktiv', 'ausserhalb'].includes(s.me.state);
              const myPending = role === 'hunter' ? s.catches.filter((c) => c.hunter_id === s.me.id && c.status === 'wartet_auf_bestaetigung') : [];
              const myRejected = role === 'hunter' ? s.catches.filter((c) => c.hunter_id === s.me.id && c.status === 'abgelehnt' && now - new Date(c.at).getTime() < 60000) : [];
              const meColor = colorFor(s, s.me.id);
              // Fluchtpunkt-Zeit ist lang: dann steht „Ping in“ in der 2. Zeile (unter dem Buchstaben), damit nichts abgeschnitten wird.
              const longHead = g.status === 'finale' || (g.config.exit.enabled && !!exitOpenAt && now >= exitOpenAt && !ended);
              const pingChip = showPing && <span data-guide="ping" className="map-chip timer" aria-live="off"><Icon name="clock" size={15} /> {t('Ping in {0}', { 0: countdown(next, now) })}</span>;
              const hud = (ctl: { fit: () => void; north: () => void }) => (
                <div className="hud">
                  {/* Oben höchstens 2 Zeilen: 1. wer man ist, Ende, Ping, SOS · 2. alles Weitere (Kleiner in, Joker …), rechts Zentrieren und Norden. */}
                  <div className="hud-row hud-line1">
                    <span className="hud-me" data-guide="me" title={roleLabel} aria-label={roleLabel}
                      style={myTag ? { color: meColor, borderColor: meColor } : undefined}>{myTag ?? <Icon name="eye" size={17} />}</span>
                    <span className={`map-chip timer${g.paused ? ' red' : ''}`}>{headline}</span>
                    {!longHead && pingChip}
                    {canSos && <button type="button" className="sos" data-guide="sos" aria-label={t('NOTFALL')} onClick={() => setSosAsk(true)}>{t('SOS')}</button>}
                  </div>
                  <div className="hud-row hud-line2">
                    <div className="hud-chips">
                      {longHead && pingChip}
                      {role === 'spieler' && s.me.radar && (
                        <span className={`map-chip${s.me.radar.near ? ' red pulse' : ' green'}`} role="status">
                          <Icon name="radar" size={15} /> {s.me.radar.near ? t('Hunter näher als {0} m!', { 0: s.me.radar.distance_m }) : s.me.radar.near === false ? t('Kein Hunter näher als {0} m', { 0: s.me.radar.distance_m }) : t('Nähe-Radar')}
                          {' · '}{countdown(s.me.radar.ends_at, now)}
                        </span>
                      )}
                      {role === 'spieler' && activeJokers(s).map((e) => (
                        <span key={e.id} className="map-chip green" role="status"><Icon name={jokerIcon(e.type)} size={15} /> {ITEM_LABELS[e.type] ?? e.type} · {t('noch {0}', { 0: countdown(e.ends_at, now) })}</span>
                      ))}
                      {g.next_phase_at && live && !g.paused && new Date(g.next_phase_at).getTime() > now && (
                        <span className="map-chip yellow"><Icon name="shrink" size={15} /> {t('Kleiner in {0}', { 0: countdown(g.next_phase_at, now) })}</span>
                      )}
                      {blitzNow.length > 0 && <span className="map-chip red pulse"><Icon name="bolt" size={15} /> {t('Blitzjagd läuft')}{blitzEnd && !g.paused ? ` · ${countdown(blitzEnd, now)}` : ''}{role === 'zuschauer' ? ` · ${blitzNow.map((x) => tagOf(s, x.target_id) ?? '?').join(', ')}` : ''}</span>}
                      {role === 'spieler' && s.me.state === 'ausserhalb' && <span className="map-chip red pulse">{t('Zurück ins Spielfeld!')}</span>}
                      {role === 'spieler' && !playerActive && <span className="map-chip">{STATE_LABELS[s.me.state] ?? s.me.state}</span>}
                      {myPending.map((c) => <span key={c.id} className="map-chip yellow"><Icon name="hand" size={15} /> {t('Warte auf {0}', { 0: tagOf(s, c.runner_id) ?? '?' })}</span>)}
                      {myRejected.map((c) => <span key={c.id} className="map-chip red">{t('{0} hat den Fang abgelehnt.', { 0: tagOf(s, c.runner_id) ?? '?' })}</span>)}
                    </div>
                    <div className="hud-ctl">
                      <button type="button" className="map-chip" aria-label={t('Auf das Spielfeld zoomen')} onClick={ctl.fit}><Icon name="target" size={20} /></button>
                      <button type="button" className="map-chip" aria-label={t('Nach Norden drehen')} onClick={ctl.north}>N</button>
                    </div>
                  </div>
                  <PlayerAlerts s={s} now={now} act={act} compact />
                  {banners}
                </div>
              );
              return (
                <div className="map-box" data-guide="map">
                  <MapView fill zones={zones} markers={markers} fitKey={g.id} showDay={g.phase ?? g.current_day} fullTop={hud}
                    overlay={role === 'hunter' && !ended ? (m, v) => <HunterDraw map={m} styleVer={v} gameId={g.id} /> : undefined}>
                    <div className="map-actions-row">
                      {role === 'hunter' && <SpeedhuntButtons s={s} now={now} act={act} onOpen={() => setBlitzOpen(true)} />}
                      {role === 'hunter' && <button type="button" className="map-chip big primary-chip" onClick={() => setSheet('fangen')}><Icon name="hand" size={18} /> {t('Fangen')}</button>}
                      {playerActive && g.config.joker.enabled && (
                        <button type="button" className="map-chip big primary-chip" onClick={() => setSheet('joker')}><Icon name="joker" size={18} /> {t('Joker')}{s.me.inventory.length > 0 ? ` (${s.me.inventory.length})` : ''}</button>
                      )}
                      <button type="button" className="map-chip big" aria-label={t('Anzeige')} onClick={() => setSheet('anzeige')}><Icon name="layers" size={18} /></button>
                    </div>
                  </MapView>
                </div>
              );
            })()}
            {sheet === 'fangen' && <ClaimSheet s={s} act={act} pos={pos} onClose={() => setSheet(null)} />}
            {(sheet === 'joker' || sheet === 'anzeige') && (
              <div className="overlay sheet" role="dialog" aria-label={sheet === 'joker' ? t('Joker') : t('Anzeige')} onClick={() => setSheet(null)}>
                <div className="card stack sheet-card" onClick={(e) => e.stopPropagation()}>
                  <Grip />
                  {sheet === 'joker' && <JokerBox s={s} now={now} act={act} running={['laeuft', 'finale'].includes(g.status) && !g.paused} list />}
                  {sheet === 'joker' && s.me.inventory.length === 0 && <div className="muted">{t('Noch keine Joker frei.')}</div>}
                  {sheet === 'anzeige' && (() => {
                    const pp = s.pings.some((p) => p.lat != null);
                    const others = role === 'spieler' && s.pings.some((p) => p.participant_id !== s.me.id && p.lat != null);
                    const danger = zones.some((z) => z.properties.kind === 'sperrzone');
                    // Hunter und Zuschauer: jeden Spieler einzeln ein- oder ausblenden.
                    const runners = role !== 'spieler' ? s.participants.filter((q) => q.role === 'spieler' && q.tag).sort((a, b) => (a.tag ?? '').localeCompare(b.tag ?? '')) : [];
                    const caught = (q: (typeof runners)[number]) => ['gefangen', 'aufgegeben', 'disqualifiziert', 'verloren'].includes(q.state);
                    const onlyOne = runners.length > 1 ? runners.find((q) => !hiddenPlayers.has(q.id) && runners.every((o) => o.id === q.id || hiddenPlayers.has(o.id))) : undefined;
                    return (
                      <>
                        <strong style={{ fontSize: 21 }}>{t('Anzeige')}</strong>
                        <MapStylePicker />
                        {pp && (
                          <label className="view-row">
                            <span className="ri"><Icon name="pin" size={19} /></span>
                            <span className="spacer">{t('Pings auf der Karte')}</span>
                            <select aria-label={t('Pings auf der Karte')} value={pingCustom ? 'x' : String(pingCount)} style={{ width: 'auto' }}
                              onChange={(e) => {
                                if (e.target.value === 'x') { setPingCustom(true); setPingCount(pingCount > 1 && pingCount !== 3 ? pingCount : 5); return; }
                                setPingCustom(false);
                                setPingCount(Number(e.target.value));
                              }}>
                              <option value="1">{t('Nur letzter Ping')}</option>
                              <option value="3">{t('Letzte 3 Pings')}</option>
                              <option value="0">{t('Alle Pings')}</option>
                              <option value="x">{t('Eigene Anzahl …')}</option>
                            </select>
                          </label>
                        )}
                        {pp && pingCustom && <NumberField label={t('Pings je Spieler')} value={pingCount || 5} min={1} max={200} onChange={setPingCount} />}
                        {others && (
                          <label className="check view-row">
                            <span className="ri"><Icon name="users" size={19} /></span>
                            <span>{t('Andere Spieler')}</span>
                            <input type="checkbox" checked={!othersHidden} onChange={(e) => setOthersHidden(!e.target.checked)} />
                          </label>
                        )}
                        {runners.length > 0 && (
                          <div className="stack" style={{ gap: 8 }}>
                            <div className="view-row" style={{ paddingBottom: 0 }}>
                              <span className="ri"><Icon name="users" size={19} /></span>
                              <span className="spacer">{t('Spieler auf der Karte')}</span>
                            </div>
                            <div className="chips player-toggle">
                              {runners.map((q) => {
                                const on = !hiddenPlayers.has(q.id);
                                return (
                                  <button key={q.id} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on}
                                    style={on ? { borderColor: colorFor(s, q.id) } : undefined}
                                    onClick={() => { const n = new Set(hiddenPlayers); if (on) n.add(q.id); else n.delete(q.id); setHiddenPlayers(n); }}>
                                    <i className="dot" style={{ background: colorFor(s, q.id) }} />{q.tag}{caught(q) ? ` · ${t('gefangen')}` : ''}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" className="small" disabled={hiddenPlayers.size === 0} onClick={() => setHiddenPlayers(new Set())}>{t('Alle zeigen')}</button>
                              {runners.some(caught) && <button type="button" className="small" onClick={() => setHiddenPlayers(new Set([...hiddenPlayers, ...runners.filter(caught).map((q) => q.id)]))}>{t('Gefangene ausblenden')}</button>}
                              {runners.length > 1 && (
                                <select className="small" aria-label={t('Nur einen Spieler zeigen')} value={onlyOne?.id ?? ''} style={{ width: 'auto' }}
                                  onChange={(e) => { const v = e.target.value; setHiddenPlayers(v ? new Set(runners.filter((q) => q.id !== v).map((q) => q.id)) : new Set()); }}>
                                  <option value="">{t('Nur einen Spieler …')}</option>
                                  {runners.map((q) => <option key={q.id} value={q.id}>{t('Nur {0}', { 0: q.tag ?? '' })}</option>)}
                                </select>
                              )}
                            </div>
                          </div>
                        )}
                        {danger && (
                          <label className="check view-row">
                            <span className="ri"><Icon name="warn" size={19} /></span>
                            <span>{t('Symbole der Gefahrenzonen')}</span>
                            <input type="checkbox" checked={mapSettings.dangerIcons !== false} onChange={(e) => setMapSettings({ dangerIcons: e.target.checked })} />
                          </label>
                        )}
                      </>
                    );
                  })()}
                  <button type="button" className="ghost block" onClick={() => setSheet(null)}>{t('Schliessen')}</button>
                </div>
              </div>
            )}
          </div>

          {role === 'zuschauer' && (
            <div className="tab-panel aktionen" style={{ display: tab === 'aktionen' ? 'block' : 'none' }}>
              <SpectatorPanel s={s} now={now} />
            </div>
          )}

          <div className="tab-panel" style={{ display: tab === 'mehr' ? 'block' : 'none' }}>
            {g.host && subPage === null && (
              <div className="card host-panel">
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <div className="spacer" style={{ minWidth: 0 }}>
                    <div className="tag2 yellow">{t('Spiel steuern')}</div>
                    <div style={{ fontWeight: 800, fontSize: 20 }}>{headline}</div>
                    <div className="small muted">{t('Du hast das Spiel erstellt. Es läuft am Stück bis')} {clock(g.ends_at, g.timezone)} ({countdown(g.ends_at, now)}).</div>
                  </div>
                </div>
                {live && !g.paused && (
                  <div className="stack" style={{ marginTop: 12 }}>
                    <input aria-label={t('Grund (freiwillig)')} placeholder={t('Grund (freiwillig)')} value={pauseReason} maxLength={80} onChange={(e) => setPauseReason(e.target.value)} />
                    <Confirm className="block big white" label={t('Spiel pausieren')} confirm={t('Spiel für alle anhalten? Die Zeit steht still, bis du fortsetzt.')}
                      onYes={() => act(() => api.pause(g.id, pauseReason), t('Spiel pausiert.')).then((ok) => { if (ok) setPauseReason(''); })} />
                  </div>
                )}
                {live && g.paused && g.pause_kind === 'host' && (
                  <div className="stack" style={{ marginTop: 12 }}>
                    <button className="primary block big" onClick={() => act(() => api.resume(g.id), t('Das Spiel läuft wieder.'))}><Icon name="play" size={18} /> {t('Spiel fortsetzen')}</button>
                    <Link to={`/spiel/${g.id}/regeln`} className="button block"><Icon name="sliders" size={18} /> {t('Regeln ändern')}</Link>
                  </div>
                )}
                {role === 'spieler' && ['aktiv', 'ausserhalb'].includes(s.me.state) && (
                  <div style={{ marginTop: 10 }}>
                    <Confirm className="block big white" label={t('Aufgeben')} confirm={t('Wirklich aufgeben?')} onYes={() => act(() => api.giveUp(g.id))} />
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <Confirm className="ghost block danger-text" disabled={!live} label={t('Spiel abbrechen')} confirm={t('Spiel jetzt für alle abbrechen? Dann hat keiner gewonnen.')} onYes={() => act(() => api.endGame(g.id))} />
                </div>
              </div>
            )}
            {subPage === null && (
              <>
                {role === 'spieler' && <PlayerMore s={s} act={act} noGiveUp={!!g.host} />}
                <div className="card nav-list">
                  <button type="button" className="nav-row" onClick={() => setSubPage('meldungen')}>
                    <span className="ico" aria-hidden="true"><Icon name="bell" size={19} /></span>
                    <span className="spacer">{t('Meldungen')}</span>
                    <span className="muted small">{s.notifications.filter((n) => !silentFor(role, n.kind)).length}</span>
                    <Icon name="chevron" size={18} />
                  </button>
                  {role !== 'zuschauer' && (
                    <button type="button" className="nav-row" onClick={() => setSubPage('ton')}>
                      <span className="ico" aria-hidden="true"><Icon name="volume" size={19} /></span>
                      <span className="spacer">{t('Ton & Vibration')}</span>
                      <Icon name="chevron" size={18} />
                    </button>
                  )}
                  <button type="button" className="nav-row" onClick={() => setSubPage('regeln')}>
                    <span className="ico" aria-hidden="true"><Icon name="book" size={19} /></span>
                    <span className="spacer">{t('Spielregeln')}</span>
                    <Icon name="chevron" size={18} />
                  </button>
                </div>
              </>
            )}
            {subPage !== null && (
              <div className="sub-page">
                <div className="sub-head">
                  <button type="button" className="iconbtn" aria-label={t('Zurück')} onClick={() => setSubPage(null)}><Icon name="back" /></button>
                  <h2>{subPage === 'meldungen' ? t('Meldungen') : subPage === 'ton' ? t('Ton & Vibration') : t('Spielregeln')}</h2>
                </div>
                {subPage === 'meldungen' && (
            <div className="card notes-box">
              {s.notifications.some((n) => !hiddenNotes.has(n.id)) && <div className="muted small" style={{ marginBottom: 6 }}>{t('Zur Seite wischen zum Entfernen.')}</div>}
              <ul className="list tl-notes">
                {s.notifications.filter((n) => !hiddenNotes.has(n.id) && !silentFor(role, n.kind)).map((n) => (
                  <li key={n.id} style={{ display: 'block', padding: 0, ['--c' as string]: noteColor(n) }}>
                    <Swipe className={`note ${n.priority} swipe-row`} onDismiss={() => hideNote(n.id)}>
                      <div className="spacer">
                        <div><strong>{n.title}</strong></div>
                        {n.body && <div className="small">{n.body}</div>}
                      </div>
                      <span className="muted small">{clock(n.at, g.timezone)}</span>
                    </Swipe>
                  </li>
                ))}
                {s.notifications.every((n) => hiddenNotes.has(n.id) || silentFor(role, n.kind)) && <li className="muted">{t('Noch keine Meldungen.')}</li>}
              </ul>
              {hiddenNotes.size > 0 && <button type="button" className="ghost small" onClick={() => setHiddenNotes(new Set())}>{t('Entfernte wieder zeigen')}</button>}
            </div>
                )}
                {subPage === 'ton' && <div className="card"><AlarmSettingsBox hunter={role === 'hunter'} /></div>}
                {subPage === 'regeln' && <div className="card"><RulesSummary config={g.config} /></div>}
              </div>
            )}
          </div>
          {blitzOpen && <SpeedhuntDialog s={s} act={act} onClose={() => setBlitzOpen(false)} />}
          {tab === 'chat' && <div className="tab-panel"><Chat s={s} open={chatOpen} onOpen={setChatOpen} onLeave={() => openTab('karte')} /></div>}

        </>
      )}
    </div>
  );
}

/** Deutlicher Hinweis vor der Standort-Erlaubnis in der Handy-App (Google Play verlangt ihn bei Standort im Hintergrund). */
function BackgroundDisclosure({ onOk, onLeave }: { onOk: () => void; onLeave: () => void }) {
  return (
    <div className="sheet-bg" style={{ alignItems: 'center', padding: 16 }}>
      <div className="card stack" role="dialog" aria-modal="true" style={{ maxWidth: 460, width: '100%', background: 'var(--surface)' }}>
        <strong style={{ fontSize: 20 }}>📍 {t('Standort im Spiel')}</strong>
        <span>{t('Hunt Mode erfasst deinen Standort während eines laufenden Spiels, auch wenn die App geschlossen oder der Bildschirm gesperrt ist.')}</span>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>{t('Wofür: Pings, Blitzjagden, Fangen, Spielfeld-Grenzen, SOS und die Wiederholung nach dem Spiel.')}</li>
          <li>{t('Wer ihn sieht: nur die Mitspielenden, so wie es die Spielregeln vorsehen.')}</li>
          <li>{t('Wann: nur während eines laufenden Spiels. Danach hört es sofort auf. Das Handy zeigt dabei immer eine Benachrichtigung.')}</li>
          <li>{t('Die Wege werden 30 Tage nach Spielende gelöscht.')}</li>
        </ul>
        <span className="small muted">{t('Gleich fragt das Handy nach der Erlaubnis. Wähle „Immer erlauben“ bzw. „Beim Verwenden der App“ und danach „Immer“, damit das Spiel bei gesperrtem Bildschirm weiterläuft.')}</span>
        <button type="button" className="primary" onClick={onOk}>{t('Verstanden, weiter')}</button>
        <button type="button" className="ghost" onClick={onLeave}>{t('Nicht jetzt')}</button>
      </div>
    </div>
  );
}
