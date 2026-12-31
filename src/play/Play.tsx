import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import Icon, { type IconName } from '../components/Icon';
import MapView, { type Marker } from '../components/MapView';
import RulesSummary from '../components/RulesSummary';
import { api, clock, countdown, ITEM_LABELS, SOURCE_LABELS, STATE_LABELS, type MapFeature, type Notification } from '../lib/engine';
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
import HunterPanel, { ClaimSheet } from './HunterPanel';
import PlayerPanel, { activeJokers, CatchAsk, JokerBox, jokerIcon, PlayerAlerts, PlayerMore } from './PlayerPanel';
import Result from './Result';
import { t, lazy } from '../i18n';
import { isNative, nativeNotify, openAppSettings } from '../lib/native';
import NumberField from '../components/NumberField';
import { SpeedhuntButtons, SpeedhuntDialog } from './SpeedhuntMap';
import Loader from '../components/Loader';
import Swipe from '../components/Swipe';
import SafetyNotice from './SafetyNotice';
import SpectatorPanel, { SpectatorLegend, speedText } from './SpectatorPanel';
import HunterDraw from './HunterDraw';
import Guide, { type GuideStep } from '../components/Guide';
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

// Leiste unten: Karte · Aktionen · Chat · Mehr (Meldungen, Alarm, Status, Regeln, Spiel steuern).
type Tab = 'karte' | 'aktionen' | 'chat' | 'mehr';
const TABS: [Tab, string, IconName][] = lazy([['karte', 'Karte', 'map'], ['aktionen', 'Aktionen', 'bolt'], ['chat', 'Chat', 'chat'], ['mehr', 'Mehr', 'more']]);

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
const ME_COLOR = '#ff3b30';

/**
 * Spieler sehen diese Meldungen nicht (das Handy klingelt trotzdem): beim Ping und bei der Blitzjagd wissen sie es ohnehin,
 * zwei Meldungen auf einmal wären unnötig.
 */
const SILENT_FOR_PLAYERS = ['ping', 'speedhunt_start', 'speedhunt_query'];
function silentFor(role: string | undefined, kind: string) {
  return role === 'spieler' && SILENT_FOR_PLAYERS.includes(kind);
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

/** Hinweise beim ersten Spiel als Spieler. */
const TIPS_PLAYER: GuideStep[] = lazy([
  { target: 'me', title: 'Das bist du', text: 'Dein Buchstabe. So heissen deine Pings auf der Karte (A1, A2 …).' },
  { target: 'ping', title: 'Nächster Ping', text: 'Dann sehen die Hunter, wo du gerade bist. Nur diesen Moment, nicht live. Dein Handy klingelt.' },
  { target: 'map', title: 'Karte', text: 'Mit ⛶ oben rechts wird sie gross. Dort hast du auch deine Joker.' },
  { target: 'tabs', title: 'Unten', text: 'Aktionen: Joker und Regeln. Chat: mit den Huntern. Mehr: Meldungen, Alarm.' },
  { target: 'sos', title: 'SOS', text: 'Nur im echten Notfall. Das Spiel stoppt und alle kommen helfen.' },
]);

/** Hinweise beim ersten Spiel als Hunter. */
const TIPS_HUNTER: GuideStep[] = lazy([
  { target: 'me', title: 'Das bist du', text: 'Dein Zeichen im Hunter-Team.' },
  { target: 'map', title: 'Pings', text: 'Die farbigen Punkte sind die Pings der Spieler (A1, A2 …). Gelb umrandet = der neueste. Mit ⛶ wird die Karte gross.' },
  { target: 'ping', title: 'Nächster Ping', text: 'Dann kommt der nächste Standort der Spieler.' },
  { target: 'tabs', title: 'Unten', text: 'Aktionen: Fang melden. Chat: mit jedem Spieler und dem Hunter-Team. Mehr: Meldungen, Alarm.' },
  { target: 'sos', title: 'SOS', text: 'Nur im echten Notfall. Das Spiel stoppt und alle kommen helfen.' },
]);

export default function PlayPage() {
  const { id } = useParams<{ id: string }>();
  const [toasts, setToasts] = useState<Notification[]>([]);
  const [tab, setTab] = useState<Tab>('karte');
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
  const [seenNotes, setSeenNotes] = useState(0);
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

  const onNew = useCallback((list: Notification[]) => {
    const shown = list.filter((n) => !silentFor(roleRef.current, n.kind));
    setToasts((t) => [...[...shown].reverse(), ...t].slice(0, 4));
    const crit = list.some((n) => n.priority === 'kritisch');
    const high = list.some((n) => n.priority !== 'normal');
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
    // Echte App: wichtige Meldungen immer auch als Benachrichtigung des Handys (Ton und Vibration kommen vom Handy,
    // das klappt auch, wenn der Ton der Seite gesperrt ist). Im Hintergrund jede Meldung.
    if (isNative) {
      const hidden = document.visibilityState !== 'visible';
      // Stille Meldungen nur, wenn sonst nichts klingelt (damit das Handy im Hintergrund trotzdem alarmiert).
      const loud = list.filter((n) => !silentFor(roleRef.current, n.kind));
      const send = loud.length ? loud : list.slice(0, 1);
      for (const n of send) {
        const important = n.priority !== 'normal' || n.kind === 'chat' || (player && !!alarmKindOf([n.kind]));
        if (hidden || important) void nativeNotify(n.id, n.title, n.body);
      }
    }
    // Web-App im Hintergrund: Systembenachrichtigung über den Service Worker (solange die App offen ist).
    else if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void navigator.serviceWorker?.getRegistration().then((reg) => {
        for (const n of list) {
          const kind = alarmKindOf([n.kind]);
          const opts = { body: n.body, tag: `hm-${n.id}`, icon: `${import.meta.env.BASE_URL}icon.svg`, requireInteraction: n.priority === 'kritisch' || !!kind, vibrate: kind ? VIBRATION[kind] : undefined };
          if (reg) void reg.showNotification(n.title, opts);
          else new Notification(n.title, opts);
        }
      });
    }
    for (const n of list) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), n.priority === 'kritisch' ? 8000 : 4000);
  }, []);

  const { state: s, error, reload, offsetMs } = useGameState(id, onNew);
  const now = useNow(offsetMs);
  const role = s?.me.role;
  roleRef.current = role;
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
  const [blitzOpen, setBlitzOpen] = useState(false);
  const [fullMap, setFullMap] = useState(false);
  const [sheet, setSheet] = useState<null | 'joker' | 'fangen' | 'anzeige'>(null);
  // Erstes Spiel in dieser Rolle: kurze Hinweise direkt auf der Karte (danach nie wieder).
  const [tipsDone, setTipsDone] = useState<Record<string, boolean>>({});
  const tipKey = `hm-tips-${s?.me.role ?? ''}`;
  const tips = !!s && (s.me.role === 'spieler' || s.me.role === 'hunter') && tab === 'karte' && !fullMap
    // Erst nach dem Sicherheitshinweis und wenn das Spiel wirklich läuft (nicht während "Warten auf alle").
    && ['vorsprung', 'laeuft', 'finale'].includes(s.game.status) && s.me.safety_ok && !s.game.paused && !tipsDone[tipKey] && (() => { try { return !localStorage.getItem(tipKey); } catch { return false; } })();
  const closeTips = () => { setTipsDone((d) => ({ ...d, [tipKey]: true })); try { localStorage.setItem(tipKey, '1'); } catch { /* egal */ } };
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

  // Beim Öffnen zählen die schon vorhandenen Nachrichten als gelesen.
  useEffect(() => {
    if (s && seenChats === null) setSeenChats(s.notifications.filter((n) => n.kind === 'chat').length);
  }, [s, seenChats]);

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
        const label = `${t('Ping {0}', { 0: `${tag}${nr}` })} · ${nameOf(s, pid)} · ${SOURCE_LABELS[p.source] ?? p.source}${p.n ? ` ${p.n}` : ''} · ${clock(p.at)}${p.stale_seconds ? t(' ({0} min alt)', { 0: Math.round(p.stale_seconds / 60) }) : ''}${p.is_fake ? t(' · FAKE') : ''}`;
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
      list.push({
        // Eigener Punkt: direkt vom GPS des Handys, nicht erst über den Server.
        id: `pos${x.participant_id}`, lat: isMe && pos ? pos.lat : x.lat, lng: isMe && pos ? pos.lng : x.lng, accuracy: x.accuracy_m,
        color: isMe ? ME_COLOR : colorFor(s, x.participant_id), kind: isMe ? 'me' : pp?.role === 'spieler' ? 'player' : 'hunter',
        label: `${isMe ? t('Du') : spectator && pp?.tag ? `${pp.tag} · ${pp.name}` : pp?.tag ?? pp?.name ?? '?'}${x.live && !isMe && !spectator ? t(' (LIVE)') : ''}${spectator ? ` · ${speedText(x.speed_mps)}` : ''} · ${clock(x.at)}`,
        pulse: x.live && tf && !isMe, text: pp?.tag ?? undefined, heading: !isMe && spectator && x.heading != null ? x.heading : isMe ? heading ?? undefined : undefined,
      });
    }
    // Eigene Live-Position (schneller als der Server-Stand)
    if (pos && !s.positions.some((x) => x.participant_id === s.me.id)) {
      list.push({ id: 'me', lat: pos.lat, lng: pos.lng, color: ME_COLOR, heading: heading ?? undefined, kind: 'me', label: t('Du'), accuracy: tracker.last?.acc, text: s.participants.find((q) => q.id === s.me.id)?.tag ?? undefined });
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
  }, [s, fadeNow, pos, role, tracker.last?.acc, pingCount, othersHidden, hasCompass, gpsDir]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const players = s.participants.filter((p) => p.role === 'spieler');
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
    if (tab === 'chat' && chatOpen && role === 'hunter') return setChatOpen(null);
    if (tab !== 'karte') return openTab('karte');
    navigate('/');
  };
  const roleLabel = role === 'spieler' ? t('Spieler') : role === 'zuschauer' ? t('Zuschauer') : t('Hunter');
  const canSos = !ended && role !== 'zuschauer' && s.me.state !== 'notfall';
  const unseen = tab === 'mehr' ? 0 : s.notifications.length - seenNotes;
  const chats = s.notifications.filter((n) => n.kind === 'chat').length;
  const unseenChat = tab === 'chat' || seenChats === null ? 0 : chats - seenChats;
  function openTab(next: Tab) {
    setTab(next);
    if (next === 'mehr' && s) setSeenNotes(s.notifications.length);
    if (next === 'chat' && s) setSeenChats(s.notifications.filter((n) => n.kind === 'chat').length);
  }

  return (
    <div className="app wide play">
      {wantsTracking && !bgOk && (
        <BackgroundDisclosure onOk={() => { try { localStorage.setItem('hm-bg-consent', '1'); } catch { /* egal */ } setBgOk(true); }} onLeave={() => navigate('/')} />
      )}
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

      {sosAsk && (
        <div className="overlay sheet" role="dialog" aria-label={t('Notfall melden')} onClick={() => setSosAsk(false)}>
          <div className="card stack sheet-card emergency-card sos-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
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

      <div className="toasts">
        {toasts.slice(0, 1).map((n) => (
          <Swipe key={n.id} up className={`toast ${n.priority}`} role="status" onDismiss={() => setToasts((t) => t.filter((x) => x.id !== n.id))}>
            <div onClick={() => setToasts((t) => t.filter((x) => x.id !== n.id))}>
              {toasts.length > 1 && <span className="more">+{toasts.length - 1}</span>}
              <strong>{n.title}</strong>{n.body && <div className="small">{n.body}</div>}
            </div>
          </Swipe>
        ))}
      </div>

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
      {tracking && tracker.status !== 'ok' && (
        <div className="notice error" style={{ marginBottom: 8 }}>
          {tracker.status === 'verweigert' && isNative ? (
            <>{t('Standort ist blockiert. Erlaube den Standort für Hunt Mode auf „Immer“, sonst kannst du nicht mitspielen.')} <button className="small" onClick={openAppSettings}>{t('Einstellungen öffnen')}</button></>
          ) : tracker.status === 'verweigert' ? t('Standort ist blockiert. Erlaube den Standort in den Browser-Einstellungen, sonst kannst du nicht mitspielen.')
            : tracker.status === 'warte' ? t('Warte auf GPS …') : t('GPS-Problem: {0}', { 0: tracker.error ?? '' })}
        </div>
      )}
      {tracking && tracker.sendError && (
        <div className="notice error" style={{ marginBottom: 8 }}>{t('Standort wird nicht gesendet: {0}', { 0: tracker.sendError })}</div>
      )}
      {tracker.queued > 3 && <div className="notice" style={{ marginBottom: 8 }}>{t('Offline:')} {tracker.queued} {t('Standorte warten auf Verbindung.')}</div>}
      {!ended && !isNative && notifPerm === 'default' && typeof Notification !== 'undefined' && (
        <button className="small block" style={{ marginBottom: 8 }} onClick={() => void Notification.requestPermission().then(setNotifPerm)}>{t('Benachrichtigungen erlauben')}</button>
      )}
      {msg && <div className={`notice ${msg.ok ? 'success' : 'error'}`} style={{ marginBottom: 8 }} onClick={() => setMsg(null)}>{msg.text}</div>}

      {!ended && <SafetyNotice s={s} act={act} />}
      {!ended && <CatchAsk s={s} act={act} now={now} />}
      {working && <div className="busy-bar" role="progressbar" aria-label={t('Wird ausgeführt …')} />}
      {!ended && <DeviceAlert tracker={tracker} tracking={tracking} />}
      {ended ? <Result s={s} zones={zones} /> : (
        <>
          <EmergencyBox s={s} act={act} showMap={() => setTab('karte')} />
          <nav className="tabbar" data-guide="tabs">
            {TABS.map(([id, label, icon]) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => openTab(id)}>
                <Icon name={icon} />{id === 'aktionen' && role === 'zuschauer' ? t('Übersicht') : label}
                {id === 'mehr' && unseen > 0 && <span className="pip" aria-label={t('{0} neu', { 0: unseen })} />}
                {id === 'chat' && unseenChat > 0 && <span className="pip" aria-label={t('{0} neu', { 0: unseenChat })} />}
              </button>
            ))}
          </nav>
          <div className="tab-panel" style={{ display: tab === 'karte' ? 'block' : 'none' }}>
            {(() => {
              // Was rund um die Karte gehört: kleine Karte = über und unter der Karte, grosse Karte = auf der Karte.
              const next = role === 'spieler' ? s.me.next_ping_at : s.next_silent_ping_at;
              const showPing = !!next && !g.paused && g.status !== 'vorsprung' && !(role === 'spieler' && !['aktiv', 'ausserhalb'].includes(s.me.state));
              const blitzNow = s.speedhunts.filter((x) => x.status === 'laeuft');
              const blitzEnd = blitzNow.map((x) => x.deadline_at).filter((x): x is string => !!x).sort().pop();
              const info = (
                <>
                  {fullMap && <span className={`map-chip timer${g.paused ? ' red' : ''}`}>{headline}</span>}
                  {showPing && <span data-guide="ping" className="map-chip timer" aria-live="off"><Icon name="clock" size={15} /> {t('Ping in {0}', { 0: countdown(next, now) })}</span>}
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
                    <span className="map-chip yellow" title={t('Dann wird das Spielfeld kleiner (die neue Grenze ist gestrichelt).')}><Icon name="shrink" size={15} /> {t('Kleiner in {0}', { 0: countdown(g.next_phase_at, now) })}</span>
                  )}
                  {blitzNow.length > 0 && <span className="map-chip red pulse"><Icon name="bolt" size={15} /> {t('Blitzjagd läuft')}{blitzEnd && !g.paused ? ` · ${countdown(blitzEnd, now)}` : ''}{role === 'zuschauer' ? ` · ${blitzNow.map((x) => tagOf(s, x.target_id) ?? '?').join(', ')}` : ''}</span>}
                  {role === 'zuschauer' && <span className="map-chip"><Icon name="eye" size={15} /> {t('Zuschauer · alles live')}</span>}
                  {role === 'spieler' && s.me.state === 'ausserhalb' && <span className="map-chip red pulse">{t('Zurück ins Spielfeld!')}</span>}
                </>
              );
              const pingPick = s.pings.some((p) => p.lat != null) && (
                <span className="map-chip">
                  <Icon name="pin" size={15} />
                  <select aria-label={t('Pings auf der Karte')} value={pingCustom ? 'x' : String(pingCount)}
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
                  {pingCustom && <NumberField label={t('Pings je Spieler')} value={pingCount || 5} min={1} max={200} onChange={setPingCount} />}
                </span>
              );
              const hasDanger = zones.some((z) => z.properties.kind === 'sperrzone');
              const dangerBtn = hasDanger && (
                <button type="button" className="map-chip" aria-pressed={mapSettings.dangerIcons !== false} onClick={() => setMapSettings({ dangerIcons: mapSettings.dangerIcons === false })}>
                  <Icon name="warn" size={15} /> {mapSettings.dangerIcons === false ? t('Symbole: aus') : t('Symbole: an')}
                </button>
              );
              const othersBtn = role === 'spieler' && s.pings.some((p) => p.participant_id !== s.me.id && p.lat != null) && (
                <button type="button" className="map-chip" aria-pressed={!othersHidden} onClick={() => setOthersHidden(!othersHidden)}>
                  <Icon name="users" size={15} /> {othersHidden ? t('Andere Spieler: aus') : t('Andere Spieler: an')}
                </button>
              );
              const playerActive = role === 'spieler' && ['aktiv', 'ausserhalb'].includes(s.me.state);
              const jokerBtn = playerActive && g.config.joker.enabled && (
                <button type="button" className="map-chip big primary-chip" onClick={() => setSheet('joker')}><Icon name="joker" size={18} /> {t('Joker')}{s.me.inventory.length > 0 ? ` (${s.me.inventory.length})` : ''}</button>
              );
              const catchBtn = role === 'hunter' && <button type="button" className="map-chip big primary-chip" onClick={() => setSheet('fangen')}><Icon name="hand" size={18} /> {t('Fangen')}</button>;
              const actions = (
                <>
                  {role === 'hunter' && <SpeedhuntButtons s={s} now={now} act={act} onOpen={() => setBlitzOpen(true)} />}
                  {fullMap && catchBtn}
                  {fullMap && jokerBtn}
                </>
              );
              const hasView = !!(pingPick || othersBtn || dangerBtn);
              const viewBtn = hasView && <button type="button" className="map-chip big" onClick={() => setSheet('anzeige')}><Icon name="layers" size={18} /> {t('Anzeige')}</button>;
              // Hunter: letzter Ping je freiem Spieler auf einen Blick.
              const lastPings = role === 'hunter' ? players.filter((p) => ['aktiv', 'ausserhalb'].includes(p.state)).map((p) => ({ p, last: [...s.pings].reverse().find((x) => x.participant_id === p.id && x.lat != null) })) : [];
              return (
                <>
                  {!fullMap && <div className="map-info dark">{info}</div>}
                  {!fullMap && <PlayerAlerts s={s} now={now} act={act} />}
                  <div className="map-box" data-guide="map">
                    <MapView zones={zones} markers={markers} fitKey={g.id} height="58dvh" showDay={g.phase ?? g.current_day} onFullscreen={setFullMap}
                      overlay={role === 'hunter' && !ended ? (m, v) => <HunterDraw map={m} styleVer={v} gameId={g.id} /> : undefined}
                      fullTop={fullMap ? (
                        <div className="stack" style={{ gap: 6 }}>
                          <div className="map-info">{info}{canSos && <button type="button" className="sos small" onClick={() => setSosAsk(true)}>{t('SOS')}</button>}</div>
                          <PlayerAlerts s={s} now={now} act={act} compact />
                        </div>
                      ) : undefined}>
                      {fullMap ? <>{actions}{pingPick}{othersBtn}{dangerBtn}</> : null}
                    </MapView>
                  </div>
                  {role === 'zuschauer' && <SpectatorLegend s={s} />}
                  {!fullMap && (
                    <div className="map-bar">
                      {role !== 'spieler' && (
                        <div className="map-bar-pings">
                          <span className="pchip"><Icon name="users" size={15} /> {s.free_players}/{players.length} {t('Spieler frei')}</span>
                          {s.pings.some((p) => p.source === 'speedhunt' && p.lat != null) && <span className="pchip"><i className="ring-dot" style={{ borderColor: RING_BLITZ }} /> {t('Blitzjagd')}</span>}
                          {lastPings.map(({ p, last }) => (
                            <span key={p.id} className="pchip">
                              <span className="av" style={{ width: 24, height: 24, fontSize: 11, color: colorFor(s, p.id), background: `${colorFor(s, p.id)}22`, borderColor: `${colorFor(s, p.id)}66` }}>{p.tag ?? '?'}</span>
                              {last ? `${SOURCE_LABELS[last.source] ?? last.source} ${clock(last.at)}` : '–'}
                            </span>
                          ))}
                        </div>
                      )}
                      {role === 'spieler' && (
                        <div className="map-status">
                          <span className={`ri ${playerActive ? 'green' : ''}`}><Icon name="shield" size={17} /></span>
                          <span className="spacer" style={{ minWidth: 0 }}><strong>{STATE_LABELS[s.me.state] ?? s.me.state}{s.me.live ? ` · ${t('LIVE')}` : ''}</strong> <span className="small muted">· {s.free_players}/{players.length} {t('Spieler frei')}</span></span>
                          {s.pings.some((p) => p.source === 'speedhunt' && p.lat != null) && <span className="badge"><i className="ring-dot" style={{ borderColor: RING_BLITZ }} /> {t('Blitzjagd')}</span>}
                        </div>
                      )}
                      <div className="map-actions">
                        {viewBtn}
                        {role === 'hunter' && <SpeedhuntButtons s={s} now={now} act={act} onOpen={() => setBlitzOpen(true)} />}
                        {catchBtn}
                        {jokerBtn}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
            {tips && <Guide steps={role === 'spieler' ? TIPS_PLAYER : TIPS_HUNTER} onClose={closeTips} />}
            {sheet === 'fangen' && <ClaimSheet s={s} act={act} pos={pos} onClose={() => setSheet(null)} />}
            {(sheet === 'joker' || sheet === 'anzeige') && (
              <div className="overlay sheet" role="dialog" aria-label={sheet === 'joker' ? t('Joker') : t('Anzeige')} onClick={() => setSheet(null)}>
                <div className="card stack sheet-card" onClick={(e) => e.stopPropagation()}>
                  <div className="sheet-grip" />
                  {sheet === 'joker' && <JokerBox s={s} now={now} act={act} running={['laeuft', 'finale'].includes(g.status) && !g.paused} list />}
                  {sheet === 'joker' && s.me.inventory.length === 0 && <div className="muted">{t('Noch keine Joker frei.')}</div>}
                  {sheet === 'anzeige' && (() => {
                    const pp = s.pings.some((p) => p.lat != null);
                    const others = role === 'spieler' && s.pings.some((p) => p.participant_id !== s.me.id && p.lat != null);
                    const danger = zones.some((z) => z.properties.kind === 'sperrzone');
                    return (
                      <>
                        <strong style={{ fontSize: 21 }}>{t('Anzeige')}</strong>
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

          <div className="tab-panel aktionen" style={{ display: tab === 'aktionen' ? 'block' : 'none' }}>
            {role === 'spieler' && <PlayerPanel s={s} now={now} act={act} pos={pos} />}
            {role === 'hunter' && <HunterPanel s={s} now={now} act={act} pos={pos} onBlitz={() => setBlitzOpen(true)} />}
            {role === 'zuschauer' && <SpectatorPanel s={s} now={now} />}
            <details className="acc">
              <summary>
                <span className="ico" aria-hidden="true"><Icon name="book" size={19} /></span>
                <span className="spacer"><span className="t">{t('Spielregeln')}</span><span className="s" style={{ display: 'block' }}>{t('Alles Wichtige in Kürze')}</span></span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="body"><RulesSummary config={g.config} /></div>
            </details>
          </div>

          <div className="tab-panel" style={{ display: tab === 'mehr' ? 'block' : 'none' }}>
            {g.host && (
              <div className="card host-panel">
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <div className="spacer" style={{ minWidth: 0 }}>
                    <div className="tag2 yellow">{t('Spiel steuern')}{g.is_test ? ` · ${t('Probelauf')}` : ''}</div>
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
                {g.is_test && live && (
                  <div style={{ marginTop: 12 }}>
                    <div className="muted small">{t('Probelauf: Spielzeit vorspulen (Timer laufen sofort ab).')}</div>
                    <div className="ff-row">
                      {[1, 5, 15, 60].map((m) => <button key={m} className="small" onClick={() => act(() => api.advance(g.id, m))}><Icon name="ff" size={13} /> +{m} {t('min')}</button>)}
                    </div>
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <Confirm className="ghost block danger-text" disabled={!live} label={t('Spiel abbrechen')} confirm={t('Spiel jetzt für alle abbrechen? Dann hat keiner gewonnen.')} onYes={() => act(() => api.endGame(g.id))} />
                </div>
              </div>
            )}
            <h2 className="section-title">{t('Meldungen')}</h2>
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
            {role === 'spieler' && <PlayerMore s={s} act={act} />}
            {role !== 'zuschauer' && (
              <details className="acc">
                <summary>
                  <span className="ico" aria-hidden="true" style={{ color: 'var(--yellow)' }}><Icon name="volume" size={19} /></span>
                  <span className="spacer"><span className="t">{t('Ton & Vibration')}</span></span>
                  <Icon name="chevron" className="chev" />
                </summary>
                <div className="body"><AlarmSettingsBox hunter={role === 'hunter'} /></div>
              </details>
            )}
            <details className="acc">
              <summary>
                <span className="ico" aria-hidden="true"><Icon name="book" size={19} /></span>
                <span className="spacer"><span className="t">{t('Spielregeln')}</span><span className="s" style={{ display: 'block' }}>{t('Alles Wichtige in Kürze')}</span></span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="body"><RulesSummary config={g.config} /></div>
            </details>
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
