import { lazy, Suspense, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Icon from './components/Icon';
import { useAuth } from './lib/auth';
import { supabase } from './lib/supabase';
import GamePage from './pages/Game';
import HomePage from './pages/Home';
import GroupPage from './pages/Group';
import GroupsPage from './pages/Groups';
import FriendsPage from './pages/Friends';
import JoinPage from './pages/Join';
import IntroPage, { introSeen } from './pages/Intro';
import LanguageFirst from './pages/LanguageFirst';
import RunningGamePrompt from './components/RunningGamePrompt';
import { langChosen } from './i18n';
import PrivacyPage from './pages/Privacy';
import TermsPage from './pages/Terms';
import SimulationPage from './pages/Simulation';

import LoginPage from './pages/Login';
import NewGamePage from './pages/NewGame';
import NewPasswordPage from './pages/NewPassword';
import OnboardingPage from './pages/Onboarding';
import ProfilePage from './pages/Profile';
import RulesPage from './pages/Rules';
import SetupMissingPage from './pages/SetupMissing';
import Loader from './components/Loader';
import { t } from './i18n';

// Karte und Spielansicht (Leaflet) erst bei Bedarf laden.
const MapEditorPage = lazy(() => import('./pages/MapEditor'));
const PlayPage = lazy(() => import('./play/Play'));

export default function App() {
  const { loading, session, profile, hasEmergencyContact, recovering } = useAuth();
  const location = useLocation();
  // Untere Leiste nur auf den Hauptseiten; in Spiel, Karte und Erstellen stört sie.
  const showNav = ['/', '/freunde', '/gruppen', '/profil'].includes(location.pathname) || /^\/gruppen\//.test(location.pathname);
  const [introDone, setIntroDone] = useState(introSeen);
  const [langDone, setLangDone] = useState(langChosen);

  if (!supabase) return <SetupMissingPage />;
  if (!langDone && !location.pathname.startsWith('/datenschutz') && !location.pathname.startsWith('/nutzungsbedingungen')) return <LanguageFirst onDone={() => setLangDone(true)} />;
  if (loading) return <Loader />;
  if (recovering) return <NewPasswordPage />;
  if (!session) {
    return (
      <Routes>
        <Route path="/beitreten/:code" element={<LoginPage />} />
        <Route path="/datenschutz" element={<PrivacyPage />} />
        <Route path="/nutzungsbedingungen" element={<TermsPage />} />
        <Route path="/probespiel" element={<SimulationPage />} />
        <Route path="/hilfe" element={<IntroPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  if (!profile || !profile.age_confirmed || !hasEmergencyContact) {
    if (location.pathname === '/datenschutz') return <PrivacyPage />;
    if (location.pathname === '/nutzungsbedingungen') return <TermsPage />;
    return <OnboardingPage />;
  }
  if (!introDone && !location.pathname.startsWith('/beitreten/')) return <IntroPage onDone={() => setIntroDone(true)} />;

  return (
    <>
      <Suspense fallback={<Loader />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/neu" element={<NewGamePage />} />
        <Route path="/neu/eigenes" element={<NewGamePage />} />
        {/* Beitreten geht auf der Startseite; der alte Link führt dorthin. Einladungslinks mit Code bleiben. */}
        <Route path="/beitreten" element={<Navigate to="/" replace />} />
        <Route path="/beitreten/:code" element={<JoinPage />} />
        <Route path="/spiel/:id" element={<GamePage />} />
        <Route path="/spiel/:id/regeln" element={<RulesPage />} />
        <Route path="/spiel/:id/karte" element={<MapEditorPage />} />
        <Route path="/spiel/:id/live" element={<PlayPage />} />
        <Route path="/freunde" element={<FriendsPage />} />
        <Route path="/gruppen" element={<GroupsPage />} />
        <Route path="/gruppen/:id" element={<GroupPage />} />
        <Route path="/gruppe/:code" element={<GroupsPage />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route path="/profil/:teil" element={<ProfilePage />} />
        <Route path="/hilfe" element={<IntroPage />} />
        <Route path="/probespiel" element={<SimulationPage />} />
        <Route path="/datenschutz" element={<PrivacyPage />} />
        <Route path="/nutzungsbedingungen" element={<TermsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      {(showNav || /^\/spiel\/[^/]+\/?$/.test(location.pathname)) && <RunningGamePrompt />}
      {showNav && <nav className="nav">
        <NavLink to="/" end><Icon name="home" />{t('Start')}</NavLink>
        <NavLink to="/freunde"><Icon name="friends" />{t('Freunde')}</NavLink>
        <NavLink to="/gruppen"><Icon name="users" />{t('Gruppen')}</NavLink>
        <NavLink to="/profil"><Icon name="user" />{t('Profil')}</NavLink>
      </nav>}
    </>
  );
}
