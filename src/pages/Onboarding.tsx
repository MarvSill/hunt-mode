import { useLayoutEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { clearDraft, setDraft, takeDraft, useDraft } from '../lib/draft';
import { db, errorText } from '../lib/supabase';
import { defaultConfig } from '../shared/config';
import { t } from '../i18n';
import LanguagePicker from '../components/LanguagePicker';

export const CONSENT_VERSION = '2026-10';
const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

export default function OnboardingPage() {
  const { session, profile, refresh } = useAuth();
  const minAge = defaultConfig().safety.min_age;
  // Eingaben je Konto merken, damit sie beim Lesen des Datenschutzes oder beim Sprachwechsel bleiben.
  const form = `profil-${session?.user.id ?? ''}`;
  const [username, setUsername] = useDraft(form, 'username', profile?.username ?? '');
  const [displayName, setDisplayName] = useDraft(form, 'displayName', profile?.display_name ?? '');
  const [age, setAge] = useDraft<'minor' | 'adult' | null>(form, 'age', profile?.age_confirmed ? (profile.is_adult ? 'adult' : 'minor') : null);
  const [contactName, setContactName] = useDraft(form, 'contactName', '');
  const [contactPhone, setContactPhone] = useDraft(form, 'contactPhone', '');
  const [consent, setConsent] = useDraft(form, 'consent', false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Zurück vom Datenschutz: an dieselbe Stelle im Formular.
  useLayoutEffect(() => {
    const y = takeDraft<number>(form, 'scroll');
    if (y !== undefined) window.scrollTo(0, y);
  }, [form]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const uname = username.trim().toLowerCase();
    if (!USERNAME_RE.test(uname)) {
      setError(t('Benutzername: 3 bis 20 Zeichen, nur a-z, 0-9, Punkt und Unterstrich.'));
      return;
    }
    if (!age) {
      setError(t('Bitte wähle dein Alter. Mitspielen ist erst ab {0} Jahren möglich.', { 0: minAge }));
      return;
    }
    if (!consent) {
      setError(t('Bitte bestätige die Regeln zu Nutzung, Datenschutz und Standort.'));
      return;
    }
    setBusy(true);
    try {
      const userId = session!.user.id;
      const p = await db()
        .from('profiles')
        .upsert({ user_id: userId, username: uname, display_name: displayName.trim(), age_confirmed: true, is_adult: age === 'adult' });
      if (p.error) throw p.error;
      const c = await db()
        .from('profile_private')
        .upsert({ user_id: userId, emergency_contact_name: contactName.trim(), emergency_contact_phone: contactPhone.trim() });
      if (c.error) throw c.error;
      const k = await db()
        .from('consents')
        .upsert(
          (['agb', 'datenschutz', 'standort'] as const).map((kind) => ({ user_id: userId, kind, version: CONSENT_VERSION })),
          { onConflict: 'user_id,kind,version', ignoreDuplicates: true },
        );
      if (k.error) throw k.error;
      clearDraft(form);
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <div className="hero">
        <div className="brand" style={{ fontSize: 13 }}>{t('Willkommen bei Hunt Mode')}</div>
        <h1>{t('Dein Profil')}</h1>
        <p>{t('Nur einmal ausfüllen, dann kann es losgehen.')}</p>
      </div>
      <div style={{ marginBottom: 12 }}><LanguagePicker userId={session?.user.id} /></div>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t('Benutzername (zum Finden und Einladen)')}
          <input
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={t('z. B. fuchs_92')}
            autoCapitalize="none"
            autoCorrect="off"
          />
        </label>
        <label className="field">
          {t('Anzeigename')}
          <input required maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </label>

        <div className="section-title" style={{ marginBottom: 0 }}>{t('Alter')}</div>
        <div className="choice" role="radiogroup" aria-label={t('Alter')}>
          <label>
            <input type="radio" name="age" checked={age === 'minor'} onChange={() => { setAge('minor'); setError(null); }} />
            <span>{t('{0} bis 17 Jahre', { 0: minAge })}</span>
          </label>
          <label>
            <input type="radio" name="age" checked={age === 'adult'} onChange={() => { setAge('adult'); setError(null); }} />
            <span>{t('18 oder älter')}</span>
          </label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {age === 'minor' ? t('Bitte spiele nur mit Einverständnis deiner Eltern.') : t('Mitspielen ist ab {0} Jahren möglich.', { 0: minAge })}
        </p>

        <div className="section-title" style={{ marginBottom: 0 }}>{t('Notfallkontakt')}</div>
        <p className="muted small">{t('Nur bei einem Notfall sehen ihn die Hunter deines Spiels.')}</p>
        <label className="field">
          {t('Name')}
          <input required maxLength={80} value={contactName} onChange={(e) => setContactName(e.target.value)} />
        </label>
        <label className="field">
          {t('Telefonnummer')}
          <input
            required
            type="tel"
            minLength={5}
            maxLength={30}
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            placeholder="+41 79 123 45 67"
          />
        </label>

        <div className="section-title" style={{ marginBottom: 0 }}>{t('Regeln')}</div>
        <label className="check box">
          <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setError(null); }} />
          <span>
            {t('Ich akzeptiere die')} <Link to="/nutzungsbedingungen" onClick={() => setDraft(form, 'scroll', window.scrollY)}>{t('Nutzungsbedingungen')}</Link> {t('und den')} <Link to="/datenschutz" onClick={() => setDraft(form, 'scroll', window.scrollY)}>{t('Datenschutz')}</Link>{t('. Mein Standort wird nur während laufender Spiele erfasst und 30 Tage nach Spielende automatisch gelöscht, ausser ein Spiel wird für immer behalten. Teilnahme auf eigenes Risiko; Gesetze und Verkehrsregeln gelten immer.')}
          </span>
        </label>

        {error && <div className="notice error">{error}</div>}
        <button className="primary block" disabled={busy}>{t('Speichern und weiter')}</button>
        <button type="button" className="ghost" onClick={() => { clearDraft(form); void db().auth.signOut(); }}>
          {t('Abmelden')}
        </button>
      </form>
    </div>
  );
}
