import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { createGame } from '../engine';
import { Board } from '../components/Board';
import { Link, Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Swords, Users, Trophy, PlayCircle, Video, GraduationCap } from 'lucide-react';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui';
import { useAuth } from '../store/auth';
import { useT } from '../lib/i18n';
import { APP, onlineConfigured } from '../config';
import { LanguageSwitch } from '../components/LanguageSwitch';

export default function Landing() {
  const t = useT();
  const { session, signIn, error } = useAuth();
  const [busy, setBusy] = useState(false);
  // Liens YouTube réglés dans l'administration (repli : variables de compilation).
  const [promo, setPromo] = useState<{ video: string | null; channel: string | null }>({ video: APP.youtubeVideoUrl, channel: APP.youtubeChannelUrl });
  useEffect(() => {
    void supabase?.from('app_settings').select('value').eq('key', 'promo_links').maybeSingle().then(({ data }) => {
      const v = data?.value as { video_url?: string | null; channel_url?: string | null } | undefined;
      if (v) setPromo({ video: v.video_url || APP.youtubeVideoUrl, channel: v.channel_url || APP.youtubeChannelUrl });
    });
  }, []);
  if (session) return <Navigate to="/lobby" replace />;
  const features = [
    { icon: Swords, text: t('landing.f1') },
    { icon: Users, text: t('landing.f2') },
    { icon: Trophy, text: t('landing.f3') },
  ];
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 size-[520px] -translate-x-1/2 rounded-full bg-blue-600/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 right-0 size-[420px] rounded-full bg-orange-500/10 blur-3xl" />
      <header className="safe-top flex items-center justify-between px-4 py-3 sm:px-8">
        <span className="text-xs font-black tracking-[0.25em] text-muted">LUDO ARENA</span>
        <LanguageSwitch />
      </header>
      <main className="relative mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-8 px-4 py-8 text-center lg:flex-row lg:text-left">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="flex flex-1 flex-col items-center gap-6 lg:items-start">
          <Logo size={110} />
          <div>
            <h1 className="text-4xl font-black tracking-tight sm:text-5xl">LUDO <span className="text-gold">ARENA</span></h1>
            <p className="mt-2 text-lg text-muted">{t('app.tagline')}</p>
          </div>
          <ul className="flex flex-col gap-2 text-sm">
            {features.map(f => <li key={f.text} className="flex items-center gap-2"><f.icon className="size-5 text-emerald" aria-hidden />{f.text}</li>)}
          </ul>
          <div className="flex w-full max-w-sm flex-col gap-3">
            {onlineConfigured ? (
              <Button className="h-13 bg-white text-night hover:bg-white/90" loading={busy} onClick={async () => { setBusy(true); await signIn(); setBusy(false); }}>
                <GoogleIcon /> {t('landing.cta')}
              </Button>
            ) : (
              <p role="status" className="rounded-xl bg-gold/10 px-3 py-2 text-sm text-gold">{t('landing.notConfigured')}</p>
            )}
            <Link to="/training" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/5">
              <GraduationCap className="size-4" />{t('landing.training')}
            </Link>
            {error && <p role="alert" className="text-sm text-red-400">{t('auth.failed')}</p>}
            <p className="text-xs text-muted">{t('landing.privacy')}</p>
          </div>
          {(promo.video || promo.channel) && (
            <div className="flex flex-wrap justify-center gap-3 text-sm">
              {promo.video && <a href={promo.video} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-gold hover:underline"><PlayCircle className="size-4" />{t('landing.video')}</a>}
              {promo.channel && <a href={promo.channel} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-muted hover:text-white"><Video className="size-4" />{t('landing.channel')}</a>}
            </div>
          )}
        </motion.div>
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 }} className="w-full max-w-md flex-1">
          <BoardPreview />
        </motion.div>
      </main>
      <footer className="safe-bottom px-4 py-4 text-center text-xs text-muted">{t('app.by')}</footer>
    </div>
  );
}

function BoardPreview() {
  // Aperçu du vrai plateau (logo GRS au centre), non interactif.
  const state = useMemo(() => {
    const g = createGame('classic', ['a', 'b', 'c', 'd'].map(id => ({ id, name: id })));
    g.players[0].tokens = [5, 20, -1, 56]; g.players[1].tokens = [12, -1, 52, -1];
    g.players[2].tokens = [3, 30, -1, -1]; g.players[3].tokens = [-1, 44, 8, -1];
    return g;
  }, []);
  return <div className="card glow-gold p-2" aria-hidden><Board state={state} myId={null} selectable={false} onSelect={() => {}} /></div>;
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
