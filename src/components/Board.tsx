import { createContext, memo, useContext, useId, useMemo, useRef } from 'react';

/** Préfixe d'identifiants SVG unique par plateau (évite les collisions de dégradés). */
const Pfx = createContext('b');
import { motion } from 'framer-motion';
import {
  TRACK_CELLS, HOME_COLUMNS, BASE_CORNER, SAFE_SQUARES, START_OFFSET, tokenPoint, pathPoints, BASE, LAST_TRACK,
  type Color, type GameState,
} from '../engine';
import { APP } from '../config';
import { useSettings } from '../store/settings';
import { useT } from '../lib/i18n';

export const COLOR_HEX: Record<Color, { main: string; light: string; dark: string }> = {
  blue: { main: '#3B82F6', light: '#93C5FD', dark: '#1D4ED8' },
  red: { main: '#EF4444', light: '#FCA5A5', dark: '#B91C1C' },
  green: { main: '#22C55E', light: '#86EFAC', dark: '#15803D' },
  yellow: { main: '#EAB308', light: '#FDE047', dark: '#A16207' },
};

/** Symbole associé à chaque couleur (accessibilité : la couleur n'est jamais le seul indice). */
export function ColorSymbol({ color, cx, cy, r, fill = '#fff' }: { color: Color; cx: number; cy: number; r: number; fill?: string }) {
  switch (color) {
    case 'blue': return <circle cx={cx} cy={cy} r={r * 0.75} fill={fill} />;
    case 'red': return <polygon points={`${cx},${cy - r} ${cx + r * 0.9},${cy + r * 0.7} ${cx - r * 0.9},${cy + r * 0.7}`} fill={fill} />;
    case 'green': return <rect x={cx - r * 0.7} y={cy - r * 0.7} width={r * 1.4} height={r * 1.4} rx={r * 0.15} fill={fill} />;
    case 'yellow': return <polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} fill={fill} />;
  }
}

function Star({ x, y }: { x: number; y: number }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? 0.16 : 0.36;
    return `${x + 0.5 + rr * Math.cos(a)},${y + 0.5 + rr * Math.sin(a)}`;
  }).join(' ');
  return <polygon points={pts} fill="#94A3B8" opacity={0.85} />;
}

const BoardBackground = memo(function BoardBackground() {
  const P = useContext(Pfx);
  const startCell = (c: Color) => TRACK_CELLS[START_OFFSET[c]];
  const colorOfStart = new Map<string, Color>((['blue', 'red', 'green', 'yellow'] as Color[]).map(c => [startCell(c).join(','), c]));
  return (
    <g>
      <rect x={0} y={0} width={15} height={15} rx={0.5} fill="#0B1222" />
      {(Object.keys(BASE_CORNER) as Color[]).map(c => {
        const [r, col] = BASE_CORNER[c];
        return (
          <g key={c}>
            <rect x={col + 0.08} y={r + 0.08} width={5.84} height={5.84} rx={0.45} fill={`url(#${P}g-${c})`} />
            <rect x={col + 0.9} y={r + 0.9} width={4.2} height={4.2} rx={0.45} fill="#0F172A" opacity={0.92} />
            {[0, 1, 2, 3].map(i => {
              const p = tokenPoint(c, BASE, i);
              return <circle key={i} cx={p.x} cy={p.y} r={0.62} fill="none" stroke={COLOR_HEX[c].main} strokeWidth={0.08} opacity={0.75} />;
            })}
            <ColorSymbol color={c} cx={col + 3} cy={r + 3} r={0.32} fill={COLOR_HEX[c].main} />
          </g>
        );
      })}
      {TRACK_CELLS.map(([r, c], i) => {
        const sc = colorOfStart.get(`${r},${c}`);
        return (
          <g key={`t${i}`}>
            <rect x={c + 0.04} y={r + 0.04} width={0.92} height={0.92} rx={0.14}
              fill={sc ? COLOR_HEX[sc].main : '#E2E8F0'} opacity={sc ? 0.95 : 0.92} />
            {SAFE_SQUARES.has(i) && !sc && <Star x={c} y={r} />}
            {sc && <ColorSymbol color={sc} cx={c + 0.5} cy={r + 0.5} r={0.22} fill="#fff" />}
          </g>
        );
      })}
      {(Object.keys(HOME_COLUMNS) as Color[]).map(col => HOME_COLUMNS[col].map(([r, c], i) => (
        <rect key={`${col}${i}`} x={c + 0.04} y={r + 0.04} width={0.92} height={0.92} rx={0.14} fill={COLOR_HEX[col].main} opacity={0.88} />
      )))}
      <polygon points="6,9 9,9 7.5,7.5" fill={COLOR_HEX.blue.main} />
      <polygon points="6,6 6,9 7.5,7.5" fill={COLOR_HEX.red.main} />
      <polygon points="6,6 9,6 7.5,7.5" fill={COLOR_HEX.green.main} />
      <polygon points="9,6 9,9 7.5,7.5" fill={COLOR_HEX.yellow.main} />
      <circle cx={7.5} cy={7.5} r={1.25} fill="#0F172A" stroke="#F59E0B" strokeWidth={0.06} />
      {/* Logo GRS : maître du jeu, au centre du plateau */}
      <image href={APP.logo} x={6.45} y={6.95} width={2.1} height={1.1} preserveAspectRatio="xMidYMid meet" />
    </g>
  );
});

interface TokenProps {
  color: Color; index: number; progress: number; offset: { dx: number; dy: number };
  legal: boolean; onSelect?: () => void; label: string; animate: boolean;
}

function Token({ color, index, progress, offset, legal, onSelect, label, animate }: TokenProps) {
  const P = useContext(Pfx);
  const prev = useRef(progress);
  const target = tokenPoint(color, progress, index);
  let frames: { x: number[]; y: number[] } | null = null;
  if (animate && prev.current !== progress && progress > prev.current && prev.current !== BASE && progress - prev.current <= 6) {
    const pts = pathPoints(color, prev.current, progress, index);
    frames = { x: pts.map(p => p.x + offset.dx), y: pts.map(p => p.y + offset.dy) };
  }
  prev.current = progress;
  const x = target.x + offset.dx, y = target.y + offset.dy;
  const hex = COLOR_HEX[color];
  return (
    <motion.g
      initial={false}
      animate={frames ? { x: frames.x, y: frames.y } : { x, y }}
      transition={animate ? { duration: frames ? 0.12 * frames.x.length : 0.25, ease: 'easeInOut' } : { duration: 0 }}
      role={legal ? 'button' : undefined}
      tabIndex={legal ? 0 : -1}
      aria-label={label}
      onClick={legal ? onSelect : undefined}
      onKeyDown={legal ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(); } } : undefined}
      style={{ cursor: legal ? 'pointer' : 'default', outline: 'none' }}
      className="ludo-token"
    >
      {/* zone tactile élargie */}
      <circle r={0.62} fill="transparent" />
      {legal && <circle r={0.5} fill="none" stroke="#F59E0B" className="legal-ring" />}
      <ellipse cx={0.04} cy={0.12} rx={0.36} ry={0.3} fill="#000" opacity={0.35} />
      <circle r={0.36} fill={`url(#${P}tok-${color})`} stroke={legal ? '#F59E0B' : hex.dark} strokeWidth={legal ? 0.09 : 0.05} />
      <ColorSymbol color={color} cx={0} cy={0} r={0.15} fill="#fff" />
      {legal && <polygon points="-0.14,-0.72 0.14,-0.72 0,-0.52" fill="#F59E0B" />}
    </motion.g>
  );
}

export interface BoardProps {
  state: GameState;
  /** Joueur local autorisé à choisir un pion (null en spectateur). */
  myId: string | null;
  selectable: boolean;
  onSelect: (token: number) => void;
}

export function Board({ state, myId, selectable, onSelect }: BoardProps) {
  const animations = useSettings(s => s.animations);
  const t = useT();
  const P = useId().replace(/:/g, '');
  const current = state.players[state.currentIndex];
  const legal = new Set(selectable && current.id === myId && state.phase === 'awaiting_move' ? state.legalMoves : []);

  // Décalage des pions partageant une case
  const offsets = useMemo(() => {
    const groups = new Map<string, { pid: string; i: number }[]>();
    for (const p of state.players) {
      if (p.status !== 'active') continue;
      p.tokens.forEach((prog, i) => {
        if (prog === BASE || prog > LAST_TRACK + 5) return;
        const pt = tokenPoint(p.color, prog, i);
        const k = `${pt.x},${pt.y}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push({ pid: p.id, i });
      });
    }
    const out = new Map<string, { dx: number; dy: number }>();
    for (const g of groups.values()) {
      g.forEach((e, n) => {
        const d = g.length === 1 ? { dx: 0, dy: 0 } : { dx: ((n % 2) - 0.5) * 0.32, dy: (Math.floor(n / 2) - (g.length > 2 ? 0.5 : 0)) * 0.32 };
        out.set(`${e.pid}:${e.i}`, d);
      });
    }
    return out;
  }, [state]);

  // Les pions sélectionnables sont dessinés en dernier (au-dessus).
  const tokens = state.players.flatMap(p => p.status === 'active'
    ? p.tokens.map((prog, i) => ({ p, prog, i, legal: p.id === current.id && legal.has(i) }))
    : []).sort((a, b) => Number(a.legal) - Number(b.legal));

  return (
    <svg viewBox="-0.1 -0.1 15.2 15.2" className="block h-auto w-full select-none" role="group" aria-label="Plateau">
      <defs>
        {(Object.keys(COLOR_HEX) as Color[]).map(c => (
          <g key={c}>
            <linearGradient id={`${P}g-${c}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={COLOR_HEX[c].main} /><stop offset="1" stopColor={COLOR_HEX[c].dark} />
            </linearGradient>
            <radialGradient id={`${P}tok-${c}`} cx="0.35" cy="0.3" r="0.8">
              <stop offset="0" stopColor={COLOR_HEX[c].light} /><stop offset="0.55" stopColor={COLOR_HEX[c].main} /><stop offset="1" stopColor={COLOR_HEX[c].dark} />
            </radialGradient>
          </g>
        ))}
      </defs>
      <Pfx.Provider value={P}>
      <BoardBackground />
      {tokens.map(({ p, prog, i, legal: isLegal }) => (
        <Token key={`${p.id}:${i}`} color={p.color} index={i} progress={prog}
          offset={offsets.get(`${p.id}:${i}`) ?? { dx: 0, dy: 0 }} legal={isLegal} animate={animations}
          onSelect={() => onSelect(i)}
          label={`${t(`color.${p.color}` as never)} ${i + 1}${isLegal ? ` — ${t('game.pickToken')}` : ''}`} />
      ))}
      </Pfx.Provider>
    </svg>
  );
}
