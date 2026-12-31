import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView, { type Marker } from '../components/MapView';
import Icon from '../components/Icon';
import type { MapFeature } from '../lib/engine';
import { circleWithArea } from '../lib/geo';
import { t } from '../i18n';

/**
 * Probespiel als Simulation: der Computer spielt ein ganzes Spiel (2 Spieler, 3 Hunter, rundes Spielfeld).
 * Man kann anhalten, vor- und zurückspulen, zum nächsten Ereignis springen und die Ansicht wechseln
 * (Spieler, Hunter, Zuschauer). Bei jedem wichtigen Moment hält es an und erklärt, was passiert.
 * Alles läuft nur auf dem Handy, nichts geht an den Server.
 */

type View = 'spieler' | 'hunter' | 'zuschauer';
type Who = 'A' | 'B' | 'H1' | 'H2' | 'H3';

const C: [number, number] = [47.3769, 8.5417]; // Mitte = Startpunkt
const R = 1100; // Radius des Spielfelds in m
const TOTAL = 100; // Spielminuten der Simulation
const HEAD = 10; // Vorsprung
const EXIT_OPEN = 90; // Ende der Spielzeit = Fluchtpunkt offen
const COLORS: Record<Who, string> = { A: '#2ea043', B: '#1f6feb', H1: '#ff4d57', H2: '#ff4d57', H3: '#ff4d57' };

/** Punkt in Metern nach Osten (x) und Norden (y) von der Mitte. */
function at(x: number, y: number): [number, number] {
  return [C[0] + y / 111320, C[1] + x / (111320 * Math.cos((C[0] * Math.PI) / 180))];
}
const polar = (deg: number, m: number) => at(Math.sin((deg * Math.PI) / 180) * m, Math.cos((deg * Math.PI) / 180) * m);

const EXITS = [polar(60, 700), polar(150, 700), polar(240, 700), polar(330, 700)];
const EXIT = EXITS[0];

/** Wege: [Spielminute, Ort]. Dazwischen wird gleichmässig gegangen. */
const PATHS: Record<Who, [number, [number, number]][]> = {
  A: [[0, C], [10, polar(300, 600)], [20, polar(275, 760)], [35, polar(235, 620)], [45, polar(200, 520)], [TOTAL, polar(200, 520)]],
  B: [[0, C], [10, polar(40, 600)], [25, polar(85, 820)], [50, polar(10, 720)], [80, polar(40, 640)], [95, EXIT], [TOTAL, EXIT]],
  H1: [[0, C], [HEAD, C], [20, polar(280, 320)], [35, polar(240, 470)], [45, polar(203, 515)], [60, polar(120, 120)], [95, polar(60, 560)], [TOTAL, polar(60, 600)]],
  H2: [[0, C], [HEAD, C], [25, polar(80, 480)], [50, polar(15, 460)], [80, polar(45, 420)], [95, polar(65, 520)], [TOTAL, polar(62, 560)]],
  H3: [[0, C], [HEAD, C], [30, polar(170, 320)], [60, polar(350, 300)], [90, polar(80, 320)], [TOTAL, polar(75, 380)]],
};
function posOf(who: Who, m: number): [number, number] {
  const p = PATHS[who];
  for (let k = 1; k < p.length; k++) {
    const [t1, a] = p[k - 1];
    const [t2, b] = p[k];
    if (m <= t2) {
      const f = t2 === t1 ? 1 : Math.max(0, (m - t1) / (t2 - t1));
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
  }
  return p[p.length - 1][1];
}

/** Pings: beim Jagdbeginn und danach alle 10 min; B ist mit dem Joker 27–37 geschützt, A ab 45 gefangen. Blitzjagd auf A: 35, 37, 39. */
const PINGS: { who: Who; m: number; blitz?: boolean }[] = [
  { who: 'A', m: 10 }, { who: 'B', m: 10 }, { who: 'A', m: 20 }, { who: 'B', m: 20 }, { who: 'A', m: 30 },
  { who: 'A', m: 35, blitz: true }, { who: 'A', m: 37, blitz: true }, { who: 'A', m: 39, blitz: true },
  { who: 'A', m: 40 }, { who: 'B', m: 40 }, { who: 'B', m: 50 }, { who: 'B', m: 60 }, { who: 'B', m: 70 }, { who: 'B', m: 80 },
].map((p) => ({ ...p, who: p.who as Who }));

interface Ev { m: number; key: string; title: string; text: Record<View, string> }
const same = (s: string): Record<View, string> => ({ spieler: s, hunter: s, zuschauer: s });

function events(): Ev[] {
  return [
    { m: 0, key: 'start', title: t('Alle am Startpunkt'), text: {
      spieler: t('Du bist Spieler A. Alle stehen am Startpunkt in der Mitte des runden Spielfelds. Gleich läuft der Vorsprung: Dann rennst du los und versteckst dich.'),
      hunter: t('Du bist Hunter H1, zusammen mit H2 und H3. Alle stehen am Startpunkt. Während des Vorsprungs wartet ihr hier, die Spieler laufen los.'),
      zuschauer: t('Als Zuschauer siehst du alle live: die Spieler A und B (grün, blau) und die Hunter H1, H2, H3 (rot). Der grüne Kreis ist das Spielfeld.') } },
    { m: 1, key: 'vorsprung', title: t('Vorsprung: 10 Minuten'), text: {
      spieler: t('Lauf weg und such dir ein Versteck. Die Hunter sehen dich jetzt nicht. Bleib im Spielfeld: Wer es verlässt, ist sofort live sichtbar.'),
      hunter: t('Ihr wartet am Startpunkt, bis der Vorsprung vorbei ist. Nutzt die Zeit im Hunter-Chat für einen Plan.'),
      zuschauer: t('Die Spieler laufen los, die Hunter warten am Startpunkt.') } },
    { m: HEAD, key: 'jagd', title: t('Die Jagd beginnt'), text: {
      spieler: t('Jetzt dürfen die Hunter los. Gleichzeitig kommt der erste Ping.'),
      hunter: t('Los gehts! Gleichzeitig kommt der erste Ping: Jetzt seht ihr, wo die Spieler sind.'),
      zuschauer: t('Die Hunter laufen los und verteilen sich im Spielfeld.') } },
    { m: 10.01, key: 'ping', title: t('Ping'), text: {
      spieler: t('Dein Handy klingelt: Die Hunter sehen jetzt, wo du gerade bist (A1). Nur diesen einen Moment, nicht live. Danach weiterlaufen! Den Ping von B siehst du auch.'),
      hunter: t('Ping! Ihr seht, wo A und B gerade sind (A1, B1). Das ist nicht live: bis ihr dort seid, sind sie weg. Der neueste Ping ist gelb umrandet.'),
      zuschauer: t('Alle 10 Minuten gibt es einen Ping: Die Hunter sehen den Standort jedes Spielers in diesem Moment.') } },
    { m: 27, key: 'joker', title: t('Joker: Regeneration'), text: {
      spieler: t('B setzt den Joker „Regeneration“ ein: 10 Minuten lang wird B nicht gepingt, und keine Blitzjagd auf B ist möglich. Fangen geht aber weiterhin. Jeden Joker hat man höchstens einmal.'),
      hunter: t('B hat einen Joker eingesetzt. Beim nächsten Ping fehlt B. Das seht ihr in den Meldungen.'),
      zuschauer: t('B setzt „Regeneration“ ein und ist 10 Minuten vor Pings geschützt.') } },
    { m: 35, key: 'blitz', title: t('Blitzjagd auf A'), text: {
      spieler: t('Eine Blitzjagd auf dich: Die Hunter sehen dich sofort und dürfen noch 2 Mal nachfragen, wo du bist. Diese Pings siehst du auch (rot umrandet), die anderen Spieler nicht. Jetzt schnell weg!'),
      hunter: t('H1 startet eine Blitzjagd auf A: A wird sofort geortet, dann noch 2 Mal per Tippen auf die Karte. Zeitlimit: 2 × Ping-Abstand. So kommt ihr nah heran.'),
      zuschauer: t('Die Hunter starten eine Blitzjagd: A wird mehrmals kurz hintereinander geortet.') } },
    { m: 45, key: 'fang', title: t('Fang!'), text: {
      spieler: t('H1 hat dich berührt und „Fang melden“ gedrückt. Bei dir erscheint sofort: „Wurdest du gefangen?“ Du tippst „Ja, gefangen“. Lehnst du ab, gilt der Fang nicht; ohne Antwort entscheidet der GPS-Abstand.'),
      hunter: t('H1 erwischt A, tippt „Fang melden“ und wählt A. A bestätigt auf dem eigenen Handy, dann ist A gefangen. Kein Code, kein QR.'),
      zuschauer: t('H1 fängt A. A bestätigt den Fang auf dem Handy.') } },
    { m: 80, key: 'exitreveal', title: t('Fluchtpunkt bekannt'), text: {
      spieler: t('Der Fluchtpunkt wird bekannt gegeben, nur für die Spieler. Er öffnet mit dem Ende der Spielzeit. Wer dann hineinkommt, ohne gefangen zu werden, gewinnt.'),
      hunter: t('Die Spieler kennen jetzt den Fluchtpunkt, ihr nicht. Achtet auf die Richtung der letzten Pings!'),
      zuschauer: t('Die App wählt einen der 4 möglichen Fluchtpunkte und zeigt ihn nur den Spielern.') } },
    { m: EXIT_OPEN, key: 'exitopen', title: t('Spielzeit vorbei: Fluchtpunkt offen'), text: same(t('Die Spielzeit ist um, jetzt ist der Fluchtpunkt offen. Das Spiel läuft weiter, bis alle angekommen oder gefangen sind, höchstens die eingestellte Zeit.')) },
    { m: 95, key: 'arrive', title: t('B ist am Fluchtpunkt'), text: same(t('B erreicht den Fluchtpunkt, ohne gefangen zu werden, und gewinnt.')) },
    { m: TOTAL, key: 'ende', title: t('Spielende'), text: same(t('Fertig! Danach sieht jeder die Wiederholung mit allen Wegen. Jetzt kennst du das Spiel.')) },
  ];
}

const SPEEDS = [10, 60, 300]; // Spielsekunden pro echter Sekunde

export default function SimulationPage() {
  const navigate = useNavigate();
  const EVS = useMemo(events, []);
  const [view, setView] = useState<View | null>(null);
  const [m, setM] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  const [tip, setTip] = useState<Ev | null>(null);
  const [stopAtEvents, setStopAtEvents] = useState(true);
  const last = useRef(0);
  const mRef = useRef(0);
  mRef.current = m;

  // Uhr: 10 Mal pro Sekunde weiter; beim nächsten Ereignis anhalten und erklären.
  useEffect(() => {
    if (!playing || !view) return;
    last.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = ((now - last.current) / 1000) * speed / 60; // Spielminuten
      last.current = now;
      const from = mRef.current;
      let to = Math.min(TOTAL, from + dt);
      const ev = stopAtEvents ? EVS.find((e) => e.m > from && e.m <= to) : undefined;
      if (ev) to = ev.m;
      setM(to);
      if (ev) { setPlaying(false); setTip(ev); }
      else if (to >= TOTAL) setPlaying(false);
    }, 100);
    return () => clearInterval(id);
  }, [playing, speed, view, stopAtEvents, EVS]);

  const jump = (to: number) => { setPlaying(false); setTip(EVS.find((e) => Math.abs(e.m - to) < 0.01) ?? null); setM(to); };
  const nextEv = () => { const e = EVS.find((x) => x.m > m + 0.01); if (e) jump(e.m); };
  const prevEv = () => { const list = EVS.filter((x) => x.m < m - 0.01); jump(list.length ? list[list.length - 1].m : 0); };
  const start = (v: View) => { setView(v); setM(0); setTip(EVS[0]); setPlaying(false); };

  const caughtA = m >= 45;
  const jokerB = m >= 27 && m < 37;
  const exitKnown = m >= 80;
  const blitzOn = m >= 35 && m < 40;

  const zones = useMemo<MapFeature[]>(() => {
    const field = circleWithArea([C[1], C[0]], (Math.PI * R * R) / 1e6);
    const list: MapFeature[] = [{ type: 'Feature', geometry: field.geometry, properties: { kind: 'spielfeld', name: t('Spielfeld') } }];
    if (m < HEAD + 2) list.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [C[1], C[0]] }, properties: { kind: 'treffpunkt', name: t('Startpunkt'), radius_m: 30 } });
    const exits = view === 'zuschauer' ? (exitKnown ? [EXIT] : EXITS) : view === 'spieler' && exitKnown ? [EXIT] : [];
    for (const e of exits) list.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [e[1], e[0]] }, properties: { kind: 'exit', name: t('Fluchtpunkt'), radius_m: 60 } });
    return list;
  }, [view, exitKnown, m < HEAD + 2]); // eslint-disable-line react-hooks/exhaustive-deps

  const mm = Math.round(m * 20) / 20;
  const markers = useMemo<Marker[]>(() => {
    if (!view) return [];
    const list: Marker[] = [];
    const seenPings = PINGS.filter((p) => p.m <= mm && (view !== 'spieler' || !p.blitz || p.who === 'A'));
    const byWho = new Map<Who, typeof PINGS>();
    for (const p of seenPings) byWho.set(p.who, [...(byWho.get(p.who) ?? []), p]);
    for (const [who, ps] of byWho) {
      ps.forEach((p, k) => {
        const [lat, lng] = posOf(who, p.m);
        const isLast = k === ps.length - 1;
        list.push({ id: `p${who}${k}`, lat, lng, color: COLORS[who], kind: 'ping', text: `${who}${k + 1}`, label: t('Ping {0}', { 0: `${who}${k + 1}` }),
          opacity: isLast ? 1 : 0.55, ring: isLast ? '#ffd60a' : p.blitz ? '#ff3b30' : undefined });
      });
    }
    const live: Who[] = view === 'zuschauer' ? ['A', 'B', 'H1', 'H2', 'H3'] : view === 'hunter' ? ['H1', 'H2', 'H3'] : ['A'];
    for (const w of live) {
      const [lat, lng] = posOf(w, mm);
      const me = (view === 'spieler' && w === 'A') || (view === 'hunter' && w === 'H1');
      list.push({ id: `l${w}`, lat, lng, color: me ? '#ff3b30' : COLORS[w], kind: me ? 'me' : w.startsWith('H') ? 'hunter' : 'player', text: w, label: me ? t('Du') : w,
        opacity: w === 'A' && caughtA && view === 'zuschauer' ? 0.5 : 1 });
    }
    return list;
  }, [view, mm, caughtA]);

  const lines = useMemo(() => {
    if (view !== 'zuschauer') return [];
    return (['A', 'B', 'H1', 'H2', 'H3'] as Who[]).map((w) => {
      const pts: [number, number][] = [];
      for (let k = 0; k <= mm; k += 1) pts.push(posOf(w, k));
      pts.push(posOf(w, mm));
      return { id: `t${w}`, points: pts, color: COLORS[w] };
    });
  }, [view, Math.floor(mm)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) {
    const roles: [View, string, string, string, string][] = [
      ['spieler', 'A', '#2ea043', t('Spieler'), t('Verstecken, Pings, Joker, Fluchtpunkt')],
      ['hunter', 'H1', '#ff4d57', t('Hunter'), t('Pings lesen, Blitzjagd, Fangen')],
      ['zuschauer', '', '#94a1b2', t('Zuschauer'), t('Alles sehen: alle Wege, alle Rollen')],
    ];
    return (
      <div className="app">
        <div className="topbar wiz-top">
          <button type="button" className="iconbtn" aria-label={t('Zurück')} onClick={() => navigate(-1)}><Icon name="back" /></button>
          <h1>{t('Probespiel ansehen')}</h1>
          <span style={{ width: 48 }} />
        </div>
        <h2 className="wiz-q">{t('Schau zu, wie ein Spiel abläuft')}</h2>
        <p className="wiz-s">{t('Der Computer spielt ein ganzes Spiel mit 2 Spielern und 3 Huntern in einem runden Spielfeld. Du kannst anhalten, vorspulen und die Ansicht wechseln. Jeder wichtige Moment wird erklärt. Dauert etwa 3 Minuten.')}</p>
        <div className="section-title">{t('Zuschauen als')}</div>
        <div className="wiz-opts">
          {roles.map(([v, l, col, title, sub]) => (
            <button key={v} type="button" className="wiz-opt" onClick={() => start(v)}>
              <span className="av" style={{ width: 46, height: 46, fontSize: 16, color: col, background: `${col}22`, borderColor: `${col}66` }}>{l || <Icon name="eye" size={20} />}</span>
              <span className="spacer"><span className="t">{title}</span><span className="s">{sub}</span></span>
              <Icon name="play" />
            </button>
          ))}
        </div>
        <p className="muted small" style={{ margin: '12px 4px' }}>{t('Du kannst die Ansicht jederzeit wechseln. Es werden keine echten Standorte verwendet.')}</p>
      </div>
    );
  }

  const nextPing = [10, 20, 30, 40, 50, 60, 70, 80].find((x) => x > m + 0.02);
  const head = m < HEAD ? t('Jagd in {0}', { 0: clockText(HEAD - m) }) : m < EXIT_OPEN ? t('Ende in {0}', { 0: clockText(EXIT_OPEN - m) }) : m < TOTAL ? t('Fluchtpunkt noch {0} offen', { 0: clockText(TOTAL - m) }) : t('Spiel beendet');
  const me = view === 'spieler' ? 'A' : view === 'hunter' ? 'H1' : null;
  const status = view === 'spieler'
    ? (caughtA ? t('Gefangen') : m < HEAD ? t('Vorsprung') : blitzOn ? t('Blitzjagd auf dich!') : t('Aktiv'))
    : view === 'hunter' ? (m < HEAD ? t('Warten am Startpunkt') : blitzOn ? t('Blitzjagd auf A läuft') : t('{0} von 2 Spielern frei', { 0: caughtA ? (m >= 95 ? 0 : 1) : 2 }))
    : t('{0} von 2 Spielern frei', { 0: caughtA ? (m >= 95 ? 0 : 1) : 2 });

  return (
    <div className="app wide play sim">
      <div className="sim-roles" role="tablist">
        {(['spieler', 'hunter', 'zuschauer'] as View[]).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
            {v === 'spieler' ? t('Spieler A') : v === 'hunter' ? t('Hunter H1') : t('Zuschauer')}
          </button>
        ))}
        <button type="button" className="iconbtn" aria-label={t('Schliessen')} onClick={() => navigate(-1)}><Icon name="x" size={18} /></button>
      </div>
      <div className="sim-head">
        <span className="av" style={{ width: 36, height: 36, fontSize: 13, color: me ? COLORS[me] : '#94a1b2', background: `${me ? COLORS[me] : '#94a1b2'}22`, borderColor: `${me ? COLORS[me] : '#94a1b2'}66` }}>{me ?? <Icon name="eye" size={16} />}</span>
        <div className="spacer"><div className={`play-role ${view}`}>{view === 'spieler' ? t('Spieler') : view === 'hunter' ? t('Hunter') : t('Zuschauer')}</div><div className="small">{status}</div></div>
        <span className="play-time">{head}</span>
      </div>
      <div className="sim-chips">
        {nextPing && m >= HEAD && <span className="chip">{t('Ping in {0}', { 0: clockText(nextPing - m) })}</span>}
        {jokerB && view !== 'hunter' && <span className="chip" style={{ color: '#34d399' }}>{t('B geschützt (Joker)')}</span>}
        {blitzOn && view !== 'spieler' && <span className="chip" style={{ color: '#c084fc' }}>{t('Blitzjagd auf A')}</span>}
        {exitKnown && view !== 'hunter' && <span className="chip" style={{ color: '#34d399' }}>{m < EXIT_OPEN ? t('Fluchtpunkt öffnet in {0}', { 0: clockText(EXIT_OPEN - m) }) : t('Fluchtpunkt offen')}</span>}
      </div>
      <div className="sim-map">
        <MapView zones={zones} markers={markers} lines={lines} fitKey="sim" height="36dvh" />
        {view === 'spieler' && m >= 45 && m < 47 && (
          <div className="sim-tip" style={{ top: 'auto', bottom: 12 }}><strong>{t('Wurdest du gefangen?')}</strong><div className="small">{t('H1 meldet: Du bist gefangen.')}</div><div className="row" style={{ marginTop: 8 }}><span className="chip">{t('Nein, stimmt nicht')}</span><span className="chip on">{t('Ja, gefangen')}</span></div></div>
        )}
      </div>

        {tip && (
          <div className="sim-tip sim-note" role="status">
            <span className="k">{tip.title}</span>
            <div>{tip.text[view]}</div>
            <div className="row" style={{ marginTop: 10 }}>
              {tip.key !== 'ende'
                ? <button type="button" className="primary small" onClick={() => { setTip(null); setPlaying(true); }}>{t('Weiter')} <Icon name="play" size={14} /></button>
                : <button type="button" className="primary small" onClick={() => navigate('/neu')}>{t('Eigenes Spiel erstellen')}</button>}
              <button type="button" className="ghost small" onClick={() => setTip(null)}>{t('Schliessen')}</button>
            </div>
          </div>
        )}
      <div className="sim-bar">
        <div className="sim-tl">
          <input type="range" min={0} max={TOTAL} step={0.1} value={m} aria-label={t('Spielzeit')}
            onChange={(e) => { setPlaying(false); setTip(null); setM(+e.target.value); }} />
          <div className="sim-evs" aria-hidden="true">
            {EVS.filter((e) => e.m > 0 && e.m < TOTAL).map((e) => <i key={e.key} style={{ left: `${(e.m / TOTAL) * 100}%` }} className={`ev-${e.key}`} />)}
          </div>
        </div>
        <div className="sim-ctl">
          <button type="button" className="iconbtn" aria-label={t('Voriges Ereignis')} onClick={prevEv}><Icon name="back" size={18} /></button>
          <button type="button" className="iconbtn p sim-play" aria-label={playing ? t('Anhalten') : t('Abspielen')}
            onClick={() => { if (m >= TOTAL) { jump(0); return; } setTip(null); setPlaying((x) => !x); }}>
            <Icon name={playing ? 'pause' : 'play'} size={22} />
          </button>
          <button type="button" className="iconbtn" aria-label={t('Nächstes Ereignis')} onClick={nextEv}><Icon name="ff" size={18} /></button>
          <span className="small muted sim-clock">{clockText(m)}</span>
          <div className="sim-speed">
            {SPEEDS.map((s) => <button key={s} type="button" className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </div>
        <label className="check small" style={{ minHeight: 0, padding: 0 }}>
          <input type="checkbox" checked={stopAtEvents} onChange={(e) => setStopAtEvents(e.target.checked)} /> {t('Bei jedem Ereignis anhalten und erklären')}
        </label>
      </div>
    </div>
  );
}

/** Spielminuten als „1:05:00“ bzw. „42:10“. */
function clockText(min: number) {
  const s = Math.max(0, Math.round(min * 60));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}
