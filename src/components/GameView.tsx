import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { clsx } from 'clsx';
import { Bot, Clock, Crown, LogOut, MessageCircle, WifiOff } from 'lucide-react';
import { Board, COLOR_HEX, ColorSymbol } from './Board';
import { Dice } from './Dice';
import { Avatar, Button } from './ui';
import { useT } from '../lib/i18n';
import { mmss } from '../lib/format';
import { FINISH, type GameEvent, type GameState, type PlayerState } from '../engine';
import { play, playSteps, setMusic, vibrate } from '../lib/sound';
import { MuteButton } from './MuteButton';

export interface Reaction { id: string; playerId: string; emoji: string }

export interface GameViewProps {
  state: GameState;
  myId: string | null;
  pending: 'roll' | 'move' | null;
  deadline: number | null;
  onRoll: () => void;
  onMove: (token: number) => void;
  onLeave?: () => void;
  avatars?: Record<string, string | null>;
  away?: Set<string>;
  reactions?: Reaction[];
  connection?: 'online' | 'reconnecting' | 'offline';
  chatSlot?: ReactNode;
  reactionSlot?: ReactNode;
  onOpenChat?: () => void;
  unreadChat?: number;
  banner?: ReactNode;
}

function PlayerChip({ p, active, me, avatar, away, reaction, deadline }: {
  p: PlayerState; active: boolean; me: boolean; avatar?: string | null; away?: boolean; reaction?: Reaction; deadline: number | null;
}) {
  const t = useT();
  const home = p.tokens.filter(x => x === FINISH).length;
  const hex = COLOR_HEX[p.color];
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!active || !deadline) return; const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id); }, [active, deadline]);
  const left = active && deadline ? deadline - now : null;
  return (
    <div className={clsx('relative flex min-w-0 items-center gap-2 rounded-xl border px-2 py-1.5 transition',
      active ? 'border-gold/70 bg-gold/10' : 'border-white/10 bg-white/5', p.status !== 'active' && 'opacity-40')}>
      <div className="relative">
        <Avatar url={avatar} name={p.name} size={30} />
        <svg viewBox="-1 -1 2 2" className="absolute -bottom-1 -right-1 size-4 rounded-full" style={{ background: hex.main }} aria-hidden>
          <ColorSymbol color={p.color} cx={0} cy={0} r={0.5} />
        </svg>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 truncate text-xs font-semibold">
          {p.isBot && <Bot className="size-3.5 shrink-0 text-muted" aria-label={t('game.bot')} />}
          <span className="truncate">{me ? t('common.you') : p.name}</span>
          {away && <WifiOff className="size-3.5 shrink-0 text-red-400" aria-label={t('game.opponentAway', { name: p.name })} />}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          <Crown className="size-3" aria-hidden />{home}/4
          {left !== null && left > 0 && <span className={clsx('ml-auto flex items-center gap-0.5 tabular-nums', left < 6000 && 'text-red-400')}><Clock className="size-3" />{mmss(left)}</span>}
        </div>
      </div>
      <AnimatePresence>
        {reaction && (
          <motion.span key={reaction.id} initial={{ scale: 0, y: 0 }} animate={{ scale: 1.3, y: -18 }} exit={{ opacity: 0, y: -30 }}
            className="pointer-events-none absolute -top-2 right-1 text-2xl" aria-label={`${p.name} : ${reaction.emoji}`}>{reaction.emoji}</motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Texte d'état lisible pour les événements confirmés. */
export function describeEvents(events: GameEvent[], state: GameState, t: ReturnType<typeof useT>): string | null {
  const name = (id: string) => state.players.find(p => p.id === id)?.name ?? '?';
  for (const e of events) {
    if (e.type === 'move' && e.captured.length) return t('game.captured', { name: name(e.playerId) });
    if (e.type === 'pass' && e.reason === 'three_sixes') return t('game.threeSixes');
    if (e.type === 'pass' && e.reason === 'no_legal_move') return t('game.noMove');
    if (e.type === 'pass' && e.reason === 'timeout') return t('game.timeout');
    if (e.type === 'auto_move') return t('game.timeout');
    if (e.type === 'abandon') return t('game.abandoned', { name: name(e.playerId) });
  }
  return null;
}

/** Programme les pas (un par case) après `delayMs` et renvoie leur durée. */
function playStepsLater(delayMs: number, squares: number) {
  setTimeout(() => playSteps(squares), delayMs);
  return Math.min(Math.max(squares, 1), 12) * 95;
}

export function GameView(props: GameViewProps) {
  const { state, myId, pending, deadline, onRoll, onMove } = props;
  const t = useT();
  const current = state.players[state.currentIndex];
  const myTurn = current.id === myId && state.phase !== 'finished';
  const canRoll = myTurn && state.phase === 'awaiting_roll' && !pending;
  const [notice, setNotice] = useState<string | null>(null);
  const lastVersion = useRef(state.version);

  // Sons et messages sur les seuls événements confirmés.
  useEffect(() => {
    if (state.version === lastVersion.current) return;
    lastVersion.current = state.version;
    const msg = describeEvents(state.events, state, t);
    if (msg) { setNotice(msg); setTimeout(() => setNotice(n => (n === msg ? null : n)), 2200); }
    let delay = 0;
    const at = (ms: number, fn: () => void) => setTimeout(fn, ms);
    for (const e of state.events) {
      if (e.type === 'roll') {
        play('roll'); at(380, () => play('land', { gain: 0.6 }));
        if (e.dice === 6 && e.playerId === myId) { at(460, () => play('six')); vibrate('six'); }
        delay = 450;
      }
      if (e.type === 'move') {
        const d = delay;
        if (e.from < 0) at(d, () => play('exit'));
        else delay += playStepsLater(d, e.to - e.from);
        const end = delay + 40;
        if (e.captured.length) {
          at(end, () => play('capture'));
          if (e.playerId === myId) vibrate('capture');
          else if (e.captured.some(c => c.playerId === myId)) vibrate('captured');
        } else if (e.finishedToken) {
          at(end, () => play('home')); if (e.playerId === myId) vibrate('home');
        } else if (e.from >= 0) at(end, () => play('land', { gain: 0.5, rate: 1.1 }));
      }
    }
    if (state.phase !== 'finished' && state.players[state.currentIndex].id === myId && state.phase === 'awaiting_roll') {
      at(delay + 250, () => play('turn')); vibrate('turn');
    }
  }, [state, myId, t]);

  // Musique : thème de partie, puis thème de tension quand un joueur n'a plus qu'un pion à rentrer.
  const tense = state.players.some(p => p.status === 'active' && p.tokens.filter(x => x === FINISH).length >= 3);
  useEffect(() => { setMusic(state.phase === 'finished' ? null : tense ? 'tension' : 'game'); }, [tense, state.phase]);
  useEffect(() => () => setMusic('lobby'), []);

  // Tic-tac pendant les 5 dernières secondes de MON tour.
  useEffect(() => {
    if (!myTurn || !deadline) return;
    let last = -1;
    const id = setInterval(() => {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 5 && left >= 1 && left !== last) { last = left; play('tick', { rate: left <= 2 ? 1.15 : 1 }); if (left <= 2) vibrate('tick'); }
    }, 200);
    return () => clearInterval(id);
  }, [myTurn, deadline]);

  // Clavier : Espace/Entrée lance le dé ; 1-4 choisit un pion.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea')) return;
      if ((e.key === ' ' || e.key === 'Enter') && canRoll && !(e.target as HTMLElement)?.closest('button,[role=button]')) { e.preventDefault(); onRoll(); }
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && myTurn && state.phase === 'awaiting_move' && state.legalMoves.includes(n - 1) && !pending) onMove(n - 1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [canRoll, myTurn, state, pending, onRoll, onMove]);

  const lastReaction = useMemo(() => {
    const m = new Map<string, Reaction>();
    for (const r of props.reactions ?? []) m.set(r.playerId, r);
    return m;
  }, [props.reactions]);

  const status = state.phase === 'finished' ? t('game.over')
    : pending ? t('game.waitingServer')
    : myTurn ? (state.phase === 'awaiting_roll' ? t('game.yourTurn') : t('game.pickToken'))
    : t('game.turnOf', { name: current.name });

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-2 lg:flex-row lg:items-start lg:gap-4">
      <div className="flex w-full flex-col gap-2 lg:max-w-[min(78vh,720px)]">
        {props.connection && props.connection !== 'online' && (
          <div role="status" className="flex items-center gap-2 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
            <WifiOff className="size-4" /> {t('game.disconnected')}
          </div>
        )}
        {props.banner}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {state.players.map(p => (
            <PlayerChip key={p.id} p={p} active={p.id === current.id && state.phase !== 'finished'} me={p.id === myId}
              avatar={props.avatars?.[p.id]} away={props.away?.has(p.id)} reaction={lastReaction.get(p.id)} deadline={deadline} />
          ))}
        </div>
        <div className="relative rounded-2xl bg-night-2 p-1 shadow-2xl ring-1 ring-white/10">
          <Board state={state} myId={myId} selectable={!pending} onSelect={onMove} />
          <AnimatePresence>
            {notice && (
              <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                className="pointer-events-none absolute inset-x-0 top-[42%] mx-auto w-fit rounded-xl bg-night/90 px-4 py-2 text-sm font-bold text-gold shadow-xl ring-1 ring-gold/40">
                {notice}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Commandes : toujours visibles sous le plateau sur mobile, en colonne sur ordinateur */}
      <div className="sticky bottom-0 z-20 flex flex-col gap-2 rounded-2xl bg-night/95 p-2 backdrop-blur safe-bottom lg:static lg:w-80 lg:bg-transparent lg:p-0">
        <div className="flex items-center gap-3">
          <Dice value={state.dice} rolling={pending === 'roll'} size={64} highlight={canRoll} />
          <div className="min-w-0 flex-1">
            <div className={clsx('truncate text-sm font-bold', myTurn ? 'text-gold' : 'text-white')} aria-live="polite">{status}</div>
            <div className="mt-1.5 flex gap-2">
              <Button variant="gold" className="flex-1" onClick={onRoll} disabled={!canRoll} loading={pending === 'roll'}>
                {t('game.roll')}
              </Button>
              {props.onOpenChat && (
                <Button variant="ghost" onClick={props.onOpenChat} aria-label={t('game.chat')} className="relative px-3">
                  <MessageCircle className="size-5" />
                  {!!props.unreadChat && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-emerald text-[10px] font-bold text-night">{props.unreadChat}</span>}
                </Button>
              )}
              <MuteButton className="px-3" />
              {props.onLeave && state.phase !== 'finished' && (
                <Button variant="ghost" onClick={props.onLeave} aria-label={t('game.left')} className="px-3"><LogOut className="size-5" /></Button>
              )}
            </div>
          </div>
        </div>
        {props.reactionSlot}
        {props.chatSlot}
      </div>
    </div>
  );
}
