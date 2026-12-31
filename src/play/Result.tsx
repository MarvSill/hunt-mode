import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ReplayAsk from '../components/ReplayAsk';
import { nextGame } from '../lib/friends';
import MapView, { type Marker } from '../components/MapView';
import { api, clock, SOURCE_LABELS, STATE_LABELS, type GameState, type MapFeature, type Replay } from '../lib/engine';
import { errorText } from '../lib/supabase';
import { colorFor, nameOf, tagOf } from './common';
import { t as tr, lazy } from '../i18n';
import { formatMinutes } from '../shared/format';

const REASONS: Record<string, string> = lazy({
  zeit_abgelaufen: 'Die Zeit ist abgelaufen.', alle_gefangen: 'Alle Spieler wurden gefangen.', alle_im_ziel_oder_gefangen: 'Alle sind am Fluchtpunkt oder gefangen.',
  letzter_ueberlebender: 'Nur noch eine Person ist frei.', alle_ausgeschieden: 'Alle Spieler sind ausgeschieden.', abgebrochen: 'Das Spiel wurde abgebrochen.',
});

const EVENT_LABELS: Record<string, string> = lazy({
  game_created: 'Spiel erstellt', game_started: 'Spiel gestartet', hunt_begin: 'Jagd beginnt', speedhunt_start: 'Blitzjagd gestartet',
  game_ended: 'Spielende', day_reset: 'Neuer Abschnitt', catch: 'Fang', emergency: 'Notfall', item_used: 'Joker eingesetzt',
  map_saved: 'Karte gespeichert', config_changed: 'Regeln geändert', participant_joined: 'Beigetreten', participant_left: 'Ausgetreten',
  role_assigned: 'Rolle vergeben', paused: 'Unterbrochen', resumed: 'Weiter', emergency_contact_viewed: 'Notfallkontakt angesehen',
  tick_error: 'Fehler der Spiel-Engine', phase: 'Neue Phase',
});

export default function Result({ s, zones }: { s: GameState; zones: MapFeature[] }) {
  const r = s.game.result;
  const [replay, setReplay] = useState<Replay | null>(null);
  const [t, setT] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [replayAsk, setReplayAsk] = useState(false);
  /** Ping für Ping durchgehen: Nummer des gezeigten Pings (−1 = freie Zeit über den Regler). */
  const [step, setStep] = useState(-1);
  /** Abspielgeschwindigkeit: langsam = genau mitverfolgen, schnell = Überblick. */
  const [speed, setSpeed] = useState<'langsam' | 'mittel' | 'schnell'>('mittel');
  /** Einzelne Personen ausblenden (nur ihre Wege, Punkte und Pings). */
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [full, setFull] = useState(false);
  /** Hat jemand schon das nächste Spiel mit den gleichen Leuten erstellt? Dann direkt hin. */
  const [next, setNext] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    const check = () => void nextGame(s.game.id).then((l) => setNext(l[0] ?? null), () => undefined);
    check();
    const timer = setInterval(check, 10000);
    return () => clearInterval(timer);
  }, [s.game.id]);

  useEffect(() => {
    api.replay(s.game.id).then((x) => {
      setReplay(x);
      setT(new Date(x.start ?? x.end).getTime() / 1000);
    }, (e) => setErr(errorText(e)));
  }, [s.game.id]);

  const start = replay?.start ? new Date(replay.start).getTime() / 1000 : 0;
  const end = replay ? new Date(replay.end).getTime() / 1000 : 0;

  useEffect(() => {
    if (!playing) return;
    const i = setInterval(() => setT((x) => {
      // Je 0,1 s: langsam 5 s Spielzeit (jeder Punkt der Aufzeichnung), mittel etwa 1 min, schnell das ganze Spiel in ~12 s.
      const stepS = speed === 'langsam' ? 5 : speed === 'mittel' ? Math.max(20, (end - start) / 600) : Math.max(60, (end - start) / 120);
      const n = x + stepS;
      if (n >= end) { setPlaying(false); return end; }
      return n;
    }), 100);
    return () => clearInterval(i);
  }, [playing, start, end, speed]);

  // Alle Pings in zeitlicher Reihenfolge, je Spieler nummeriert (A1, A2 …).
  const steps = useMemo(() => {
    if (!replay) return [];
    const count = new Map<string, number>();
    return [...replay.pings].sort((a, b) => a.at.localeCompare(b.at)).map((p) => {
      const n = (count.get(p.participant_id) ?? 0) + 1;
      count.set(p.participant_id, n);
      return { ...p, nr: `${tagOf(s, p.participant_id) ?? ''}${n}`, t: new Date(p.at).getTime() / 1000 };
    });
  }, [replay, s]);

  function goStep(i: number) {
    if (!steps.length) return;
    const k = Math.max(0, Math.min(steps.length - 1, i));
    setPlaying(false);
    setStep(k);
    setT(steps[k].t);
  }
  /** Nächster Ping ab der aktuellen Zeit (auch nach dem Ziehen am Regler). */
  function nextFromTime(dir: 1 | -1) {
    if (step >= 0) return goStep(step + dir);
    const i = dir > 0 ? steps.findIndex((p) => p.t > t) : steps.map((p) => p.t < t).lastIndexOf(true);
    goStep(i < 0 ? (dir > 0 ? steps.length - 1 : 0) : i);
  }

  const { markers, lines } = useMemo(() => {
    const markers: Marker[] = [];
    const lines: { id: string; points: [number, number][]; color: string }[] = [];
    if (!replay) return { markers, lines };
    for (const [pid, pts] of Object.entries(replay.tracks)) {
      if (hidden.has(pid)) continue;
      const upto = pts.filter((p) => p[0] <= t);
      if (!upto.length) continue;
      const color = colorFor(s, pid);
      // Der ganze Weg bis zum gewählten Zeitpunkt (alle 5 s ein Punkt), nicht nur die Pings.
      lines.push({ id: pid, color, points: upto.map((p) => [p[1], p[2]]) });
      const last = upto[upto.length - 1];
      const p = s.participants.find((x) => x.id === pid);
      markers.push({ id: pid, lat: last[1], lng: last[2], color, label: p?.tag ?? p?.name ?? '?', text: p?.tag ?? undefined, kind: p?.role === 'spieler' ? 'player' : 'hunter' });
    }
    steps.forEach((pg, i) => {
      if (hidden.has(pg.participant_id)) return;
      const current = step === i;
      if (!(pg.t <= t && pg.t > t - 3600) && !current) return;
      markers.push({
        id: `p${i}`, lat: pg.lat, lng: pg.lng, color: pg.is_fake ? '#8b949e' : colorFor(s, pg.participant_id), text: pg.nr,
        label: `${tr('Ping {0}', { 0: pg.nr })} · ${nameOf(s, pg.participant_id)} · ${SOURCE_LABELS[pg.source] ?? pg.source} · ${clock(pg.at, s.game.timezone)}${pg.is_fake ? tr(' (Fake)') : ''}`,
        kind: 'ping', opacity: current ? 1 : 0.7, ring: current ? '#ffd60a' : pg.source === 'speedhunt' ? '#ff3b30' : undefined,
      });
    });
    return { markers, lines };
  }, [replay, t, s, steps, step, hidden]);

  const players = s.participants.filter((p) => p.role === 'spieler' || p.state === 'gefangen');
  const people = s.participants.filter((p) => p.role === 'spieler' || p.role === 'hunter');
  // Zurückgelegte Strecke je Person aus der Aufzeichnung (Sprünge über 15 m/s gelten als GPS-Fehler und zählen nicht).
  const distance = useMemo(() => {
    const out = new Map<string, number>();
    if (!replay) return out;
    for (const [pid, pts] of Object.entries(replay.tracks)) {
      let m = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = distM(pts[i - 1][1], pts[i - 1][2], pts[i][1], pts[i][2]);
        const dt = Math.max(1, pts[i][0] - pts[i - 1][0]);
        if (d / dt <= 15) m += d;
      }
      out.set(pid, m);
    }
    return out;
  }, [replay]);
  const km = (pid: string) => (distance.has(pid) ? `${(distance.get(pid)! / 1000).toFixed(1)} km` : null);

  // Steuerung der Wiederholung (unter der Karte, im Vollbild auf der Karte).
  const controls = replay && (
    <div className={`stack replay-ctl${full ? ' on-map' : ''}`}>
      <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
        <button className="small" onClick={() => { setStep(-1); if (t >= end) setT(start); setPlaying(!playing); }}>{playing ? '⏸' : '▶'}</button>
        <input type="range" min={start} max={end} value={t} onChange={(e) => { setStep(-1); setT(+e.target.value); }} style={{ flex: 1, minWidth: 0 }} aria-label={tr('Zeit')} />
        <span className="small mono">{clock(new Date(t * 1000).toISOString(), s.game.timezone)}</span>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {(['langsam', 'mittel', 'schnell'] as const).map((v) => (
          <button key={v} type="button" className={`chip${speed === v ? ' on' : ''}`} onClick={() => setSpeed(v)}>
            {v === 'langsam' ? `🐢 ${tr('Langsam')}` : v === 'mittel' ? `🚶 ${tr('Mittel')}` : `🚀 ${tr('Schnell')}`}
          </button>
        ))}
        {steps.length > 0 && <>
          <button className="small" onClick={() => nextFromTime(-1)} disabled={step === 0} aria-label={tr('Vorheriger Ping')}>◀ Ping</button>
          <button className="small" onClick={() => nextFromTime(1)} disabled={step === steps.length - 1} aria-label={tr('Nächster Ping')}>Ping ▶</button>
        </>}
      </div>
      {step >= 0 && steps[step] && (
        <div className="small"><strong>{tr('Ping {0}', { 0: steps[step].nr })}</strong> · {SOURCE_LABELS[steps[step].source] ?? steps[step].source} · {clock(steps[step].at, s.game.timezone)} · {step + 1}/{steps.length}</div>
      )}
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {people.map((p) => {
          const off = hidden.has(p.id);
          return (
            <button key={p.id} type="button" className={`chip${off ? '' : ' on'}`} style={off ? undefined : { background: colorFor(s, p.id), borderColor: colorFor(s, p.id) }}
              aria-pressed={!off} onClick={() => { const n = new Set(hidden); if (off) n.delete(p.id); else n.add(p.id); setHidden(n); }}>
              {p.tag ?? p.name}
            </button>
          );
        })}
        {hidden.size > 0 && <button type="button" className="chip" onClick={() => setHidden(new Set())}>{tr('Alle')}</button>}
      </div>
    </div>
  );
  const winners = new Set(r?.winners ?? []);

  return (
    <div className="stack">
      <div className="card stack" style={{ textAlign: 'center' }}>
        <div className="brand">{tr('Spielende')}</div>
        <h1 style={{ margin: 0 }}>{r?.reason === 'abgebrochen' ? tr('Spiel abgebrochen: keiner hat gewonnen')
          : winners.size ? tr('Sieger: {0}', { 0: [...winners].map((w) => { const tag = tagOf(s, w); return tag ? `${nameOf(s, w)} (${tag})` : nameOf(s, w); }).join(', ') }) : tr('Die Hunter gewinnen')}</h1>
        <div className="muted">{REASONS[r?.reason ?? ''] ?? ''}</div>
        {r && <div className="small">{[formatMinutes(Math.round(Number(r.hours) * 60)), r.catches === 1 ? tr('1 Fang') : tr('{0} Fänge', { 0: r.catches }), r.speedhunts === 1 ? tr('1 Blitzjagd') : tr('{0} Blitzjagden', { 0: r.speedhunts }), r.pings === 1 ? tr('1 Ping') : tr('{0} Pings', { 0: r.pings })].join(' · ')}</div>}
        {next ? (
          <Link to={`/spiel/${next.id}`} className="button primary block big">▶ {tr('Nächstes Spiel „{0}“: zur Lobby', { 0: next.name })}</Link>
        ) : (
          <button type="button" className="primary" style={{ alignSelf: 'center' }} onClick={() => setReplayAsk(true)}>🔁 {tr('Nochmal spielen')}</button>
        )}
        {replayAsk && <ReplayAsk gameId={s.game.id} name={s.game.name} onClose={() => setReplayAsk(false)} />}
      </div>
      <div className="card">
        <ul className="list">
          {players.map((p) => (
            <li key={p.id}>
              <span className="dot" style={{ background: colorFor(s, p.id) }} />
              <span className="spacer">{p.tag ? <span className="tag">{p.tag}</span> : p.name}{km(p.id) && <span className="muted small"> 👣 {km(p.id)}</span>}</span>
              <span className={`badge${winners.has(p.id) ? ' green' : ''}`}>{winners.has(p.id) ? tr('Sieg') : r?.reason === 'abgebrochen' && ['aktiv', 'ausserhalb', 'notfall'].includes(p.state) ? tr('Abgebrochen') : STATE_LABELS[p.state] ?? p.state}</span>
              {r?.mode === 'punkte' && <span className="badge">{r.scores[p.id] ?? 0} P</span>}
            </li>
          ))}
          {s.participants.filter((p) => p.role === 'hunter').map((p) => (
            <li key={p.id}><span className="dot" style={{ background: '#f85149' }} /><span className="spacer">{p.tag ? <span className="tag hunter">{p.tag}</span> : p.name}{km(p.id) && <span className="muted small"> 👣 {km(p.id)}</span>}</span></li>
          ))}
        </ul>
      </div>
      <h2>{tr('Wiederholung')}</h2>
      <div className="muted small" style={{ marginTop: -6, marginBottom: 8 }}>{tr('Die Linien zeigen den genauen Weg jeder Person (aufgezeichnet, solange der Standort gesendet wurde). Die Kästchen sind die Pings. Tippe Personen an, um sie aus- oder einzublenden.')}</div>
      {err && <div className="notice error">{err}</div>}
      {replay && <KeepCard gameId={s.game.id} replay={replay} onChange={(keep) => setReplay({ ...replay, keep_forever: keep })} />}
      {replay && (
        <>
          <MapView zones={zones} markers={markers} lines={lines} fitKey="replay" height="50dvh" onFullscreen={setFull}>{full ? controls : null}</MapView>
          {!full && controls}
          <details className="card">
            <summary>{tr('Ereignisse (')}{replay.events.length})</summary>
            <ul className="list small">
              {replay.events.map((e, i) => <li key={i}>{clock(e.at, s.game.timezone)} · {EVENT_LABELS[e.type] ?? e.type.replace(/_/g, ' ')}</li>)}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

/** Wiederholung behalten: sonst werden die Wege 30 Tage nach Spielende gelöscht. Jeder Teilnehmende kann es für dieses Spiel umschalten. */
function KeepCard({ gameId, replay, onChange }: { gameId: string; replay: Replay; onChange: (keep: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const keep = !!replay.keep_forever;
  const endedAt = replay.ended_at ? new Date(replay.ended_at).getTime() : null;
  const purgeAt = endedAt ? endedAt + 30 * 86400000 : null;
  const old = purgeAt !== null && Date.now() > purgeAt;
  const gone = !keep && old;
  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      onChange(await api.keepGame(gameId, !keep));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`notice stack ${keep ? 'success' : ''}`}>
      <strong>{keep ? `⭐ ${tr('Dieses Spiel wird für immer behalten')}` : gone ? tr('Die Wege wurden 30 Tage nach Spielende gelöscht') : tr('Die Wege werden am {0} gelöscht', { 0: new Date(purgeAt ?? Date.now()).toLocaleDateString() })}</strong>
      <span className="small">{keep ? tr('Die Wiederholung bleibt erhalten, bis das Spiel gelöscht wird.') : tr('Nach 30 Tagen werden die aufgezeichneten Wege gelöscht, damit der Speicher reicht. Bei besonders guten Spielen: für immer behalten.')}</span>
      {!old && <button type="button" className={keep ? 'small' : 'small primary'} style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={toggle}>{keep ? tr('Nicht mehr behalten') : `⭐ ${tr('Für immer behalten')}`}</button>}
      {err && <span className="small red">{err}</span>}
    </div>
  );
}

/** Abstand zweier Punkte in Metern. */
function distM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000, r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
