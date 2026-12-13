/**
 * Géométrie du plateau 15×15 (coordonnées en cases, centre de case = +0.5).
 * Bleu en bas à gauche, rouge en haut à gauche, vert en haut à droite, jaune en bas à droite.
 */
import { BASE, FINISH, LAST_TRACK, START_OFFSET, TRACK_LENGTH, type Color } from './rules.ts';

type RC = [number, number]; // [row, col]

function buildLoop(): RC[] {
  const p: RC[] = [];
  for (let c = 1; c <= 5; c++) p.push([6, c]);
  for (let r = 5; r >= 0; r--) p.push([r, 6]);
  p.push([0, 7], [0, 8]);
  for (let r = 1; r <= 5; r++) p.push([r, 8]);
  for (let c = 9; c <= 14; c++) p.push([6, c]);
  p.push([7, 14], [8, 14]);
  for (let c = 13; c >= 9; c--) p.push([8, c]);
  for (let r = 9; r <= 14; r++) p.push([r, 8]);
  p.push([14, 7], [14, 6]);
  for (let r = 13; r >= 9; r--) p.push([r, 6]);
  for (let c = 5; c >= 0; c--) p.push([8, c]);
  p.push([7, 0], [6, 0]);
  // Rotation : la case absolue 0 est la case de départ bleue (13,6).
  return [...p.slice(39), ...p.slice(0, 39)];
}

export const TRACK_CELLS: RC[] = buildLoop();

export const HOME_COLUMNS: Record<Color, RC[]> = {
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};

export const BASE_CORNER: Record<Color, RC> = { blue: [9, 0], red: [0, 0], green: [0, 9], yellow: [9, 9] };

const FINISH_SPOT: Record<Color, [number, number]> = {
  blue: [8.15, 7.5], red: [7.5, 6.85], green: [6.85, 7.5], yellow: [7.5, 8.15],
};

export interface Point { x: number; y: number }

/** Position graphique (centre) d'un pion. */
export function tokenPoint(color: Color, progress: number, tokenIndex: number): Point {
  if (progress === BASE) {
    const [r0, c0] = BASE_CORNER[color];
    const dr = tokenIndex < 2 ? 2 : 4;
    const dc = tokenIndex % 2 === 0 ? 2 : 4;
    return { x: c0 + dc, y: r0 + dr };
  }
  if (progress === FINISH) {
    const [y, x] = FINISH_SPOT[color];
    const off = (tokenIndex - 1.5) * 0.28;
    const vertical = color === 'red' || color === 'yellow';
    return vertical ? { x, y: y + off } : { x: x + off, y };
  }
  if (progress > LAST_TRACK) {
    const [r, c] = HOME_COLUMNS[color][progress - LAST_TRACK - 1];
    return { x: c + 0.5, y: r + 0.5 };
  }
  const [r, c] = TRACK_CELLS[(START_OFFSET[color] + progress) % TRACK_LENGTH];
  return { x: c + 0.5, y: r + 0.5 };
}

/** Points intermédiaires d'un déplacement (pour l'animation case par case). */
export function pathPoints(color: Color, from: number, to: number, tokenIndex: number): Point[] {
  if (from === BASE) return [tokenPoint(color, 0, tokenIndex)];
  const pts: Point[] = [];
  for (let p = from + 1; p <= to; p++) pts.push(tokenPoint(color, p, tokenIndex));
  return pts;
}
