import VersionTag from '../components/VersionTag';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { db, errorText } from '../lib/supabase';
import { LANGS, t, useLang } from '../i18n';
import LanguagePicker from '../components/LanguagePicker';
import MapSettingsBox from '../components/MapSettingsBox';
import NativeAppBox from '../components/NativeAppBox';
import UpdateBox from '../components/UpdateBox';
import AlarmSettingsBox from '../play/AlarmSettings';
import { Avatar, ListBox, ListRow, PageHeader, SectionTitle } from '../components/ui';
import { MAP_STYLE_OPTIONS, useMapSettings } from '../lib/mapStyle';
import { loadAlarm, TONE_LABELS } from '../lib/alarm';
import { platform } from '../lib/native';
import Loader from '../components/Loader';
import { loadBlocks, unblockUser, type BlockedPerson } from '../lib/blocks';

type Part = 'name' | 'notfall' | 'sprache' | 'karte' | 'alarm' | 'app' | 'blockiert' | 'loeschen';
const PARTS: Part[] = ['name', 'notfall', 'sprache', 'karte', 'alarm', 'app', 'blockiert', 'loeschen'];

/** Profil wie die Einstellungen einer App: Übersicht mit Bereichen, jede Zeile öffnet eine eigene kleine Seite. */
export default function ProfilePage() {
  const { teil } = useParams<{ teil?: string }>();
  if (teil && !PARTS.includes(teil as Part)) return <Navigate to="/profil" replace />;
  if (teil) return <ProfilePart part={teil as Part} />;
  return <ProfileOverview />;
}

function useContact() {
  const [contact, setContact] = useState<{ name: string; phone: string } | null>(null);
  useEffect(() => {
    void db().from('profile_private').select('*').maybeSingle().then(({ data }) => {
      setContact(data ? { name: data.emergency_contact_name ?? '', phone: data.emergency_contact_phone ?? '' } : { name: '', phone: '' });
    });
  }, []);
  return contact;
}

function ProfileOverview() {
  const { session, profile } = useAuth();
  const lang = useLang();
  const map = useMapSettings();
  const contact = useContact();
  const alarm = loadAlarm();
  const mapLabel = MAP_STYLE_OPTIONS.find((o) => o.id === map.style)?.label;
  const alarmLabel = alarm.sound ? `${TONE_LABELS[alarm.tone]} · ${Math.round(alarm.volume * 100)} %` : alarm.vibrate ? t('Nur Vibration') : t('Aus');
  const appLabel = platform === 'android' ? 'Android' : platform === 'ios' ? 'iPhone' : t('Browser');
  return (
    <div className="app with-nav">
      <PageHeader title={t('Profil')} />
      <ListBox>
        <ListRow to="/profil/name" title={<span style={{ fontSize: 19, fontWeight: 800 }}>{profile?.display_name}</span>} sub={`@${profile?.username} · ${session?.user.email ?? ''}`}>
          <span style={{ order: -1 }}><Avatar name={profile?.display_name ?? '?'} id={profile?.user_id} size={56} /></span>
        </ListRow>
      </ListBox>

      <SectionTitle>{t('Für Notfälle')}</SectionTitle>
      <ListBox>
        <ListRow to="/profil/notfall" icon="heart" color="#ff4d57" title={t('Notfallkontakt')} value={contact?.name || undefined}
          sub={contact?.phone ? t('{0} · sehen nur die Hunter bei SOS', { 0: contact.phone }) : t('Noch nicht eingetragen')} />
      </ListBox>

      <SectionTitle>{t('App')}</SectionTitle>
      <ListBox>
        <ListRow to="/profil/sprache" icon="globe" color="#60a5fa" title={t('Sprache')} value={LANGS.find((l) => l.id === lang)?.label} />
        <ListRow to="/profil/karte" icon="map" color="#34d399" title={t('Karte')} value={mapLabel ? t(mapLabel) : undefined} />
        <ListRow to="/profil/alarm" icon="volume" color="#f5b83d" title={t('Ton & Vibration')} value={alarmLabel} />
        <ListRow to="/profil/app" icon="phone" color="#c084fc" title={t('Handy-App')} value={appLabel} />
      </ListBox>

      <SectionTitle>{t('Hilfe')}</SectionTitle>
      <ListBox>
        <ListRow to="/hilfe" icon="help" title={t('So funktioniert Hunt Mode')} />
        <ListRow to="/datenschutz" icon="shield" title={t('Datenschutz')} />
        <ListRow to="/nutzungsbedingungen" icon="flag" title={t('Nutzungsbedingungen')} />
      </ListBox>

      <SectionTitle>{t('Konto')}</SectionTitle>
      <ListBox>
        <ListRow to="/profil/blockiert" icon="block" title={t('Blockierte Personen')} />
        <ListRow icon="logout" title={t('Abmelden')} onClick={() => void db().auth.signOut()} chevron={false} />
        <ListRow to="/profil/loeschen" icon="trash" color="#ff4d57" title={t('Konto löschen')} danger />
      </ListBox>
      <VersionTag />
    </div>
  );
}

function ProfilePart({ part }: { part: Part }) {
  const titles: Record<Part, string> = {
    name: t('Profil bearbeiten'), notfall: t('Notfallkontakt'), sprache: t('Sprache'), karte: t('Karte'),
    alarm: t('Ton & Vibration'), app: t('Handy-App'), blockiert: t('Blockierte Personen'), loeschen: t('Konto löschen'),
  };
  return (
    <div className="app">
      <PageHeader back="/profil" title={<span style={{ fontSize: 24 }}>{titles[part]}</span>} />
      {part === 'name' && <NameForm />}
      {part === 'notfall' && <ContactForm />}
      {part === 'sprache' && <LanguagePart />}
      {part === 'karte' && <div className="card stack"><MapSettingsBox /></div>}
      {part === 'alarm' && (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>{t('Gilt für dieses Handy, in jedem Spiel. Du kannst es auch im Spiel unter „Mehr“ ändern.')}</p>
          <AlarmSettingsBox />
        </div>
      )}
      {part === 'app' && <><UpdateBox /><div className="card stack"><NativeAppBox /></div></>}
      {part === 'blockiert' && <BlockedList />}
      {part === 'loeschen' && <DeleteAccount />}
    </div>
  );
}

function LanguagePart() {
  const { session } = useAuth();
  return (
    <div className="card stack">
      <p className="muted small" style={{ margin: 0 }}>{t('Gilt sofort für dieses Gerät und wird in deinem Profil gemerkt.')}</p>
      <LanguagePicker userId={session?.user.id} />
    </div>
  );
}

function NameForm() {
  const { session, profile, refresh } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const { error } = await db().from('profiles').update({ display_name: displayName.trim() }).eq('user_id', session!.user.id);
    setMsg(error ? { kind: 'error', text: errorText(error) } : { kind: 'success', text: t('Gespeichert.') });
    await refresh();
  }
  return (
    <form className="stack" onSubmit={save}>
      <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 6px' }}><Avatar name={displayName || '?'} id={profile?.user_id} size={84} /></div>
      <label className="field">
        {t('Anzeigename')}
        <input required maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </label>
      <p className="muted small" style={{ margin: 0 }}>{t('Sehen deine Freunde und die Leute in der Lobby. Im Spiel selbst bist du nur ein Buchstabe.')}</p>
      <ListBox>
        <ListRow icon="user" title={t('Benutzername')} value={`@${profile?.username ?? ''}`} sub={t('Damit finden dich Freunde. Kann man nicht ändern.')} />
        <ListRow icon="mail" title={t('E-Mail')} value={session?.user.email} />
      </ListBox>
      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
      <button className="primary block">{t('Speichern')}</button>
    </form>
  );
}

function ContactForm() {
  const { session, refresh } = useAuth();
  const contact = useContact();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { if (contact) { setName(contact.name); setPhone(contact.phone); } }, [contact]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const { error } = await db().from('profile_private').upsert({ user_id: session!.user.id, emergency_contact_name: name.trim(), emergency_contact_phone: phone.trim() });
    setMsg(error ? { kind: 'error', text: errorText(error) } : { kind: 'success', text: t('Gespeichert.') });
    await refresh();
  }
  return (
    <form className="stack" onSubmit={save}>
      <div className="card" style={{ display: 'flex', gap: 12, marginBottom: 0, background: 'rgba(255,77,87,.08)', borderColor: 'rgba(255,77,87,.25)' }}>
        <span style={{ color: '#ff6b73' }}><Icon name="shield" size={24} /></span>
        <div className="small">{t('Diese Person sehen nur die Hunter deines Spiels, und nur wenn jemand SOS drückt. Sonst niemand.')}</div>
      </div>
      <label className="field">
        {t('Name')}
        <input required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        {t('Telefonnummer')}
        <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
      <button className="primary block">{t('Speichern')}</button>
    </form>
  );
}

function DeleteAccount() {
  const [delText, setDelText] = useState('');
  const [delError, setDelError] = useState<string | null>(null);
  async function deleteAccount() {
    setDelError(null);
    const { error } = await db().rpc('delete_my_account');
    if (error) {
      setDelError(errorText(error));
      return;
    }
    await db().auth.signOut();
  }
  return (
    <div className="card stack" style={{ borderColor: 'var(--red)' }}>
      <strong>{t('Konto endgültig löschen?')}</strong>
      <span className="small muted">{t('Dein Profil, dein Notfallkontakt, deine Teilnahmen und alle Spiele, die du erstellt hast, werden sofort gelöscht. Das kann man nicht rückgängig machen.')}</span>
      <label className="field">
        {t('Zum Bestätigen LÖSCHEN eingeben')}
        <input value={delText} onChange={(e) => setDelText(e.target.value)} autoCapitalize="characters" />
      </label>
      {delError && <div className="notice error">{delError}</div>}
      <button className="danger block" disabled={delText.trim().toUpperCase() !== t('LÖSCHEN')} onClick={deleteAccount}>{t('Endgültig löschen')}</button>
    </div>
  );
}

/** Blockierte Personen: Liste mit „Aufheben“. */
function BlockedList() {
  const [list, setList] = useState<BlockedPerson[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { loadBlocks().then(setList).catch((e) => setErr(errorText(e))); }, []);
  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>{t('Von blockierten Personen siehst du keine Nachrichten, und sie können dir keine Freundschaftsanfrage schicken. Blockieren geht im Chat: lange auf eine Nachricht drücken.')}</p>
      {err && <div className="notice error">{err}</div>}
      {list === null && !err && <Loader inline />}
      {list?.length === 0 && <div className="card muted small">{t('Du hast niemanden blockiert.')}</div>}
      {list && list.length > 0 && (
        <ListBox>
          {list.map((b) => (
            <div key={b.user_id} className="lrow">
              <Avatar name={b.display_name} id={b.user_id} size={38} />
              <span className="spacer"><span className="t">{b.display_name}</span>{b.username && <span className="s">@{b.username}</span>}</span>
              <button type="button" className="small" onClick={async () => {
                try { await unblockUser(b.user_id); setList((l) => (l ?? []).filter((x) => x.user_id !== b.user_id)); } catch (e) { setErr(errorText(e)); }
              }}>{t('Aufheben')}</button>
            </div>
          ))}
        </ListBox>
      )}
    </div>
  );
}
