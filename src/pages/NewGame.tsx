import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ConfigEditor from '../components/ConfigEditor';
import Guide, { type GuideStep } from '../components/Guide';
import ExtraRules from '../components/ExtraRules';
import Icon from '../components/Icon';
import IssueList from '../components/IssueList';
import QuickSettings from '../components/QuickSettings';
import { createGame, diffConfig, updateConfig, updateGameSetup } from '../lib/games';
import { replayWithPeople } from '../lib/friends';
import { db, errorText } from '../lib/supabase';
import { gameConfigSchema, parseConfig, type GameConfig } from '../shared/config';
import { useAuth } from '../lib/auth';
import { deleteTemplate, listTemplates, saveTemplate, type Template } from '../lib/games';
import { formatMinutes } from '../shared/format';
import { configFromPreset } from '../shared/presets';
import { validateConfig } from '../shared/validation';
import { fitTimes } from '../shared/timeRules';
import { t, lazy } from '../i18n';
import { Recommend } from '../components/ui';
import { applyAll, recBlitzCount, recDuration, recommendations, recSplit } from '../shared/recommend';

/** Kurze Spiele zuerst: die meisten Gruppen fangen klein an. */
const ORDER = ['schnell_90min', 'stadtabend_3h', 'wochenende_24h'];
/** Schnellwahl der Spielzeit; jede andere Zeit mit − / +. */
const QUICK_TIMES = [30, 60, 90, 120, 180, 240, 360, 1440];

function presetConfig(id: string): GameConfig {
  const c = configFromPreset(id);
  c.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || c.game.timezone;
  return c;
}

/** Helfer beim Erstellen: geht jeden Punkt einzeln durch. Öffnet sich beim allerersten Spiel von selbst, sonst über "?". */
const GUIDE: GuideStep[] = lazy([
  { title: 'Hallo! Ich helfe dir beim Erstellen', text: 'Ich gehe mit dir jeden Punkt durch. Du kannst mich jederzeit schliessen und über "?" oben rechts wieder öffnen.' },
  { target: 'name', title: 'Name', text: 'Gib dem Spiel einen Namen, z. B. den Ort. Den sehen alle, die mitspielen.' },
  { target: 'people', title: 'Wie viele seid ihr?', text: 'Wie viele verstecken sich (Spieler), wie viele jagen (Hunter)? Du kannst es später noch ändern.' },
  { target: 'time', title: 'Wie viel Zeit habt ihr?', text: 'Wähle eine Zeit oder stelle sie mit − und + ein. Alles andere stellt die App passend ein. Du musst danach nichts mehr ändern.' },
  { target: 'summary', title: 'So spielt ihr', text: 'Hier steht in einfachen Sätzen, wie euer Spiel läuft. Alles ist passend eingestellt. Wer will, ändert es unter „Regeln anpassen“.' },
  { target: 'issues', title: 'Prüfung', text: 'Passt etwas nicht zusammen, steht es hier. Rot muss behoben werden, Gelb ist nur ein Hinweis.' },
  { target: 'create', title: 'Weiter zur Karte', text: 'Tippe hier. Danach zeichnest du das Spielfeld und setzt den Startpunkt. Erst dann bekommst du den Code für deine Freunde.' },
]);

/** Datum und Uhrzeit getrennt (das kombinierte Feld ist auf dem Handy zu breit). */
/** ISO-Zeit als Wert für date/time-Felder (Ortszeit). */
function toLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function splitLocal(v: string): [string, string] {
  const [d, tm] = v.split('T');
  return [d ?? '', (tm ?? '').slice(0, 5)];
}

export default function NewGamePage() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [params] = useSearchParams();
  const fromGame = params.get('von');
  /** Zurück von der Karte (Schritt 5): das schon erstellte Spiel weiter bearbeiten statt ein neues zu erstellen. */
  const editGame = params.get('spiel');
  const editBase = useRef<GameConfig | null>(null);
  const [name, setName] = useState('');
  /** Erstellen in kurzen Schritten: 1 Name, 2 Personen, 3 Zeit, 4 So spielt ihr, 5 Karte (eigene Seite). */
  const [step, setStep] = useState(editGame ? 4 : 1);
  /** Zeit selbst gewählt? Sonst schlägt Schritt 3 die passende Zeit vor (30 min pro Spieler). */
  const timeTouched = useRef(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [presetId, setPresetId] = useState('stadtabend_3h');
  const [baseline, setBaseline] = useState(() => presetConfig('stadtabend_3h'));
  const [config, setConfig] = useState(baseline);
  const [startAt, setStartAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [groupId, setGroupId] = useState('');
  // Beim allerersten Erstellen öffnet sich der Helfer von selbst.
  const [guide, setGuide] = useState(() => { try { return !localStorage.getItem('hm-guide-new'); } catch { return false; } });
  const closeGuide = () => { setGuide(false); try { localStorage.setItem('hm-guide-new', '1'); } catch { /* egal */ } };
  const [templates, setTemplates] = useState<Template[]>([]);
  const [origin, setOrigin] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  /** "Nochmal spielen": auch die Karte des früheren Spiels übernehmen. */
  const [copyMap, setCopyMap] = useState(params.get('karte') !== '0');
  /** "Nochmal spielen": alle Leute des früheren Spiels sind sofort wieder dabei. */
  const [samePeople, setSamePeople] = useState(params.get('leute') !== '0');
  /** Hat die Person schon selbst etwas gewählt? Dann die geladenen Grundeinstellungen nicht mehr darüberschreiben. */
  const touched = useRef(false);

  useEffect(() => {
    void db().from('groups').select('id,name').then(({ data }) => setGroups((data ?? []) as { id: string; name: string }[]));
    void listTemplates().then(setTemplates, () => undefined);
  }, []);

  // Grundeinstellungen: die des zuletzt erstellten Spiels. "Nochmal spielen" (?von=…) übernimmt die eines bestimmten Spiels.
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    let q = db().from('games').select('id,name,preset_id,config_json,group_id,start_at');
    const one = editGame ?? fromGame;
    q = one ? q.eq('id', one) : q.eq('host_id', uid).order('created_at', { ascending: false }).limit(1);
    void q.then(({ data }) => {
      const g = (data ?? [])[0] as { id: string; name: string; preset_id: string | null; config_json: unknown; group_id: string | null; start_at: string | null } | undefined;
      if (!g || touched.current) return;
      const cfg = parseConfig(g.config_json);
      cfg.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || cfg.game.timezone;
      if (editGame) {
        // Alles wie gerade eingestellt: Name, Leute, Zeit, Regeln, Startzeit.
        editBase.current = cfg;
        timeTouched.current = true;
        setBaseline(cfg);
        setConfig(cfg);
        setPresetId(g.preset_id || 'eigenes');
        setName(g.name);
        setStartAt(toLocal(g.start_at));
        if (g.group_id) setGroupId(g.group_id);
        return;
      }
      setBaseline(cfg);
      setConfig(cfg);
      setPresetId(g.preset_id && g.preset_id !== 'eigenes' && ORDER.includes(g.preset_id) ? g.preset_id : 'eigenes');
      setOrigin(g.name);
      if (fromGame) {
        setName((n) => n || g.name);
        if (g.group_id) setGroupId(g.group_id);
      }
    });
  }, [session?.user.id, fromGame, editGame]);

  function pickTemplate(tp: Template) {
    touched.current = true;
    const c = parseConfig(tp.config_json);
    c.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || c.game.timezone;
    setPresetId('eigenes');
    setBaseline(c);
    setConfig(c);
    setOrigin(null);
  }

  async function storeTemplate() {
    const label = window.prompt(t('Name für deine Variante:'), name.trim() || t('Meine Variante'));
    if (!label?.trim()) return;
    try {
      await saveTemplate(label.trim().slice(0, 60), result.config);
      setTemplates(await listTemplates());
      setSaveMsg(t('Variante „{0}“ gespeichert. Du findest sie oben bei der Spielart.', { 0: label.trim() }));
    } catch (e) {
      setSaveMsg(errorText(e));
    }
  }

  const result = useMemo(() => validateConfig(config), [config]);
  const problemPaths = useMemo(
    () => new Set(result.issues.filter((i) => i.level !== 'autofix').flatMap((i) => i.paths)),
    [result],
  );
  const changed = useMemo(() => diffConfig(baseline, result.config).length > 0, [baseline, result.config]);


  /**
   * Zeit gewählt: Grundlage ist die Vorlage mit der ähnlichsten Dauer, dazu die Empfehlungen für diese Dauer
   * (Vorsprung, Pings, Blitzjagden, Fluchtpunkt, Joker, Fortbewegung). Spieler und Hunter bleiben, wie eingegeben.
   */
  function setDuration(min: number) {
    touched.current = true;
    setOrigin(null);
    const best = ORDER.reduce((b, id) => {
      const d = (x: string) => Math.abs(Math.log(presetConfig(x).game.duration_minutes / min));
      return d(id) < d(b) ? id : b;
    }, ORDER[0]);
    let next = structuredClone(presetConfig(best));
    next.roles.players_max = config.roles.players_max;
    next.roles.hunters_max = config.roles.hunters_max;
    next.game.duration_minutes = min;
    next.game.day_length_minutes = Math.min(1440, min);
    for (const k of ['time', 'pings', 'blitz', 'exit', 'joker', 'transport'] as const) next = recommendations(next)[k].apply(next);
    const fitted = fitTimes(next).config;
    setPresetId(presetConfig(best).game.duration_minutes === min ? best : 'eigenes');
    setBaseline(fitted);
    setConfig(fitted);
  }

  function setPeople(players: number, hunters: number) {
    touched.current = true;
    const next = structuredClone(config);
    next.roles.players_max = Math.max(1, Math.min(100, players));
    next.roles.hunters_max = Math.max(1, Math.min(50, hunters));
    // So viele Blitzjagden wie Spieler: zieht mit, solange sie nicht selbst geändert wurden.
    if ((config.speedhunt.quota_per_day[0] ?? 0) === recBlitzCount(config.roles.players_max)) next.speedhunt.quota_per_day = [recBlitzCount(next.roles.players_max)];
    setConfig(next);
  }

  function edit(next: GameConfig) {
    const parsed = gameConfigSchema.safeParse(next);
    if (parsed.success) {
      touched.current = true;
      setConfig(parsed.data);
      // Wer etwas verstellt, spielt ein eigenes Spiel: dann ist klar, dass die eigenen Einstellungen gelten.
      setPresetId('eigenes');
      setEditError(null);
    } else {
      setEditError(t('Ungültiger Wert: ') + parsed.error.issues.map((i) => i.path.join('.')).join(', '));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (editGame) {
        await updateConfig(editGame, result.config, diffConfig(editBase.current ?? baseline, result.config));
        await updateGameSetup(editGame, name.trim(), startAt ? new Date(startAt).toISOString() : null);
        if (groupId) {
          const { error: gErr } = await db().rpc('set_game_group', { p_game_id: editGame, p_group_id: groupId });
          if (gErr) throw gErr;
        }
        navigate(`/spiel/${editGame}/karte?neu=1`, { replace: true });
        return;
      }
      const game = await createGame(
        name.trim(),
        presetId === 'eigenes' || changed ? 'eigenes' : presetId,
        result.config,
        startAt ? new Date(startAt).toISOString() : null,
      );
      if (groupId) {
        const { error: gErr } = await db().rpc('set_game_group', { p_game_id: game.id, p_group_id: groupId });
        if (gErr) throw gErr;
      }
      if (fromGame && copyMap) {
        const { error: mErr } = await db().rpc('copy_map', { p_from: fromGame, p_to: game.id });
        if (mErr) throw mErr;
      }
      if (fromGame && samePeople) await replayWithPeople(fromGame, game.id);
      // Schritt 4: zuerst die Karte, erst danach gibt es den Code zum Einladen.
      navigate(`/spiel/${game.id}/karte?neu=1`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const recs = recommendations(result.config);
  const recOk = Object.values(recs).filter((r) => r.matches).length;
  const recAll = Object.keys(recs).length;
  const errors = result.issues.filter((i) => i.level === 'error').length;
  const c = result.config;
  const go = (n: number) => {
    if (n === 3 && step === 2 && !timeTouched.current && !origin) setDuration(recDuration(config.roles.players_max));
    setStep(n);
    window.scrollTo(0, 0);
  };
  const back = () => (step > 1 ? go(step - 1) : navigate('/'));
  /** Die Regeln in einfachen Sätzen (Schritt 3). */
  const joker = c.joker.enabled ? c.joker.types.length : 0;
  const blitz = c.speedhunt.enabled ? (c.speedhunt.quota_per_day[0] ?? 0) : 0;
  const lines: [string, string, ReactNode][] = [
    ['users', '#60a5fa', <>{t('{0} Spieler verstecken sich, {1} Hunter jagen', { 0: c.roles.players_max, 1: c.roles.hunters_max })}</>],
    ['clock', '#f5b83d', <>{t('{0}, Spieler haben {1} Vorsprung', { 0: formatMinutes(c.game.duration_minutes), 1: formatMinutes(c.start.head_start_minutes) })}</>],
    ['pin', '#ff7a45', <>{t('Alle {0} sehen die Hunter, wo ihr seid', { 0: formatMinutes(c.ping.interval_minutes) })}</>],
    ['bolt', '#c084fc', <>{blitz ? t('Hunter haben {0} Blitzjagden', { 0: blitz }) : t('Ohne Blitzjagd')}</>],
    ['joker', '#f472b6', <>{joker ? t('Spieler bekommen {0} Joker', { 0: joker }) : t('Ohne Joker')}</>],
    ['flag', '#34d399', <>{c.exit.enabled ? t('Am Schluss zum Fluchtpunkt rennen') : t('Wer am Ende frei ist, gewinnt')}</>],
  ];

  return (
    <div className="app wiz-page">
      <div className="topbar wiz-top">
        <button type="button" className="iconbtn" aria-label={t('Zurück')} onClick={back}><Icon name="back" /></button>
        <h1>{t('Neues Spiel · {0} von {1}', { 0: step, 1: 5 })}</h1>
        <button type="button" className="iconbtn" aria-label={t('Helfer')} onClick={() => setGuide(true)}><Icon name="help" /></button>
      </div>
      <div className="wiz-prog">{[1, 2, 3, 4, 5].map((k) => <i key={k} className={k < step ? 'ok' : k === step ? 'on' : ''} />)}</div>
      {guide && <Guide steps={GUIDE} onClose={closeGuide} />}

      <form onSubmit={step === 4 ? submit : (e) => { e.preventDefault(); if (step === 1 && name.trim()) go(2); else if (step === 2 || step === 3) go(step + 1); }}>
        {step === 1 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie heisst euer Spiel?')}</h2>
            <p className="wiz-s">{t('Am besten der Ort, z. B. „Zürich Altstadt“. So wissen alle, wo gespielt wird.')}</p>
            <label className="field" data-guide="name">
              <input className="wiz-input" required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('z. B. Zürich Altstadt')} aria-label={t('Name des Spiels')} />
            </label>
            <div className="wiz-foot"><button className="primary block big" disabled={!name.trim()}>{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 2 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie viele seid ihr?')}</h2>
            <p className="wiz-s">{t('Spieler verstecken sich, Hunter jagen sie.')}</p>
            <div className="wiz-opts" data-guide="people">
              <Counter icon="👥" label={t('Zusammen')} sub={t('alle, die mitspielen')} value={c.roles.players_max + c.roles.hunters_max} min={2} max={150}
                onChange={(v) => { const r = recSplit(v); setPeople(r.players, r.hunters); }} />
              <Counter icon="🏃" label={t('Spieler')} sub={t('verstecken sich')} value={c.roles.players_max} min={1} max={100} onChange={(v) => setPeople(v, c.roles.hunters_max)} />
              <Counter icon="🎯" label={t('Hunter')} sub={t('jagen als Team')} value={c.roles.hunters_max} min={1} max={50} onChange={(v) => setPeople(c.roles.players_max, v)} />
            </div>
            <p className="muted small" style={{ margin: '12px 4px 0' }}>{t('Bei „Zusammen“ teilt die App passend auf: bei wenigen Leuten mehr Hunter, ab 6 etwa halb-halb. Spieler und Hunter kannst du danach noch einzeln ändern.')}</p>
            <div className="wiz-foot"><button className="primary block big">{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 3 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie viel Zeit habt ihr?')}</h2>
            <p className="wiz-s">{t('Wie lange gejagt wird, nach dem Vorsprung. Den Rest stellen wir passend ein: Pings, Blitzjagden, Joker.')}</p>
            <div data-guide="time">
              <div className="time-chips">
                {QUICK_TIMES.map((m) => (
                  <button key={m} type="button" className={`wiz-opt time-chip${c.game.duration_minutes === m && !origin ? ' on' : ''}`} aria-pressed={c.game.duration_minutes === m && !origin} onClick={() => { timeTouched.current = true; setDuration(m); }}>
                    {m === 1440 || m < 60 ? formatMinutes(m) : m % 60 ? `${Math.floor(m / 60)}½ h` : `${m / 60} h`}
                  </button>
                ))}
              </div>
              <div className={`wiz-opt own${!QUICK_TIMES.includes(c.game.duration_minutes) && !origin ? ' on' : ''}`}>
                <span className="spacer"><span className="t">{t('Andere Zeit')}</span><span className="s">{t('Mit − und + selbst einstellen')}</span></span>
                <span className="own-dur">
                  <button type="button" className="iconbtn" aria-label={t('Kürzer')} disabled={c.game.duration_minutes <= 15} onClick={() => { timeTouched.current = true; setDuration(stepDuration(c.game.duration_minutes, -1)); }}><Icon name="minus" size={20} /></button>
                  <strong>{formatMinutes(c.game.duration_minutes)}</strong>
                  <button type="button" className="iconbtn" aria-label={t('Länger')} disabled={c.game.duration_minutes >= 20160} onClick={() => { timeTouched.current = true; setDuration(stepDuration(c.game.duration_minutes, 1)); }}><Icon name="plus" size={20} /></button>
                </span>
              </div>
            </div>
            <p className="muted small" style={{ margin: '10px 4px 0' }}>{t('Für {0} Spieler passen etwa {1} (30 min pro Spieler). Mehr Hunter machen das Spielfeld grösser, nicht das Spiel länger.', { 0: c.roles.players_max, 1: formatMinutes(recDuration(c.roles.players_max)) })}</p>
            {(templates.length > 0 || origin) && (
              <>
                <div className="section-title" style={{ marginTop: 18 }}>{t('Oder wie gespeichert')}</div>
                <div className="wiz-opts">
                  {origin && (
                    <div className="wiz-opt on">
                      <span className="wiz-ic" aria-hidden="true">🔁</span>
                      <span className="spacer"><span className="t">{t('Wie „{0}“', { 0: origin })}</span><span className="s">{formatMinutes(c.game.duration_minutes)} · {t('{0} Personen', { 0: c.roles.players_max + c.roles.hunters_max })}</span></span>
                      <span className="wiz-rad on" />
                    </div>
                  )}
              {templates.map((tp) => {
                const tc = parseConfig(tp.config_json);
                return (
                  <div key={tp.id} className="wiz-opt" role="button" tabIndex={0} onClick={() => pickTemplate(tp)} onKeyDown={(e) => { if (e.key === 'Enter') pickTemplate(tp); }}>
                    <span className="wiz-ic" aria-hidden="true">⭐</span>
                    <span className="spacer"><span className="t">{tp.name}</span><span className="s">{formatMinutes(tc.game.duration_minutes)} · {t('{0} Personen', { 0: tc.roles.players_max + tc.roles.hunters_max })} · {t('deine Variante')}</span></span>
                    <button type="button" className="row-act del" aria-label={t('Variante löschen')}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!window.confirm(t('Variante „{0}“ löschen?', { 0: tp.name }))) return;
                        void deleteTemplate(tp.id).then(() => setTemplates((l) => l.filter((x) => x.id !== tp.id)), (er) => setSaveMsg(errorText(er)));
                      }}><Icon name="trash" size={17} /></button>
                  </div>
                );
              })}
                </div>
              </>
            )}
            {fromGame && origin && (
              <div className="notice small" style={{ marginTop: 8 }}>
                <label className="check">
                  <input type="checkbox" checked={copyMap} onChange={(e) => setCopyMap(e.target.checked)} />
                  <span><strong>{t('Karte übernehmen')}</strong><br /><span className="muted small">{t('Spielfeld, Gefahrenzonen, Startpunkt und Fluchtpunkte wie im Spiel „{0}“. Du kannst sie danach noch ändern.', { 0: origin })}</span></span>
                </label>
                <label className="check" style={{ marginTop: 8 }}>
                  <input type="checkbox" checked={samePeople} onChange={(e) => setSamePeople(e.target.checked)} />
                  <span><strong>{t('Gleiche Leute direkt dabei')}</strong><br /><span className="muted small">{t('Alle aus „{0}“ sind sofort wieder im Spiel, mit ihrer Rolle. Niemand muss neu beitreten.', { 0: origin })}</span></span>
                </label>
              </div>
            )}
            <div className="wiz-foot"><button className="primary block big">{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 4 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('So spielt ihr')}</h2>
            <p className="wiz-s">{t('Alles ist schon eingestellt. Du musst nichts ändern.')}</p>
            <div className="wiz-sum" data-guide="summary">
              {lines.map(([ic, col, txt], k) => (
                <div key={k}><span className="k" style={{ background: `${col}22`, color: col }}><Icon name={ic as never} size={18} /></span><span>{txt}</span></div>
              ))}
            </div>
            <div style={{ marginTop: 12 }} data-guide="issues"><IssueList issues={result.issues} compact /></div>

            <details className="acc wiz-adjust" open={adjustOpen} onToggle={(e) => setAdjustOpen((e.target as HTMLDetailsElement).open)}>
              <summary>
                <span className="ico" aria-hidden="true"><Icon name="sliders" size={20} /></span>
                <span className="spacer"><span className="t">{t('Regeln anpassen (freiwillig)')}</span><span className="s" style={{ display: 'block' }}>{t('{0} von {1} Einstellungen wie empfohlen', { 0: recOk, 1: recAll })}</span></span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="body" data-guide="adjust">
                <Recommend text={t('{0} von {1} Einstellungen sind wie empfohlen. Die Empfehlungen passen zur Spieldauer und zur Zahl der Spieler.', { 0: recOk, 1: recAll })} done={recOk === recAll} onApply={() => edit(applyAll(c))} label={t('Alle übernehmen')} />
          <QuickSettings config={c} onChange={edit} />
          <button type="button" className="block" style={{ margin: '4px 0 10px' }} onClick={() => void storeTemplate()}>⭐ {t('Diese Einstellungen als Variante speichern')}</button>
          {saveMsg && <div className="notice small" style={{ marginBottom: 10 }} onClick={() => setSaveMsg(null)}>{saveMsg}</div>}
          <details className="acc">
            <summary>
              <span className="ico" aria-hidden="true">📌</span>
              <span className="spacer"><span className="t">{t('Eigene Zusatzregeln')}</span><span className="s" style={{ display: 'block' }}>{config.extras.rules.length ? t('{0} Regeln', { 0: config.extras.rules.length }) : t('z. B. „Kein Taxi“')}</span></span>
              <Icon name="chevron" className="chev" />
            </summary>
            <div className="body">
              <Recommend text={t('Keine nötig, die App regelt alles. Nur ergänzen, was euch zusätzlich wichtig ist.')} done={config.extras.rules.length === 0} />
              <ExtraRules bare rules={config.extras.rules} onChange={(rules) => edit({ ...config, extras: { ...config.extras, rules } })} />
            </div>
          </details>
          <details className="acc">
            <summary>
              <span className="ico" aria-hidden="true">📅</span>
              <span className="spacer"><span className="t">{t('Termin')}{groups.length > 0 && t(' und Gruppe')}</span><span className="s" style={{ display: 'block' }}>{startAt ? new Date(startAt).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' }) : t('Start später in der Lobby')}</span></span>
              <Icon name="chevron" className="chev" />
            </summary>
            <div className="body">
              <Recommend text={groups.length > 0 ? t('Einen Termin setzen und die Gruppe wählen: dann sehen alle in der Gruppe, wann es losgeht.') : t('Einen Termin setzen: dann sehen alle in der Lobby, wann es losgeht.')} done={!!startAt && (groups.length === 0 || !!groupId)} />
              <div className="field">
                <span>{t('Geplanter Start (nur zur Info, gestartet wird in der Lobby)')}</span>
                <div className="date-row">
                  <input type="date" aria-label={t('Datum')} value={splitLocal(startAt)[0]}
                    onChange={(e) => setStartAt(e.target.value ? `${e.target.value}T${splitLocal(startAt)[1] || '18:00'}` : '')} />
                  <input type="time" aria-label={t('Uhrzeit')} value={splitLocal(startAt)[1]} disabled={!splitLocal(startAt)[0]}
                    onChange={(e) => setStartAt(`${splitLocal(startAt)[0]}T${e.target.value || '18:00'}`)} />
                </div>
              </div>
              {groups.length > 0 && (
                <label className="field">
                  {t('Gruppe')}
                  <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    <option value="">{t('Keine')}</option>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          </details>
          <details className="acc">
            <summary>
              <span className="ico" aria-hidden="true">🧰</span>
              <span className="spacer"><span className="t">{t('Expertenmodus')}</span><span className="s" style={{ display: 'block' }}>{t('Alle 150 Einstellungen einzeln')}</span></span>
              <Icon name="chevron" className="chev" />
            </summary>
            <div className="body">
              <Recommend text={t('Nicht nötig. Die Einstellungen oben reichen für ein gutes Spiel.')} done />
              {editError && <div className="notice error">{editError}</div>}
              <ConfigEditor config={c} baseline={baseline} problemPaths={problemPaths} onChange={edit} />
            </div>
          </details>
                      </div>
            </details>

            <div className="sticky-cta">
              {error && <div className="notice error" style={{ marginBottom: 8 }}>{error}</div>}
              <button className="primary block big" data-guide="create" disabled={busy || !name.trim() || errors > 0}>
                {busy ? t('Erstelle …') : errors > 0 ? t('Erst die rot markierten Punkte beheben') : <>{t('Weiter: Karte')} <Icon name="chevron" /></>}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

/** Nächste sinnvolle Spielzeit: bis 2 h in 15 min, bis 6 h in 30 min, bis 1 Tag in 1 h, danach in Tagen. */
function stepDuration(min: number, dir: 1 | -1): number {
  const steps: number[] = [];
  for (let m = 15; m <= 120; m += 15) steps.push(m);
  for (let m = 150; m <= 360; m += 30) steps.push(m);
  for (let m = 420; m <= 1440; m += 60) steps.push(m);
  for (let m = 2880; m <= 20160; m += 1440) steps.push(m);
  if (dir > 0) return steps.find((x) => x > min) ?? 20160;
  return [...steps].reverse().find((x) => x < min) ?? 15;
}

/** Zähler mit − / + (Spieler, Hunter). */
function Counter({ icon, label, sub, value, min, max, onChange }: {
  icon: string; label: string; sub: string; value: number; min: number; max: number; onChange: (v: number) => void;
}) {
  return (
    <div className="wiz-opt">
      <span className="wiz-ic" aria-hidden="true">{icon}</span>
      <span className="spacer"><span className="t">{label}</span><span className="s">{sub}</span></span>
      <span className="own-dur">
        <button type="button" className="iconbtn" aria-label={t('{0} weniger', { 0: label })} disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" size={20} /></button>
        <strong className="cnt">{value}</strong>
        <button type="button" className="iconbtn" aria-label={t('{0} mehr', { 0: label })} disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="plus" size={20} /></button>
      </span>
    </div>
  );
}
