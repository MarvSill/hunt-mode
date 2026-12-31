import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gameInviteList, inviteFriends, myFriends, type Friend } from '../lib/friends';
import { errorText } from '../lib/supabase';
import { t } from '../i18n';
import Icon from './Icon';

/** Lobby (Host): Freunde mit einem Tippen einladen. Sie nehmen auf ihrer Startseite an und sind direkt drin. */
export default function InviteFriends({ gameId, inGame }: { gameId: string; inGame: string[] }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [f, inv] = await Promise.all([myFriends(), gameInviteList(gameId)]);
      setFriends(f.filter((x) => x.kind === 'freund'));
      setStatus(Object.fromEntries(inv.map((i) => [i.user_id, i.status])));
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    }
  }, [gameId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => clearInterval(timer);
  }, [load]);

  async function invite(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const n = await inviteFriends(gameId, ids);
      setMsg({ ok: true, text: n === 1 ? t('1 Einladung gesendet.') : t('{0} Einladungen gesendet.', { 0: n }) });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (friends === null) return null;
  const open = friends.filter((f) => !inGame.includes(f.user_id) && status[f.user_id] !== 'offen');

  const joined = friends.filter((f) => inGame.includes(f.user_id)).length;
  const invited = friends.filter((f) => !inGame.includes(f.user_id) && status[f.user_id] === 'offen').length;

  return (
    <details className="acc">
      <summary>
        <span className="ico" aria-hidden="true">👋</span>
        <span className="spacer"><span className="t">{t('Freunde einladen')}</span><span className="s" style={{ display: 'block' }}>{friends.length === 0 ? t('Noch keine Freunde') : t('{0} dabei · {1} eingeladen', { 0: joined, 1: invited })}</span></span>
        <Icon name="chevron" className="chev" />
      </summary>
      <div className="body stack">
      {open.length > 1 && <button className="primary small" disabled={busy} onClick={() => invite(open.map((f) => f.user_id))}>{t('Alle einladen')}</button>}
      {msg && <div className={`notice small ${msg.ok ? 'success' : 'error'}`} onClick={() => setMsg(null)}>{msg.text}</div>}
      {friends.length === 0 ? (
        <div className="muted small">{t('Du hast noch keine Freunde in der App.')} <Link to="/freunde">{t('Freunde hinzufügen')}</Link></div>
      ) : (
        <ul className="list">
          {friends.map((f) => {
            const there = inGame.includes(f.user_id);
            const st = status[f.user_id];
            return (
              <li key={f.user_id}>
                <span className="spacer"><strong>{f.display_name}</strong> <span className="muted small">@{f.username}</span></span>
                {there ? <span className="badge green">{t('dabei')}</span>
                  : st === 'offen' ? <span className="badge">{t('eingeladen')}</span>
                  : <button className="small" disabled={busy} onClick={() => invite([f.user_id])}>{st === 'abgelehnt' ? t('Nochmal einladen') : t('Einladen')}</button>}
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </details>
  );
}
