import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ConfigEditor from '../components/ConfigEditor';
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
import { t } from '../i18n';
import { recBlitzCount, recDuration, recommendations, recSplit } from '../shared/recommend';

interface PastGame { id: string; name: string; preset_id: string | null; config_json: unknown; group_id: string | null; start_at: string | null; created_at: string }

/** Eine Zeile zum Auswählen (genau eine ist gewählt). */
function Choice({ on, icon, title, sub, onPick, onDelete }: { on: boolean; icon: string; title: string; sub: string; onPick: () => void; onDelete?: () => void }) {
  return (
    <div className={`wiz-opt${on ? ' on' : ''}`} role="radio" aria-checked={on} tabIndex={0} onClick={onPick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}>
      <span className="wiz-ic" aria-hidden="true">{icon}</span>
      <span className="spacer"><span className="t">{title}</span><span className="s">{sub}</span></span>
      {onDelete && (
        <button type="button" className="row-act del" aria-label={t('Variante löschen')} onClick={(e) => { e.stopPropagation(); onDelete(); }}><Icon name="trash" size={17} /></button>
      )}
      <span className={`wiz-rad${on ? ' on' : ''}`} />
    </div>
  );
}

/** Kurze Spiele zuerst: die meisten Gruppen fangen klein an. */
const ORDER = ['schnell_90min', 'stadtabend_3h', 'wochenende_24h'];
/** Schnellwahl der Spielzeit; jede andere Zeit mit − / +. */
const QUICK_TIMES = [30, 60, 90, 120, 180, 240, 360, 1440];

function presetConfig(id: string): GameConfig {
  const c = configFromPreset(id);
  c.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || c.game.timezone;
  return c;
}

/** ISO-Zeit als Wert für date/time-Felder (Ortszeit). */
function toLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Datum und Uhrzeit getrennt (das kombinierte Feld ist auf dem Handy zu breit). */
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
  const [templates, setTemplates] = useState<Template[]>([]);
  const [origin, setOrigin] = useState<string | null>(null);
  /** Woher die Einstellungen kommen: neu, ein früheres Spiel (g:id) oder eine Variante (v:id). */
  const [source, setSource] = useState<string>(fromGame ? `g:${fromGame}` : 'neu');
  const [pastGames, setPastGames] = useState<PastGame[]>([]);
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
    // Frühere Spiele zur Auswahl (eigene, neueste zuerst).
    if (!editGame) {
      void db().from('games').select('id,name,preset_id,config_json,group_id,start_at,created_at').eq('host_id', uid)
        .order('created_at', { ascending: false }).limit(6)
        .then(({ data }) => setPastGames((l) => [...l.filter((x) => x.id === fromGame), ...((data ?? []) as PastGame[]).filter((g) => g.id !== fromGame)]));
    }
    const one = editGame ?? fromGame;
    if (!one) return;
    void db().from('games').select('id,name,preset_id,config_json,group_id,start_at,created_at').eq('id', one).then(({ data }) => {
      const g = (data ?? [])[0] as PastGame | undefined;
      if (!g || touched.current) return;
      if (fromGame) setPastGames((l) => [g, ...l.filter((x) => x.id !== g.id)]);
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
    setOrigin(tp.name);
    setSource(`v:${tp.id}`);
  }

  /** Einstellungen eines früheren Spiels übernehmen (Personen, Zeit, Regeln). */
  function pickGame(g: PastGame) {
    touched.current = true;
    const c = parseConfig(g.config_json);
    c.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || c.game.timezone;
    setPresetId(g.preset_id && g.preset_id !== 'eigenes' && ORDER.includes(g.preset_id) ? g.preset_id : 'eigenes');
    setBaseline(c);
    setConfig(c);
    setOrigin(g.name);
    if (g.id !== fromGame) { setCopyMap(true); setSamePeople(false); }
    setSource(`g:${g.id}`);
  }

  /** Neu: Standard, Zeit und Regeln stellt die App passend zu den Personen ein. */
  function pickNew() {
    touched.current = true;
    timeTouched.current = false;
    const c = presetConfig('stadtabend_3h');
    setPresetId('stadtabend_3h');
    setBaseline(c);
    setConfig(c);
    setOrigin(null);
    setSource('neu');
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
    if (origin) {
      // Übernommene Regeln behalten, nur die Zeit ändern.
      const next = structuredClone(config);
      next.game.duration_minutes = min;
      next.game.day_length_minutes = Math.min(1440, min);
      setPresetId('eigenes');
      setConfig(fitTimes(next).config);
      return;
    }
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

  const srcGame = source.startsWith('g:') ? source.slice(2) : null;
  const srcName = srcGame ? pastGames.find((g) => g.id === srcGame)?.name ?? origin ?? '' : '';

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
      if (srcGame && copyMap) {
        const { error: mErr } = await db().rpc('copy_map', { p_from: srcGame, p_to: game.id });
        if (mErr) throw mErr;
      }
      if (srcGame && samePeople) await replayWithPeople(srcGame, game.id);
      // Schritt 4: zuerst die Karte, erst danach gibt es den Code zum Einladen.
      navigate(`/spiel/${game.id}/karte?neu=1`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const errors = result.issues.filter((i) => i.level === 'error').length;
  const c = result.config;
  const go = (n: number) => {
    if (n === 3 && step === 2 && !timeTouched.current && source === 'neu') setDuration(recDuration(config.roles.players_max));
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
        <span className="iconbtn" aria-hidden="true" style={{ visibility: 'hidden' }} />
      </div>
      <div className="wiz-prog">{[1, 2, 3, 4, 5].map((k) => <i key={k} className={k < step ? 'ok' : k === step ? 'on' : ''} />)}</div>

      <form onSubmit={step === 4 ? submit : (e) => { e.preventDefault(); if (step === 1 && name.trim()) go(2); else if (step === 2 || step === 3) go(step + 1); }}>
        {step === 1 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie heisst euer Spiel?')}</h2>
            <label className="field">
              <input className="wiz-input" required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('z. B. Zürich Altstadt')} aria-label={t('Name des Spiels')} />
            </label>
            {(templates.length > 0 || pastGames.length > 0) && (
              <>
                <div className="section-title" style={{ marginTop: 18 }}>{t('Einstellungen')}</div>
                <div className="wiz-opts">
                  <Choice on={source === 'neu'} icon="✨" title={t('Neu')} sub={t('Die App stellt alles passend zu euch ein')} onPick={pickNew} />
                  {pastGames.map((g) => {
                    const gc = parseConfig(g.config_json);
                    return (
                      <Choice key={g.id} on={source === `g:${g.id}`} icon="🔁" title={t('Wie „{0}“', { 0: g.name })}
                        sub={`${new Date(g.start_at ?? g.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' })} · ${formatMinutes(gc.game.duration_minutes)} · ${t('{0} Personen', { 0: gc.roles.players_max + gc.roles.hunters_max })}`}
                        onPick={() => pickGame(g)} />
                    );
                  })}
                  {templates.map((tp) => {
                    const tc = parseConfig(tp.config_json);
                    return (
                      <Choice key={tp.id} on={source === `v:${tp.id}`} icon="⭐" title={tp.name}
                        sub={`${formatMinutes(tc.game.duration_minutes)} · ${t('{0} Personen', { 0: tc.roles.players_max + tc.roles.hunters_max })} · ${t('deine Variante')}`}
                        onPick={() => pickTemplate(tp)}
                        onDelete={() => {
                          if (!window.confirm(t('Variante „{0}“ löschen?', { 0: tp.name }))) return;
                          void deleteTemplate(tp.id).then(() => {
                            setTemplates((l) => l.filter((x) => x.id !== tp.id));
                            if (source === `v:${tp.id}`) pickNew();
                          }, (er) => setSaveMsg(errorText(er)));
                        }} />
                    );
                  })}
                </div>
                <p className="muted small" style={{ margin: '8px 2px 0' }}>
                  {source === 'neu' ? t('Personen und Zeit wählst du gleich, den Rest stellt die App ein.') : t('Übernommen werden Personen, Zeit und Regeln. Du kannst alles in den nächsten Schritten ändern.')}
                </p>
              </>
            )}
            {srcGame && (
              <div className="notice small" style={{ marginTop: 8 }}>
                <label className="check">
                  <input type="checkbox" checked={copyMap} onChange={(e) => setCopyMap(e.target.checked)} />
                  <span><strong>{t('Karte übernehmen')}</strong><br /><span className="muted small">{t('Spielfeld, Zonen, Start- und Fluchtpunkte aus „{0}“.', { 0: srcName })}</span></span>
                </label>
                <label className="check" style={{ marginTop: 8 }}>
                  <input type="checkbox" checked={samePeople} onChange={(e) => setSamePeople(e.target.checked)} />
                  <span><strong>{t('Gleiche Leute direkt dabei')}</strong><br /><span className="muted small">{t('Alle aus „{0}“ sind sofort wieder dabei, mit ihrer Rolle.', { 0: srcName })}</span></span>
                </label>
              </div>
            )}
            <div className="wiz-foot"><button className="primary block big" disabled={!name.trim()}>{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 2 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie viele seid ihr?')}</h2>
            <div className="wiz-opts">
              <Counter icon="👥" label={t('Zusammen')} value={c.roles.players_max + c.roles.hunters_max} min={2} max={150}
                onChange={(v) => { const r = recSplit(v); setPeople(r.players, r.hunters); }} />
              <Counter icon="🏃" label={t('Spieler')} sub={t('verstecken sich')} value={c.roles.players_max} min={1} max={100} onChange={(v) => setPeople(v, c.roles.hunters_max)} />
              <Counter icon="🎯" label={t('Hunter')} sub={t('jagen als Team')} value={c.roles.hunters_max} min={1} max={50} onChange={(v) => setPeople(c.roles.players_max, v)} />
            </div>
            <div className="wiz-foot"><button className="primary block big">{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 3 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('Wie viel Zeit habt ihr?')}</h2>
            <p className="wiz-s">{t('Ohne Vorsprung.')}</p>
            <div>
              <div className="time-chips">
                {QUICK_TIMES.map((m) => (
                  <button key={m} type="button" className={`wiz-opt time-chip${c.game.duration_minutes === m ? ' on' : ''}`} aria-pressed={c.game.duration_minutes === m} onClick={() => { timeTouched.current = true; setDuration(m); }}>
                    {m === 1440 || m < 60 ? formatMinutes(m) : m % 60 ? `${Math.floor(m / 60)}½ h` : `${m / 60} h`}
                  </button>
                ))}
              </div>
              <div className={`wiz-opt own${!QUICK_TIMES.includes(c.game.duration_minutes) ? ' on' : ''}`}>
                <span className="spacer"><span className="t">{t('Andere Zeit')}</span></span>
                <span className="own-dur">
                  <button type="button" className="iconbtn" aria-label={t('Kürzer')} disabled={c.game.duration_minutes <= 15} onClick={() => { timeTouched.current = true; setDuration(stepDuration(c.game.duration_minutes, -1)); }}><Icon name="minus" size={20} /></button>
                  <strong>{formatMinutes(c.game.duration_minutes)}</strong>
                  <button type="button" className="iconbtn" aria-label={t('Länger')} disabled={c.game.duration_minutes >= 20160} onClick={() => { timeTouched.current = true; setDuration(stepDuration(c.game.duration_minutes, 1)); }}><Icon name="plus" size={20} /></button>
                </span>
              </div>
            </div>
            <div className="wiz-foot"><button className="primary block big">{t('Weiter')} <Icon name="chevron" /></button></div>
          </div>
        )}

        {step === 4 && (
          <div className="wiz">
            <h2 className="wiz-q">{t('So spielt ihr')}</h2>
            <p className="wiz-s">{t('Alles ist schon eingestellt. Du musst nichts ändern.')}</p>
            <div className="wiz-sum">
              {lines.map(([ic, col, txt], k) => (
                <div key={k}><span className="k" style={{ background: `${col}22`, color: col }}><Icon name={ic as never} size={18} /></span><span>{txt}</span></div>
              ))}
            </div>
            <div style={{ marginTop: 12 }}><IssueList issues={result.issues} compact /></div>

            <details className="acc wiz-adjust" open={adjustOpen} onToggle={(e) => setAdjustOpen((e.target as HTMLDetailsElement).open)}>
              <summary>
                <span className="ico" aria-hidden="true"><Icon name="sliders" size={20} /></span>
                <span className="spacer"><span className="t">{t('Regeln anpassen (freiwillig)')}</span></span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="body">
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
              {editError && <div className="notice error">{editError}</div>}
              <ConfigEditor config={c} baseline={baseline} problemPaths={problemPaths} onChange={edit} />
            </div>
          </details>
                      </div>
            </details>

            <div className="sticky-cta">
              {error && <div className="notice error" style={{ marginBottom: 8 }}>{error}</div>}
              <button className="primary block big" disabled={busy || !name.trim() || errors > 0}>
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
  icon: string; label: string; sub?: string; value: number; min: number; max: number; onChange: (v: number) => void;
}) {
  return (
    <div className="wiz-opt">
      <span className="wiz-ic" aria-hidden="true">{icon}</span>
      <span className="spacer"><span className="t">{label}</span>{sub && <span className="s">{sub}</span>}</span>
      <span className="own-dur">
        <button type="button" className="iconbtn" aria-label={t('{0} weniger', { 0: label })} disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" size={20} /></button>
        <strong className="cnt">{value}</strong>
        <button type="button" className="iconbtn" aria-label={t('{0} mehr', { 0: label })} disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="plus" size={20} /></button>
      </span>
    </div>
  );
}
