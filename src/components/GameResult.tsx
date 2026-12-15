import { motion } from 'framer-motion';
import { Trophy, RotateCcw, ListOrdered, Home } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect } from 'react';
import { Avatar, Button } from './ui';
import { COLOR_HEX } from './Board';
import { useT } from '../lib/i18n';
import { play, vibrate } from '../lib/sound';
import type { GameState } from '../engine';

export interface ResultRow { id: string; name: string; avatar?: string | null; placement: number; points?: number | null; xp?: number | null; rating?: number | null; abandoned?: boolean }

/** Écran de fin : résultat officiel (ou d'entraînement), points attribués et trois choix. */
export function GameResult({ state, myId, rows, official, onAgain, onDetails, onLobby, againLabel, againPending }: {
  state: GameState; myId: string | null; rows: ResultRow[]; official: boolean;
  onAgain: () => void; onDetails?: () => void; onLobby: () => void; againLabel?: string; againPending?: boolean;
}) {
  const t = useT();
  const mine = rows.find(r => r.id === myId);
  const won = mine?.placement === 1;
  useEffect(() => { play(won ? 'win' : 'lose'); if (won) vibrate('win'); }, [won]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-3 backdrop-blur-sm">
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} role="dialog" aria-modal="true" aria-label={t('game.over')}
        className="card safe-bottom w-full max-w-md p-5 text-center">
        <Trophy className={clsx('mx-auto size-14', won ? 'text-gold' : 'text-muted')} aria-hidden />
        <h2 className="mt-2 text-2xl font-black">{mine ? (won ? t('game.won') : t('game.lost')) : t('game.over')}</h2>
        <p className="text-xs uppercase tracking-widest text-muted">{official ? t('result.official') : t('training.title')} · {t('rules.version')} {state.rulesVersion}</p>
        <ol className="mt-4 space-y-2 text-left">
          {rows.sort((a, b) => a.placement - b.placement).map(r => {
            const color = state.players.find(p => p.id === r.id)?.color ?? 'blue';
            return (
              <li key={r.id} className={clsx('flex items-center gap-3 rounded-xl px-3 py-2', r.id === myId ? 'bg-emerald/15 ring-1 ring-emerald/40' : 'bg-white/5')}>
                <span className="w-6 text-center font-black tabular-nums">{r.placement}</span>
                <span className="size-2.5 rounded-full" style={{ background: COLOR_HEX[color].main }} aria-hidden />
                <Avatar url={r.avatar} name={r.name} size={28} />
                <span className="flex-1 truncate text-sm font-semibold">{r.name}{r.abandoned && <span className="ml-1 text-xs text-red-400">(abandon)</span>}</span>
                {official && r.points != null && (
                  <span className="text-right text-xs tabular-nums">
                    <span className="block font-bold text-gold">+{r.points} pts</span>
                    <span className="text-muted">+{r.xp} XP · {r.rating! >= 0 ? '+' : ''}{r.rating}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <div className="mt-5 grid gap-2">
          <Button variant="gold" onClick={onAgain} loading={againPending}><RotateCcw className="size-4" />{againLabel ?? t('result.again')}</Button>
          <div className="grid grid-cols-2 gap-2">
            {onDetails && <Button variant="ghost" onClick={onDetails}><ListOrdered className="size-4" />{t('result.details')}</Button>}
            <Button variant="ghost" onClick={onLobby} className={clsx(!onDetails && 'col-span-2')}><Home className="size-4" />{t('result.lobby')}</Button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
