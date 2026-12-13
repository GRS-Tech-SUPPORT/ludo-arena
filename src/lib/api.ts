import { db, supabase } from './supabase';
import type { GameState, GameMode } from '../engine';

/** Erreur applicative portant un code serveur traduisible (voir i18n errorKey). */
export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}

function codeOf(msg: string | undefined): string {
  if (!msg) return 'generic';
  const m = msg.match(/^[a-z_0-9]+$/) ? msg : (msg.match(/\b([a-z]+(?:_[a-z0-9]+)+)\b/)?.[1] ?? msg);
  if (/row-level security|permission denied/i.test(msg)) return 'forbidden';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'network';
  return m;
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new ApiError(codeOf(error.message));
  return data as T;
}

export async function edge<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().functions.invoke(name, { body });
  if (error) {
    // Les erreurs HTTP portent un JSON { error } dans le contexte de la réponse.
    let code = 'generic';
    try { code = (await (error as { context?: Response }).context?.json())?.error ?? codeOf(error.message); } catch { code = codeOf(error.message); }
    throw new ApiError(code);
  }
  return data as T;
}

// ---------- Types partagés avec la base ----------
export interface Profile {
  id: string; username: string; display_name: string; avatar_url: string | null; role: 'player' | 'moderator' | 'admin';
  status: string; language: 'fr' | 'ht' | 'en'; settings: Record<string, unknown>; created_at: string;
}
export interface Stats {
  games_played: number; wins: number; losses: number; draws: number; abandons: number; current_streak: number; best_streak: number;
  total_duration_seconds: number; duel_played: number; duel_wins: number; classic_played: number; classic_wins: number;
  xp: number; level: number; rating: number;
}
export interface MyBundle { profile: Profile; email: string; stats: Stats; balance: number; unread: number }
export interface GameRow { id: string; mode: GameMode; state: GameState; version: number; status: string; turn_deadline: string | null; room_id: string | null; tournament_match_id: string | null }
export interface ActionResponse { ok: boolean; replayed?: boolean; error?: string; version: number; state: GameState }
export interface HistoryRow {
  game_id: string; mode: GameMode; ended_at: string; duration_seconds: number; placement: number; abandoned: boolean;
  rating_delta: number; xp_gained: number; points_gained: number; tournament: boolean;
  players: { id: string; username: string; avatar_url: string | null; color: string; placement: number; abandoned: boolean }[];
}
export interface PublicPlayer { id: string; username: string; display_name: string; avatar_url: string | null; level: number; last_seen_at?: string | null }

export const api = {
  myBundle: () => rpc<MyBundle>('get_my_profile'),
  ensureProfile: () => rpc('ensure_my_profile'),
  updateProfile: (a: { p_username?: string; p_display_name?: string; p_avatar_url?: string; p_language?: string; p_settings?: object; p_reset_avatar?: boolean }) => rpc('update_my_profile', a),
  publicProfile: (id: string) => rpc<Record<string, any>>('get_public_profile', { p_id: id }),
  searchPlayers: (q: string) => rpc<PublicPlayer[]>('search_players', { p_query: q }),
  friends: () => rpc<(PublicPlayer & { since: string })[]>('list_friends'),
  sendFriendRequest: (id: string) => rpc<string>('send_friend_request', { p_target: id }),
  respondFriend: (id: string, accept: boolean) => rpc('respond_friend_request', { p_request: id, p_accept: accept }),
  cancelFriendRequest: (id: string) => rpc('cancel_friend_request', { p_request: id }),
  removeFriend: (id: string) => rpc('remove_friend', { p_friend: id }),
  block: (id: string) => rpc('block_user', { p_target: id }),
  unblock: (id: string) => rpc('unblock_user', { p_target: id }),
  createRoom: (mode: GameMode, max?: number) => rpc<{ id: string; code: string }>('create_room', { p_mode: mode, p_max_players: max ?? null }),
  joinRoom: (code: string) => rpc<{ room: { id: string }; status: string }>('join_room', { p_code: code }),
  respondMember: (room: string, player: string, accept: boolean) => rpc('respond_room_member', { p_room: room, p_player: player, p_accept: accept }),
  inviteToRoom: (room: string, friend: string) => rpc('invite_to_room', { p_room: room, p_friend: friend }),
  acceptInvite: (room: string) => rpc('accept_room_invite', { p_room: room }),
  leaveRoom: (room: string) => rpc('leave_room', { p_room: room }),
  startRoom: (roomId: string) => edge<{ ok: boolean; gameId: string }>('room-start', { roomId }),
  matchmake: (mode: GameMode) => edge<{ ok: boolean; status: 'matched' | 'searching'; gameId?: string; waiting?: number; needed?: number }>('matchmaking', { mode }),
  cancelMatchmaking: () => rpc('mm_cancel'),
  gameAction: (b: { gameId: string; requestId: string; expectedVersion: number; action: object }) => edge<ActionResponse>('game-action', b),
  myActiveGame: () => rpc<string | null>('my_active_game'),
  heartbeat: (gameId: string) => rpc('heartbeat_game', { p_game: gameId }),
  history: (player?: string, limit = 30) => rpc<HistoryRow[]>('get_game_history', { p_player: player ?? null, p_limit: limit }),
  leaderboard: (period: 'global' | 'weekly' | 'monthly', friends = false) => rpc<any[]>('get_leaderboard', { p_period: period, p_friends_only: friends, p_limit: 100 }),
  claimDaily: () => rpc<{ granted: boolean; balance: number }>('claim_daily_bonus'),
  markRead: (ids?: string[]) => rpc('mark_notifications_read', { p_ids: ids ?? null }),
  report: (reported: string, reason: string, details?: string, message?: string, game?: string) =>
    rpc('report_player', { p_reported: reported, p_reason: reason, p_details: details ?? null, p_message: message ?? null, p_game: game ?? null }),
  registerTournament: (id: string) => rpc('register_tournament', { p_id: id }),
  withdrawTournament: (id: string) => rpc('withdraw_tournament', { p_id: id }),
  touch: () => rpc('touch_presence'),
  deleteAccount: () => edge('delete-account', { confirm: 'SUPPRIMER' }),
};

export const isOnline = () => !!supabase;
