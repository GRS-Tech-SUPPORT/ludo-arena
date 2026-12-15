import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, GraduationCap, Swords, Users, BookOpen, MessageCircle } from 'lucide-react';
import { clsx } from 'clsx';
import { createGame, chooseMove, GameAuthority, secureDice, type Difficulty, type GameMode, type GameState } from '../engine';
import { GameView } from '../components/GameView';
import { GameResult } from '../components/GameResult';
import { Button, Card, Modal, PageTitle } from '../components/ui';
import { useT } from '../lib/i18n';
import { useAuth } from '../store/auth';
import { useSettings } from '../store/settings';
import { supabase } from '../lib/supabase';
import { uuid } from '../lib/format';
import { Logo } from '../components/Logo';

const ME = 'me';

/** Entraînement local contre l'ordinateur : même moteur et même contrat d'autorité que le jeu en ligne. */
export default function Training() {
  const t = useT();
  const nav = useNavigate();
  const me = useAuth(s => s.me);
  const tutorialDone = useSettings(s => s.tutorialDone);
  const [setup, setSetup] = useState<{ mode: GameMode; difficulty: Difficulty } | null>(null);
  const [mode, setMode] = useState<GameMode>('duel');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [rules, setRules] = useState(false);

  if (!setup) {
    return (
      <div className="mx-auto max-w-xl px-3 py-4">
        {!me && <div className="mb-4"><Logo size={48} withName /></div>}
        <PageTitle right={<Button variant="ghost" onClick={() => setRules(true)}><BookOpen className="size-4" />{t('rules.title')}</Button>}>{t('training.title')}</PageTitle>
        <p className="mb-4 rounded-xl bg-white/5 px-3 py-2 text-sm text-muted">{t('training.note')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {([['duel', Swords, t('mode.duel')], ['classic', Users, t('mode.classic')]] as const).map(([m, Icon, label]) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
              className={clsx('card flex items-center gap-3 p-4 text-left', mode === m && 'ring-2 ring-emerald')}>
              <Icon className="size-7 text-emerald" aria-hidden /><span className="font-bold">{label}</span>
            </button>
          ))}
        </div>
        <p className="mb-2 mt-5 text-sm text-muted">{t('training.difficulty')}</p>
        <div className="grid grid-cols-3 gap-2">
          {(['easy', 'normal', 'hard'] as const).map(d => (
            <button key={d} onClick={() => setDifficulty(d)} aria-pressed={difficulty === d}
              className={clsx('min-h-12 rounded-xl text-sm font-semibold', difficulty === d ? 'bg-emerald text-night' : 'bg-white/5')}>{t(`training.${d}`)}</button>
          ))}
        </div>
        <div className="mt-6 grid gap-2">
          <Button className="h-12" onClick={() => setSetup({ mode, difficulty })}><Bot className="size-4" />{t('training.start')}</Button>
          <Button variant="outline" className="h-12" onClick={() => { useSettings.getState().set({ tutorialDone: false }); setSetup({ mode: 'duel', difficulty: 'easy' }); }}>
            <GraduationCap className="size-4" />{t('training.tutorial')}
          </Button>
        </div>
        <Modal open={rules} onClose={() => setRules(false)} title={t('rules.title')}><p className="text-sm leading-relaxed">{t('rules.body')}</p></Modal>
      </div>
    );
  }
  return <TrainingGame key={JSON.stringify(setup)} {...setup} tutorial={!tutorialDone} onExit={() => (me ? nav('/lobby') : nav('/'))} onAgain={() => setSetup(null)} />;
}

function TrainingGame({ mode, difficulty, tutorial, onExit, onAgain }: { mode: GameMode; difficulty: Difficulty; tutorial: boolean; onExit: () => void; onAgain: () => void }) {
  const t = useT();
  const me = useAuth(s => s.me);
  const myName = me?.profile.username ?? t('common.you');
  const bots = mode === 'duel' ? 1 : 3;
  const auth = useRef<GameAuthority>(null as unknown as GameAuthority);
  if (!auth.current) {
    auth.current = new GameAuthority(createGame(mode, [{ id: ME, name: myName },
      ...Array.from({ length: bots }, (_, i) => ({ id: `bot${i}`, name: `${t('game.bot')} ${i + 1}`, isBot: true }))]), secureDice);
  }
  const [state, setState] = useState<GameState>(auth.current.state);
  const [pending, setPending] = useState<'roll' | 'move' | null>(null);
  const [tutoStep, setTutoStep] = useState(tutorial ? 0 : -1);
  const started = useRef(Date.now());
  const saved = useRef(false);
  const tuto = ['tuto.goal', 'tuto.roll', 'tuto.move', 'tuto.capture'] as const;

  const submit = useCallback((action: Parameters<GameAuthority['submit']>[0]['action']) => {
    const res = auth.current.submit({ requestId: uuid(), expectedVersion: auth.current.state.version, action });
    setState(res.state);
    return res;
  }, []);

  const roll = useCallback(() => {
    setPending('roll');
    setTimeout(() => { submit({ kind: 'roll', playerId: ME }); setPending(null); if (tutoStep === 1) setTutoStep(2); }, 550);
  }, [submit, tutoStep]);

  const move = useCallback((token: number) => {
    submit({ kind: 'move', playerId: ME, token });
    if (tutoStep === 2) setTutoStep(3);
  }, [submit, tutoStep]);

  // Tours des adversaires automatisés
  useEffect(() => {
    if (state.phase === 'finished') return;
    const cur = state.players[state.currentIndex];
    if (!cur.isBot) return;
    const id = setTimeout(() => {
      if (state.phase === 'awaiting_roll') { setPending('roll'); setTimeout(() => { submit({ kind: 'roll', playerId: cur.id }); setPending(null); }, 450); }
      else submit({ kind: 'move', playerId: cur.id, token: chooseMove(state, difficulty) });
    }, 450);
    return () => clearTimeout(id);
  }, [state, difficulty, submit]);

  // Résultat d'entraînement enregistré séparément des statistiques officielles
  useEffect(() => {
    if (state.phase !== 'finished' || saved.current) return;
    saved.current = true;
    if (supabase && me) {
      void supabase.from('training_results').insert({ player_id: me.profile.id, mode, difficulty, won: state.winnerId === ME,
        duration_seconds: Math.round((Date.now() - started.current) / 1000) });
    }
  }, [state.phase, state.winnerId, me, mode, difficulty]);

  return (
    <div className="px-2 py-2 sm:px-4">
      <GameView state={state} myId={ME} pending={pending} deadline={null} onRoll={roll} onMove={move} onLeave={onExit}
        banner={<div className="flex items-center gap-2 rounded-xl bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200"><Bot className="size-4" />{t('training.title')} · {t(`training.${difficulty}`)}</div>}
        chatSlot={<p className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs text-muted"><MessageCircle className="size-4 shrink-0" aria-hidden />{t('chat.trainingNote')}</p>} />
      <AnimatePresence>
        {tutoStep >= 0 && tutoStep < tuto.length && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="dialog" aria-label={t('training.tutorial')}
            className="fixed inset-x-3 top-20 z-40 mx-auto max-w-md">
            <Card className="glow-gold">
              <p className="text-xs font-bold uppercase tracking-widest text-gold">{t('training.tutorial')} · {tutoStep + 1}/{tuto.length}</p>
              <p className="mt-1 text-sm">{t(tuto[tutoStep])}</p>
              <div className="mt-3 flex gap-2">
                <Button className="flex-1" onClick={() => {
                  const next = tutoStep + 1;
                  // Les étapes « lancer » et « déplacer » avancent aussi en jouant réellement.
                  setTutoStep(next >= tuto.length ? -1 : next);
                  if (next >= tuto.length) useSettings.getState().set({ tutorialDone: true });
                }}>{t('tuto.next')}</Button>
                <Button variant="ghost" onClick={() => { setTutoStep(-1); useSettings.getState().set({ tutorialDone: true }); }}>{t('tuto.skip')}</Button>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
      {state.phase === 'finished' && (
        <GameResult state={state} myId={ME} official={false}
          rows={state.ranking.map((id, i) => ({ id, name: state.players.find(p => p.id === id)!.name, placement: i + 1 }))}
          onAgain={onAgain} onLobby={onExit} />
      )}
    </div>
  );
}
