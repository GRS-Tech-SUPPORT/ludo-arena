import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Bell, Home, Gamepad2, Trophy, BarChart3, User, Settings, Users, Shield, Coins, MessagesSquare } from 'lucide-react';
import { useSupportUnread } from '../hooks/useCommunity';
import { clsx } from 'clsx';
import { Logo } from './Logo';
import { Avatar } from './ui';
import { useAuth } from '../store/auth';
import { useT } from '../lib/i18n';
import { usePresence } from '../hooks/usePresence';
import { useNotificationsLive } from '../hooks/useNotifications';
import { ConnectionBanner } from './ConnectionBanner';
import { MuteButton } from './MuteButton';

export function AppShell() {
  const t = useT();
  const me = useAuth(s => s.me);
  const nav = useNavigate();
  usePresence();
  const unread = useNotificationsLive();
  const supportUnread = useSupportUnread();
  const items = [
    { to: '/lobby', icon: Home, label: t('nav.home') },
    { to: '/play', icon: Gamepad2, label: t('nav.play') },
    { to: '/tournaments', icon: Trophy, label: t('nav.tournaments') },
    { to: '/leaderboard', icon: BarChart3, label: t('nav.leaderboard') },
    { to: '/profile', icon: User, label: t('nav.profile') },
  ];
  const extra = [
    { to: '/community', icon: MessagesSquare, label: t('community.title') },
    { to: '/friends', icon: Users, label: t('nav.friends') },
    { to: '/settings', icon: Settings, label: t('nav.settings') },
    ...(me && me.profile.role !== 'player' ? [{ to: '/admin', icon: Shield, label: t('nav.admin') }] : []),
  ];
  return (
    <div className="min-h-dvh lg:pl-64">
      <ConnectionBanner />
      {/* Barre latérale (ordinateur) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-white/10 bg-night-2/80 p-4 backdrop-blur lg:flex">
        <button onClick={() => nav('/lobby')} className="mb-6 text-left"><Logo size={44} withName /></button>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Navigation principale">
          {[...items, ...extra].map(i => (
            <NavLink key={i.to} to={i.to} className={({ isActive }) => clsx('flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition',
              isActive ? 'bg-emerald/15 text-emerald' : 'text-white/80 hover:bg-white/5')}>
              <i.icon className="size-5" aria-hidden />{i.label}
            </NavLink>
          ))}
        </nav>
        <p className="text-[11px] text-muted">© GRS — LUDO ARENA</p>
      </aside>

      {/* En-tête */}
      <header className="safe-top sticky top-0 z-30 border-b border-white/10 bg-night/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-3 sm:px-5">
          <button onClick={() => nav('/lobby')} className="lg:hidden" aria-label={t('nav.home')}><Logo size={30} /></button>
          <div className="flex-1" />
          {me && (
            <>
              <div className="flex items-center gap-1.5 rounded-full bg-gold/10 px-3 py-1.5 text-sm font-bold text-gold" title={t('profile.walletNote')}>
                <Coins className="size-4" aria-hidden /><span className="tabular-nums">{me.balance}</span>
              </div>
              <MuteButton className="p-2.5" />
              <NavLink to="/community" className="relative rounded-xl p-2.5 hover:bg-white/5" aria-label={`${t('community.title')}${supportUnread ? ` (${supportUnread})` : ''}`}>
                <MessagesSquare className="size-5" />
                {supportUnread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold">{supportUnread}</span>}
              </NavLink>
              <NavLink to="/notifications" className="relative rounded-xl p-2.5 hover:bg-white/5" aria-label={`${t('nav.notifications')} (${unread})`}>
                <Bell className="size-5" />
                {unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold">{unread > 99 ? '99+' : unread}</span>}
              </NavLink>
              {me.profile.role !== 'player' && (
                <NavLink to="/admin" className={({ isActive }) => clsx('flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold lg:hidden', isActive ? 'bg-gold text-night' : 'bg-gold/15 text-gold')} aria-label={t('nav.admin')}>
                  <Shield className="size-4" /><span className="hidden min-[380px]:inline">{t('nav.admin')}</span>
                </NavLink>
              )}
              <NavLink to="/settings" className="rounded-xl p-2.5 hover:bg-white/5 lg:hidden" aria-label={t('nav.settings')}><Settings className="size-5" /></NavLink>
              <NavLink to="/profile" className="flex items-center gap-2 rounded-full pr-1 hover:bg-white/5" aria-label={t('nav.profile')}>
                <Avatar url={me.profile.avatar_url} name={me.profile.username} size={34} ring="ring-2 ring-emerald/50" />
                <span className="hidden text-left text-xs sm:block">
                  <span className="block max-w-32 truncate font-semibold">{me.profile.display_name}</span>
                  <span className="text-muted">{t('stats.level')} {me.stats.level}</span>
                </span>
              </NavLink>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 pb-28 pt-4 sm:px-5 lg:pb-10">
        <Outlet />
      </main>

      {/* Navigation inférieure (mobile) */}
      <nav aria-label="Navigation principale" className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/10 bg-night/95 backdrop-blur lg:hidden">
        {items.map(i => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => clsx('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
            isActive ? 'text-emerald' : 'text-white/70')}>
            <i.icon className="size-5" aria-hidden />{i.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
