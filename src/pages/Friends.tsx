import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../lib/auth';
import { addFriend, myFriends, removeFriend, respondFriend, type Friend } from '../lib/friends';
import { errorText } from '../lib/supabase';
import Loader from '../components/Loader';
import { t } from '../i18n';

/** Freunde: per Benutzername hinzufügen, Anfragen annehmen. Freunde lädt man beim Erstellen eines Spiels mit einem Tippen ein. */
export default function FriendsPage() {
  const { profile } = useAuth();
  const [list, setList] = useState<Friend[] | null>(null);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);

  const load = () => myFriends().then(setList, (e) => setMsg({ ok: false, text: errorText(e) }));
  useEffect(() => { void load(); }, []);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim().replace(/^@/, '');
    if (!n) return;
    await run(async () => {
      const r = await addFriend(n);
      setName('');
      setMsg({ ok: true, text: r === 'freunde' ? t('Ihr seid jetzt Freunde.') : t('Anfrage an @{0} gesendet.', { 0: n }) });
    });
  }

  const requests = list?.filter((f) => f.kind === 'an_mich') ?? [];
  const friends = list?.filter((f) => f.kind === 'freund') ?? [];
  const waiting = list?.filter((f) => f.kind === 'von_mir') ?? [];

  return (
    <div className="app">
      <div className="topbar"><h1>{t('Freunde')}</h1></div>
      <p className="muted small">{t('Freunde lädst du beim Erstellen eines Spiels mit einem Tippen ein. Sie nehmen an und sind direkt drin, ohne Code.')}</p>
      {msg && <div className={`notice ${msg.ok ? 'success' : 'error'}`} style={{ marginBottom: 12 }} onClick={() => setMsg(null)}>{msg.text}</div>}

      <form className="card stack" onSubmit={add}>
        <h2 style={{ margin: 0 }}>{t('Freund hinzufügen')}</h2>
        <input aria-label={t('Benutzername')} placeholder={t('Benutzername, z. B. @anna')} value={name} autoCapitalize="none" autoCorrect="off"
          onChange={(e) => setName(e.target.value.toLowerCase())} maxLength={21} />
        <button className="primary" disabled={busy || name.trim().replace(/^@/, '').length < 3}>{t('Anfrage senden')}</button>
        {profile?.username && <div className="muted small">{t('Dein Benutzername: @{0}. Gib ihn deinen Freunden.', { 0: profile.username })}</div>}
      </form>

      {requests.length > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{t('Anfragen an dich')}</h2>
          <ul className="list">
            {requests.map((f) => (
              <li key={f.user_id}>
                <span className="spacer"><strong>{f.display_name}</strong> <span className="muted small">@{f.username}</span></span>
                <button className="primary small" disabled={busy} onClick={() => run(() => respondFriend(f.user_id, true), t('{0} ist jetzt dein Freund.', { 0: f.display_name }))}>{t('Annehmen')}</button>
                <button className="ghost small" disabled={busy} onClick={() => run(() => respondFriend(f.user_id, false))}>{t('Ablehnen')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card stack">
        <h2 style={{ margin: 0 }}>{t('Meine Freunde')} {friends.length > 0 && <span className="muted small">({friends.length})</span>}</h2>
        {list === null && <Loader inline />}
        {list && friends.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t('Noch keine Freunde. Füge oben jemanden mit seinem Benutzernamen hinzu.')}</p>}
        <ul className="list">
          {friends.map((f) => (
            <li key={f.user_id}>
              <span className="spacer"><strong>{f.display_name}</strong> <span className="muted small">@{f.username}</span></span>
              {ask === f.user_id ? (
                <>
                  <button className="danger small" disabled={busy} onClick={() => { setAsk(null); void run(() => removeFriend(f.user_id)); }}>{t('Entfernen')}</button>
                  <button className="ghost small" onClick={() => setAsk(null)}>{t('Nein')}</button>
                </>
              ) : (
                <button className="ghost small" aria-label={t('Freund entfernen')} onClick={() => setAsk(f.user_id)}>✕</button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {waiting.length > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{t('Warten auf Antwort')}</h2>
          <ul className="list">
            {waiting.map((f) => (
              <li key={f.user_id}>
                <span className="spacer">{f.display_name} <span className="muted small">@{f.username}</span></span>
                <button className="ghost small" disabled={busy} onClick={() => run(() => removeFriend(f.user_id))}>{t('Zurückziehen')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
