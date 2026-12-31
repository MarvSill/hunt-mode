import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/engine';
import { db, errorText } from '../lib/supabase';
import type { GameState } from '../lib/engine';
import { t, locale } from '../i18n';
import { personColor, Sheet, TagAvatar } from '../components/ui';
import { blockUser, reportMessage, useBlocked } from '../lib/blocks';
import Icon from '../components/Icon';
import { colorFor } from './common';
import type { ReactNode } from 'react';
import { emergencyText } from '../lib/emergency';

interface Msg { id: number; channel: string; sender_id: string | null; sender_name: string | null; body: string; at: string }

/** Ein Chat-Verlauf: schreibt in `id`, zeigt die Nachrichten aller Kanäle in `read` (null = alle). */
export interface ChatThread { id: string; label: string; write: boolean; read: string[] | null }

/**
 * Chats im Spiel. Spieler schreiben nie mit anderen Spielern:
 * - Ein Spieler hat genau einen Verlauf mit den Huntern: seine Nachrichten, die Antworten der Hunter
 *   und was die Hunter allen Spielern schreiben, alles im selben Chat.
 * - Hunter haben je Spieler denselben Verlauf, dazu das Hunter-Team und "An alle Spieler".
 */
export function channelsFor(s: GameState): ChatThread[] {
  const r = s.me.role;
  if (r === 'spieler') {
    return [{ id: `sp:${s.me.id}`, label: t('Mit den Huntern'), write: true, read: [`sp:${s.me.id}`, 'spieler'] }];
  }
  if (r === 'hunter') {
    return [
      { id: '*', label: t('Alle Nachrichten'), write: false, read: null },
      { id: 'taskforce', label: t('Hunter-Team'), write: true, read: ['taskforce'] },
      { id: 'spieler', label: t('An alle Spieler'), write: true, read: ['spieler'] },
      ...s.participants.filter((p) => p.role === 'spieler').map((p) => ({
        id: `sp:${p.id}`, label: t('Mit {0}', { 0: p.tag ?? p.name }), write: true, read: [`sp:${p.id}`, 'spieler'],
      })),
    ];
  }
  return [];
}

/** Nachrichten laden und live halten (RLS filtert die Kanäle). */
function useMessages(filter: { column: 'game_id' | 'group_id'; value: string }, channel: string[] | null, key = '') {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  useEffect(() => {
    const fetchAll = () => {
      let q = db().from('messages').select('id,channel,sender_id,sender_name,body,at').eq(filter.column, filter.value).order('id', { ascending: false }).limit(150);
      if (channel) q = q.in('channel', channel);
      void q.then(({ data, error }) => {
        if (error) return;
        const list = ((data ?? []) as Msg[]).reverse();
        // Nur ersetzen, wenn sich etwas geändert hat (sonst springt die Liste).
        setMsgs((prev) => (prev.length === list.length && prev[prev.length - 1]?.id === list[list.length - 1]?.id ? prev : list));
      });
    };
    fetchAll();
    // Falls die Live-Verbindung hängt: alle 10 s nachschauen.
    const poll = setInterval(fetchAll, 10000);
    const sub = db()
      .channel(`msg:${filter.value}:${channel?.join(',') ?? 'all'}:${key}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `${filter.column}=eq.${filter.value}` }, (p) => {
        const m = p.new as Msg;
        if (!channel || channel.includes(m.channel)) setMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      })
      .subscribe();
    return () => {
      clearInterval(poll);
      void db().removeChannel(sub);
    };
  }, [filter.column, filter.value, channel?.join(','), key]); // eslint-disable-line react-hooks/exhaustive-deps
  return msgs;
}

function useMe() {
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => { void db().auth.getUser().then(({ data }) => setMe(data.user?.id ?? null)); }, []);
  return me;
}

const dayOf = (at: string) => new Date(at).toDateString();
/** „Heute“, „Gestern“ oder das Datum, wie über den Nachrichten bei WhatsApp. */
function dayLabel(at: string) {
  const d = new Date(at);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('Heute');
  if (d.toDateString() === y.toDateString()) return t('Gestern');
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
}
const timeOf = (at: string) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/** Sprechblasen wie bei WhatsApp: eigene rechts, andere links mit Absender (nur beim ersten einer Folge), Uhrzeit in der Blase. */
function Bubbles({ msgs: all, me, labelOf, onPick, days }: { msgs: Msg[]; me: string | null; labelOf?: (c: string) => string | null; onPick?: (c: string) => void; days?: boolean }) {
  const blocked = useBlocked();
  const msgs = blocked.size ? all.filter((m) => !m.sender_id || !blocked.has(m.sender_id)) : all;
  const [menu, setMenu] = useState<Msg | null>(null);
  const press = useRef<{ t: ReturnType<typeof setTimeout>; fired: boolean } | null>(null);
  // Lange drücken auf eine fremde Nachricht: Melden oder Blockieren.
  const hold = (m: Msg) => ({
    onPointerDown: () => {
      if (m.sender_id === me || !m.sender_id) return;
      press.current = { fired: false, t: setTimeout(() => { if (press.current) press.current.fired = true; setMenu(m); }, 550) };
    },
    onPointerUp: () => { if (press.current) clearTimeout(press.current.t); },
    onPointerLeave: () => { if (press.current) clearTimeout(press.current.t); },
    onPointerMove: () => { if (press.current) clearTimeout(press.current.t); },
    onContextMenu: (e: React.MouseEvent) => { if (m.sender_id !== me && m.sender_id) { e.preventDefault(); setMenu(m); } },
  });
  return (
    <>
      {menu && <MessageMenu m={menu} onClose={() => setMenu(null)} />}
      {msgs.map((m, i) => {
        const mine = m.sender_id === me;
        const prev = msgs[i - 1];
        const first = !prev || prev.sender_id !== m.sender_id || prev.channel !== m.channel;
        const label = labelOf?.(m.channel);
        const day = days && (!prev || dayOf(prev.at) !== dayOf(m.at));
        return (
          <Fragment key={m.id}>
          {day && <div className="wa-day"><span>{dayLabel(m.at)}</span></div>}
          <div className={`bubble${mine ? ' mine' : ''}${first ? ' first' : ''}`} {...hold(m)}
            onClick={onPick ? () => { if (press.current?.fired) { press.current = null; return; } onPick(m.channel); } : undefined}>
            {label && <div className="bubble-tag">{label}</div>}
            {!mine && first && <div className="bubble-from" style={{ color: personColor(m.sender_id ?? m.sender_name ?? '?') }}>{m.sender_name ?? '?'}</div>}
            <span className="bubble-text">{m.body}</span>
            <span className="bubble-time">{timeOf(m.at)}</span>
          </div>
          </Fragment>
        );
      })}
    </>
  );
}

const REPORT_REASONS = ['Beleidigung', 'Belästigung', 'Drohung oder Gefahr', 'Spam', 'Anderes'];

/** Fenster nach langem Drücken: Nachricht melden und/oder die Person blockieren. */
function MessageMenu({ m, onClose }: { m: Msg; onClose: () => void }) {
  const [mode, setMode] = useState<'menu' | 'report' | 'block'>('menu');
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const who = m.sender_name ?? '?';
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setErr(null);
    try { await fn(); setDone(ok); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title={t('Nachricht von {0}', { 0: who })}>
      <div className="stack">
        <div className="bubble" style={{ alignSelf: 'stretch', maxWidth: 'none' }}><span className="bubble-text">{m.body}</span></div>
        {err && <div className="notice error">{err}</div>}
        {done ? (
          <>
            <div className="notice success">{done}</div>
            <button type="button" className="primary" onClick={onClose}>{t('Fertig')}</button>
          </>
        ) : mode === 'menu' ? (
          <>
            <button type="button" onClick={() => setMode('report')}><Icon name="flag" size={18} /> {t('Nachricht melden')}</button>
            <button type="button" className="danger" onClick={() => setMode('block')}><Icon name="block" size={18} /> {t('{0} blockieren', { 0: who })}</button>
            <button type="button" className="ghost" onClick={onClose}>{t('Abbrechen')}</button>
          </>
        ) : mode === 'report' ? (
          <>
            <div className="small muted">{t('Warum meldest du diese Nachricht? Die Meldung geht an den Betreiber der App, nicht an die Person.')}</div>
            <div className="chips-wrap">
              {REPORT_REASONS.map((r) => <button key={r} type="button" className={`chip${reason === r ? ' on' : ''}`} onClick={() => setReason(r)}>{t(r)}</button>)}
            </div>
            <label className="field">{t('Bemerkung (freiwillig)')}<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <label className="check"><input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /> {t('{0} auch blockieren', { 0: who })}</label>
            <div className="small muted">{t('Bei Gefahr: SOS drücken oder {0} anrufen.', { 0: emergencyText() })}</div>
            <button type="button" className="primary" disabled={busy} onClick={() => run(() => reportMessage(m.id, reason, note, alsoBlock, m.sender_id), t('Danke, die Nachricht wurde gemeldet.'))}>{t('Melden')}</button>
            <button type="button" className="ghost" onClick={() => setMode('menu')}>{t('Zurück')}</button>
          </>
        ) : (
          <>
            <div className="small muted">{t('Du siehst keine Nachrichten mehr von dieser Person, auch nicht in anderen Spielen und Gruppen. Eine Freundschaft wird beendet, und sie kann dir keine Anfrage mehr schicken. Sie erfährt nichts davon. Aufheben kannst du das im Profil unter „Blockierte Personen“.')}</div>
            <div className="small muted">{t('Achtung: Im Spiel verpasst du dann auch Hinweise dieser Person.')}</div>
            <button type="button" className="danger" disabled={busy || !m.sender_id} onClick={() => run(() => blockUser(m.sender_id!), t('{0} ist blockiert.', { 0: who }))}>{t('Blockieren')}</button>
            <button type="button" className="ghost" onClick={() => setMode('menu')}>{t('Zurück')}</button>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Eingabe unten: wächst mit dem Text (bis 5 Zeilen), Enter sendet, runder Senden-Knopf. */
function Composer({ onSend, onFocus }: { onSend: (body: string) => Promise<unknown>; onFocus?: () => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);
  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setErr(null);
    setBusy(true);
    try {
      await onSend(body);
      setText('');
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
      if (document.activeElement !== ta.current) ta.current?.focus();
    }
  }
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {err && <div className="composer-err">{err}</div>}
      <textarea ref={ta} rows={1} aria-label={t('Nachricht')} value={text} maxLength={2000} placeholder={t('Nachricht')}
        onChange={(e) => setText(e.target.value)} onFocus={onFocus}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
      {/* Der Knopf darf dem Textfeld den Fokus nicht wegnehmen, sonst geht die Tastatur beim Senden kurz zu und wieder auf. */}
      <button type="button" className="composer-send" disabled={!text.trim() || busy} aria-label={t('Senden')}
        onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
        onTouchEnd={(e) => { e.preventDefault(); void send(); }}
        onClick={() => void send()}><Icon name="send" size={20} /></button>
    </form>
  );
}

/** Nachrichtenliste mit Eingabe in einer Karte (Gruppen-Chat ausserhalb des Spiels). */
export function MessageList({ filter, value, channel, onSend, height = '50dvh', labelOf, onPick }: {
  filter: { column: 'game_id' | 'group_id'; value: string };
  value?: string;
  /** Kanäle, deren Nachrichten gezeigt werden (null = alle). */
  channel: string[] | null;
  onSend: ((body: string) => Promise<unknown>) | null;
  height?: string;
  labelOf?: (channel: string) => string | null;
  onPick?: (channel: string) => void;
}) {
  const msgs = useMessages(filter, channel, value);
  const me = useMe();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs]);
  return (
    <div className="stack">
      <div ref={box} className="chat" style={{ maxHeight: height }}>
        {msgs.length === 0 && <div className="muted small" style={{ margin: 'auto' }}>{t('Noch keine Nachrichten.')}</div>}
        <Bubbles msgs={msgs} me={me} labelOf={labelOf} onPick={onPick} />
      </div>
      {onSend && <Composer onSend={onSend} />}
    </div>
  );
}

/**
 * Ein offener Chat im Spiel, wie bei WhatsApp über den ganzen Bildschirm: oben Kopf mit Zurück, unten das Eingabefeld.
 * Die Höhe folgt dem sichtbaren Bereich: geht die Tastatur auf, sitzt das Eingabefeld direkt darauf, und die neuesten
 * Nachrichten stehen gleich darüber.
 */
function ChatScreen({ s, chan, title, hint, avatar, onBack }: { s: GameState; chan: ChatThread; title: string; hint: string; avatar: ReactNode; onBack: () => void }) {
  const msgs = useMessages({ column: 'game_id', value: s.game.id }, chan.read, chan.id);
  const me = useMe();
  const box = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState(() => ({ top: 0, h: window.innerHeight }));
  const [kb, setKb] = useState(false);
  const toBottom = () => requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight }));

  useEffect(() => {
    const vv = window.visualViewport;
    const upd = () => {
      const h = vv ? vv.height : window.innerHeight;
      setVp({ top: vv ? vv.offsetTop : 0, h });
      // Tastatur offen, wenn der sichtbare Bereich deutlich kleiner ist als das Fenster (nur danach, nicht nach dem Fokus:
      // der kann beim Schliessen der Tastatur kurz hinterherhinken).
      setKb(window.innerHeight - h > 120);
      toBottom();
    };
    // Nach Fokus-Wechseln (Tastatur auf/zu) nochmals nachmessen, wenn die Animation fertig ist.
    const later = () => { upd(); setTimeout(upd, 150); setTimeout(upd, 450); };
    upd();
    vv?.addEventListener('resize', upd);
    vv?.addEventListener('scroll', upd);
    window.addEventListener('resize', upd);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    document.body.classList.add('no-scroll');
    return () => {
      vv?.removeEventListener('resize', upd);
      vv?.removeEventListener('scroll', upd);
      window.removeEventListener('resize', upd);
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
      document.body.classList.remove('no-scroll');
    };
  }, []);
  useEffect(() => { toBottom(); }, [msgs]); // eslint-disable-line react-hooks/exhaustive-deps

  const labelOf = (c: string) => (c === 'spieler' && chan.id !== 'spieler' ? t('An alle Spieler') : null);
  return createPortal(
    <div className={`chat-screen wa${kb ? ' kb' : ' with-tabs'}`} style={{ top: vp.top, height: kb ? vp.h : undefined }}>
      <header className="wa-head">
        <button type="button" className="wa-back" aria-label={t('Zurück')} onClick={onBack}><Icon name="back" size={22} /></button>
        <span className="wa-av">{avatar}</span>
        <div className="wa-title">
          <div className="wa-name">{title}</div>
          <div className="wa-sub"><Icon name="eye" size={12} /> {hint}</div>
        </div>
      </header>
      <div ref={box} className="chat-msgs wa-wall">
        <div className="chat-msgs-inner">
          {msgs.length === 0 && <div className="chat-empty"><span className="wa-note">{t('Noch keine Nachrichten. Schreib die erste!')}</span></div>}
          <Bubbles msgs={msgs} me={me} labelOf={labelOf} days />
        </div>
      </div>
      {chan.write ? <Composer onSend={(b) => api.send(s.game.id, chan.id, b)} onFocus={() => setTimeout(toBottom, 300)} />
        : <div className="composer muted small">{t('Hier kannst du nur lesen.')}</div>}
    </div>,
    document.body,
  );
}

/** Gelesen-Stand je Chat (nur auf diesem Gerät): höchste gelesene Nachrichten-Nummer. */
function readKey(game: string) { return `hm-chat-read-${game}`; }
function loadRead(game: string): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(readKey(game)) ?? '{}') as Record<string, number>; } catch { return {}; }
}
function saveRead(game: string, v: Record<string, number>) {
  try { localStorage.setItem(readKey(game), JSON.stringify(v)); } catch { /* nur für diese Sitzung */ }
}

/**
 * Chats wie bei WhatsApp: alle Chats untereinander (letzte Nachricht, Zeit, ungelesen). Antippen öffnet den Chat über
 * den ganzen Bildschirm, "‹" führt zurück zur Liste. Spieler haben nur einen Chat (mit den Huntern) und sehen ihn direkt.
 */
export default function Chat({ s, open: openProp, onOpen, onLeave }: { s: GameState; open?: string | null; onOpen?: (id: string | null) => void; onLeave?: () => void }) {
  const chans = channelsFor(s).filter((c) => c.id !== '*');
  const [openState, setOpenState] = useState<string | null>(null);
  const open = openProp !== undefined ? openProp : openState;
  const setOpen = (id: string | null) => (onOpen ? onOpen(id) : setOpenState(id));
  const [last, setLast] = useState<Msg[]>([]);
  const [read, setRead] = useState<Record<string, number>>(() => loadRead(s.game.id));
  const me = useMe();

  useEffect(() => {
    const load = () => void db().from('messages').select('id,channel,sender_id,sender_name,body,at').eq('game_id', s.game.id)
      .order('id', { ascending: false }).limit(400).then(({ data }) => setLast((data ?? []) as Msg[]));
    load();
    const i = setInterval(load, 5000);
    return () => clearInterval(i);
  }, [s.game.id]);

  // Was in einem Kanal zählt: bei Huntern nur der eigene Kanal (sonst stünde "An alle Spieler" bei jedem
  // Spieler-Chat), bei Spielern auch die Nachrichten der Hunter an alle.
  const inList = (c: ChatThread, m: Msg) => (s.me.role === 'spieler' ? !!c.read?.includes(m.channel) : m.channel === c.id);
  const rows = chans.map((c) => {
    const msgs = last.filter((m) => inList(c, m));
    return { c, newest: msgs[0], unread: msgs.filter((m) => m.id > (read[c.id] ?? 0) && m.sender_id !== me).length };
  });
  // Offen ist der gewählte Chat; Spieler haben nur einen und sehen ihn direkt.
  const openChan = chans.find((c) => c.id === open) ?? (s.me.role === 'spieler' ? chans[0] : undefined);
  // Solange offen: alles in diesem Kanal als gelesen merken.
  useEffect(() => {
    const cur = openChan;
    if (!cur) return;
    const top = last.filter((m) => inList(cur, m)).reduce((a, m) => Math.max(a, m.id), 0);
    if (top > (read[cur.id] ?? 0)) {
      const next = { ...read, [cur.id]: top };
      setRead(next);
      saveRead(s.game.id, next);
    }
  }, [openChan?.id, last]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!chans.length) return <div className="card muted">{t('Im Chat schreiben nur Spieler und Hunter. Wichtige Meldungen findest du unter „Meldungen“.')}</div>;

  const avatarOf = (c: ChatThread, size = 40) => {
    const p = s.participants.find((x) => `sp:${x.id}` === c.id);
    if (p && s.me.role !== 'spieler') return <TagAvatar tag={p.tag ?? '?'} color={colorFor(s, p.id)} size={size} />;
    const yellow = c.id === 'spieler';
    return <span className={`wa-ico ${yellow ? 'yellow' : 'red'}`} style={{ width: size, height: size }}><Icon name={yellow ? 'mega' : 'users'} size={Math.round(size * 0.48)} /></span>;
  };
  const nameOf = (c: ChatThread) => (s.me.role === 'spieler' ? t('Hunter-Team') : c.id === 'taskforce' ? t('Hunter-Team') : c.id === 'spieler' ? t('An alle Spieler') : (s.participants.find((x) => `sp:${x.id}` === c.id)?.tag ?? c.label));
  const hintOf = (c: ChatThread) => (s.me.role === 'spieler'
    ? t('Alle Hunter lesen mit')
    : c.id === 'taskforce' ? t('Nur das Hunter-Team liest mit')
    : c.id === 'spieler' ? t('Alle Spieler lesen mit')
    : t('Dieser Spieler und alle Hunter lesen mit'));

  // Hunter ohne offenen Chat: Liste aller Chats wie bei WhatsApp (feste Reihenfolge, damit beim Tippen nichts springt).
  if (s.me.role !== 'spieler' && !chans.some((c) => c.id === open)) {
    return (
      <div className="wa-list">
        <h2 className="wa-list-title">{t('Chats')}</h2>
        <div className="wa-rows">
          {rows.map(({ c, newest, unread }) => {
            const who = newest ? (newest.sender_id === me ? t('Du') : (newest.sender_name ?? '?')) : null;
            return (
              <button key={c.id} type="button" className="wa-row" onClick={() => setOpen(c.id)}>
                {avatarOf(c, 50)}
                <span className="wa-row-main">
                  <span className="wa-row-top">
                    <span className="wa-row-name">{nameOf(c)}</span>
                    {newest && <span className={`wa-row-time${unread > 0 ? ' new' : ''}`}>{timeOf(newest.at)}</span>}
                  </span>
                  <span className="wa-row-bottom">
                    <span className="wa-row-last">{newest ? <><b>{who}:</b> {newest.body}</> : <i>{hintOf(c)}</i>}</span>
                    {unread > 0 && <span className="chat-unread">{unread}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  const cur = chans.find((c) => c.id === open) ?? chans[0];
  return <ChatScreen key={cur.id} s={s} chan={cur} title={nameOf(cur)} hint={hintOf(cur)} avatar={avatarOf(cur, 40)}
    onBack={() => (s.me.role === 'spieler' && onLeave ? onLeave() : setOpen(null))} />;
}
