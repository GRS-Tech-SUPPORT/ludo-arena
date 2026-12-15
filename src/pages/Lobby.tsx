import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Zap, UserPlus, KeyRound, Trophy, BarChart3, GraduationCap, Users, Gift, PlayCircle, MessagesSquare, Headset } from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { api, ApiError } from '../lib/api';
import { pct } from '../lib/format';
import { Button, Card, toast } from '../components/ui';
import { tierFromXp } from '../engine';

export default function Lobby() {
  const t = useT();
  const nav = useNavigate();
  const me = useAuth(s => s.me)!;
  const [activeGame, setActiveGame] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  useEffect(() => { void api.myActiveGame().then(setActiveGame).catch(() => {}); }, []);
  const s = me.stats;
  const cards = [
    { to: '/play', icon: Zap, title: t('lobby.playNow'), desc: t('lobby.playNowDesc'), accent: 'from-emerald/30 to-emerald/5', big: true },
    { to: '/play?private=1', icon: UserPlus, title: t('lobby.playFriend'), desc: t('lobby.playFriendDesc'), accent: 'from-gold/30 to-gold/5', big: true },
    { to: '/join', icon: KeyRound, title: t('lobby.join'), desc: t('lobby.joinDesc'), accent: 'from-blue-500/25 to-blue-500/5' },
    { to: '/tournaments', icon: Trophy, title: t('lobby.tournaments'), desc: t('lobby.tournamentsDesc'), accent: 'from-amber-500/25 to-amber-500/5' },
    { to: '/leaderboard', icon: BarChart3, title: t('lobby.leaderboard'), desc: t('lobby.leaderboardDesc'), accent: 'from-violet-500/25 to-violet-500/5' },
    { to: '/training', icon: GraduationCap, title: t('lobby.training'), desc: t('lobby.trainingDesc'), accent: 'from-cyan-500/25 to-cyan-500/5' },
    { to: '/community#lounge', icon: MessagesSquare, title: t('community.lounge'), desc: t('community.loungeCard'), accent: 'from-teal-500/25 to-teal-500/5' },
    { to: '/community#support', icon: Headset, title: t('community.support'), desc: t('community.supportCard'), accent: 'from-sky-500/25 to-sky-500/5' },
    { to: '/friends', icon: Users, title: t('lobby.friends'), desc: t('lobby.friendsDesc'), accent: 'from-pink-500/25 to-pink-500/5' },
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold">{t('lobby.hello', { name: me.profile.display_name.split(' ')[0] })}</h1>
      {activeGame && (
        <button onClick={() => nav(`/game/${activeGame}`)} className="flex w-full items-center gap-3 rounded-2xl bg-gold px-4 py-3 text-left font-bold text-night glow-gold">
          <PlayCircle className="size-6" /> {t('lobby.resume')}
        </button>
      )}
      <Card className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {[
          [t('stats.played'), s.games_played], [t('stats.wins'), s.wins], [t('stats.losses'), s.losses],
          [t('stats.winRate'), `${pct(s.wins, s.games_played)}%`], [`${t('stats.level')} · ${t(`tier.${tierFromXp(s.xp)}` as never)}`, `${s.level}`], [t('stats.rating'), s.rating],
        ].map(([k, v]) => (
          <div key={String(k)} className="text-center"><div className="text-xl font-black tabular-nums">{v}</div><div className="text-[11px] text-muted">{k}</div></div>
        ))}
        <div className="col-span-3 sm:col-span-6">
          <div className="mb-1 flex justify-between text-[11px] text-muted"><span>{t('stats.xp')} {s.xp}</span><span>{t('stats.level')} {s.level + 1}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-gradient-to-r from-emerald to-gold" style={{ width: `${((s.xp % 250) / 250) * 100}%` }} /></div>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c, i) => (
          <motion.div key={c.to} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}
            className={clsx(c.big && 'col-span-2 lg:col-span-2')} whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }}>
            <Link to={c.to} className={clsx('card relative flex h-full min-h-32 flex-col justify-between overflow-hidden bg-gradient-to-br p-4 transition hover:ring-1 hover:ring-white/20', c.accent)}>
              <c.icon className={clsx('text-white/90', c.big ? 'size-9' : 'size-7')} aria-hidden />
              <c.icon className="absolute -bottom-4 -right-4 size-28 text-white/5" aria-hidden />
              <div><div className={clsx('font-extrabold', c.big ? 'text-lg' : 'text-sm')}>{c.title}</div><div className="text-xs text-white/70">{c.desc}</div></div>
            </Link>
          </motion.div>
        ))}
      </div>
      <Card className="flex items-center gap-3">
        <Gift className="size-7 text-gold" aria-hidden />
        <div className="flex-1 text-sm"><div className="font-bold">{t('lobby.dailyBonus')}</div><div className="text-muted">{t('profile.walletNote')}</div></div>
        <Button variant="gold" loading={claiming} onClick={async () => {
          setClaiming(true);
          try {
            const r = await api.claimDaily();
            toast(r.granted ? `+ ${t('lobby.dailyBonus')}` : t('lobby.dailyClaimed'), r.granted ? 'success' : 'info');
            await useAuth.getState().refresh();
          } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setClaiming(false); }
        }}>{t('lobby.dailyBonus')}</Button>
      </Card>
    </div>
  );
}
