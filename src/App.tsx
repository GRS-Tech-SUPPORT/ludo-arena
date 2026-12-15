import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './store/auth';
import { useSettings } from './store/settings';
import { AppShell } from './components/AppShell';
import { Spinner, Toasts } from './components/ui';
import { Logo } from './components/Logo';
import { UpdatePrompt } from './components/UpdatePrompt';
import { onlineConfigured } from './config';
import Landing from './pages/Landing';
import { initAudio, setMusic } from './lib/sound';
import { GrsBackground } from './components/GrsBackground';

initAudio();

/** Musique d'ambiance hors partie (le plateau choisit lui-même sa musique). */
function MusicRouter() {
  const { pathname } = useLocation();
  useEffect(() => { if (!pathname.includes('/game/')) setMusic('lobby'); }, [pathname]);
  return null;
}

// Chargement progressif des écrans
const AuthCallback = lazy(() => import('./pages/AuthCallback'));
const Lobby = lazy(() => import('./pages/Lobby'));
const Play = lazy(() => import('./pages/Play'));
const JoinRoom = lazy(() => import('./pages/JoinRoom'));
const Room = lazy(() => import('./pages/Room'));
const OnlineGame = lazy(() => import('./pages/OnlineGame'));
const Training = lazy(() => import('./pages/Training'));
const Tournaments = lazy(() => import('./pages/Tournaments'));
const TournamentDetail = lazy(() => import('./pages/TournamentDetail'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Profile = lazy(() => import('./pages/Profile'));
const PublicProfile = lazy(() => import('./pages/Profile').then(m => ({ default: m.PublicProfile })));
const Friends = lazy(() => import('./pages/Friends'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Settings = lazy(() => import('./pages/Settings'));
const Community = lazy(() => import('./pages/Community'));
const Admin = lazy(() => import('./pages/Admin'));
const AdminPlayer = lazy(() => import('./pages/Admin').then(m => ({ default: m.AdminPlayer })));
const NotFound = lazy(() => import('./pages/NotFound'));

function Splash() {
  return <div className="grid min-h-dvh place-items-center"><div className="flex flex-col items-center gap-3"><Logo size={90} /><Spinner /></div></div>;
}

function RequireAuth() {
  const { ready, session, me } = useAuth();
  const loc = useLocation();
  if (!onlineConfigured) return <Navigate to="/" replace />;
  if (!ready) return <Splash />;
  if (!session) return <Navigate to="/" replace state={{ from: loc.pathname }} />;
  if (!me) return <Splash />;
  return <AppShell />;
}

function MaybeShell() {
  const session = useAuth(s => s.session);
  const me = useAuth(s => s.me);
  return session && me ? <AppShell /> : <Outlet />;
}

export default function App() {
  const init = useAuth(s => s.init);
  const animations = useSettings(s => s.animations);
  const lang = useSettings(s => s.language);
  useEffect(() => { init(); }, [init]);
  useEffect(() => { document.documentElement.classList.toggle('reduce-motion', !animations); }, [animations]);
  useEffect(() => { document.documentElement.lang = lang === 'ht' ? 'ht' : lang; }, [lang]);
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <GrsBackground />
      <MusicRouter />
      <Toasts />
      <UpdatePrompt />
      <Suspense fallback={<Splash />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route element={<MaybeShell />}><Route path="/training" element={<Training />} /></Route>
          <Route element={<RequireAuth />}>
            <Route path="/lobby" element={<Lobby />} />
            <Route path="/play" element={<Play />} />
            <Route path="/join" element={<JoinRoom />} />
            <Route path="/join/:code" element={<JoinRoom />} />
            <Route path="/room/:id" element={<Room />} />
            <Route path="/game/:id" element={<OnlineGame />} />
            <Route path="/tournaments" element={<Tournaments />} />
            <Route path="/tournaments/:id" element={<TournamentDetail />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/u/:id" element={<PublicProfile />} />
            <Route path="/friends" element={<Friends />} />
            <Route path="/community" element={<Community />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/admin/player/:id" element={<AdminPlayer />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
