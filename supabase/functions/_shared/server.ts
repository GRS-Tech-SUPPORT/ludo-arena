// Utilitaires communs aux Edge Functions (Deno). La clé service_role n'existe QUE dans
// l'environnement des fonctions Supabase (SUPABASE_SERVICE_ROLE_KEY, injectée automatiquement).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  createGame, applyRoll, applyMove, applyAbandon, applyTimeout, secureDice, RuleError, COLORS,
  type GameState, type GameMode, type Color,
} from './engine/index.ts';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '*').split(',').map(s => s.trim());

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : (ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]);
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } });
}

export function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export class HttpError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

/** Vérifie le JWT du joueur et l'état du compte (actif, non suspendu). */
export async function requireUser(req: Request, db: SupabaseClient): Promise<{ id: string }> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'not_authenticated');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'not_authenticated');
  const { data: p } = await db.from('profiles').select('status, suspended_until').eq('id', data.user.id).single();
  if (!p) throw new HttpError(403, 'profile_missing');
  if (p.status === 'deleted') throw new HttpError(403, 'account_deleted');
  if (p.status === 'suspended' && (!p.suspended_until || new Date(p.suspended_until) > new Date())) throw new HttpError(403, 'account_suspended');
  return { id: data.user.id };
}

export interface GameRow { id: string; mode: GameMode; state: GameState; version: number; status: string; turn_deadline: string | null }

export async function loadGame(db: SupabaseClient, id: string): Promise<GameRow> {
  const { data, error } = await db.from('games').select('id, mode, state, version, status, turn_deadline').eq('id', id).single();
  if (error || !data) throw new HttpError(404, 'game_not_found');
  return data as GameRow;
}

export function deadlineFor(state: GameState): string {
  return new Date(Date.now() + state.rules.turnSeconds * 1000).toISOString();
}

export interface CommitResult { ok: boolean; replayed: boolean; version: number; state: GameState; error?: string }

/** Enregistre une transition via la RPC transactionnelle (idempotence + version attendue). */
export async function commit(db: SupabaseClient, gameId: string, requestId: string, playerId: string | null,
  prev: GameState, next: GameState, action: unknown, dice: number | null): Promise<CommitResult> {
  const { data, error } = await db.rpc('commit_game_transition', {
    p_game: gameId, p_request_id: requestId, p_player: playerId, p_expected_version: prev.version,
    p_state: next, p_action: action, p_events: next.events, p_dice: dice, p_turn_deadline: deadlineFor(next),
  });
  if (error) throw new HttpError(500, error.message);
  return data as CommitResult;
}

/** Applique l'expiration du tour si l'heure serveur a dépassé l'échéance. Idempotent par version. */
export async function timeoutIfDue(db: SupabaseClient, g: GameRow): Promise<CommitResult | null> {
  if (g.status !== 'active' || !g.turn_deadline || new Date(g.turn_deadline).getTime() > Date.now()) return null;
  const next = applyTimeout(g.state);
  return commit(db, g.id, `timeout:${g.id}:${g.version}`, null, g.state, next, { kind: 'timeout' }, null);
}

export type PlayerAction = { kind: 'roll' } | { kind: 'move'; token: number } | { kind: 'abandon' };

export function compute(state: GameState, playerId: string, action: PlayerAction): { next: GameState; dice: number | null } {
  if (action.kind === 'roll') {
    const dice = secureDice();
    return { next: applyRoll(state, playerId, dice), dice };
  }
  if (action.kind === 'move') return { next: applyMove(state, playerId, action.token), dice: null };
  return { next: applyAbandon(state, playerId, 'left'), dice: null };
}

export function colorsFor(mode: GameMode, n: number): Color[] {
  if (mode === 'duel' || n === 2) return ['blue', 'green'];
  return COLORS.slice(0, n);
}

/** Crée une partie officielle à partir de joueurs réels (jamais de faux joueurs). */
export async function startGame(db: SupabaseClient, mode: GameMode, playerIds: string[],
  opts: { roomId?: string; tournamentMatchId?: string } = {}): Promise<string> {
  const { data: profiles } = await db.from('profiles').select('id, username').in('id', playerIds);
  const names = new Map<string, string>((profiles ?? []).map((p: { id: string; username: string }) => [p.id, p.username] as [string, string]));
  const colors = colorsFor(mode, playerIds.length);
  const state = createGame(mode, playerIds.map(id => ({ id, name: names.get(id) ?? 'Joueur' })), { colors });
  const { data, error } = await db.rpc('create_game', {
    p_mode: mode, p_players: playerIds, p_colors: colors, p_state: state, p_turn_deadline: deadlineFor(state),
    p_room: opts.roomId ?? null, p_tournament_match: opts.tournamentMatchId ?? null,
  });
  if (error) throw new HttpError(500, error.message);
  return data as string;
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return json(req, { ok: false, error: e.code }, e.status);
      if (e instanceof RuleError) return json(req, { ok: false, error: e.code }, 409);
      console.error(e);
      return json(req, { ok: false, error: 'internal' }, 500);
    }
  };
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
