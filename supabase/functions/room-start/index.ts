// POST /functions/v1/room-start  { roomId }
// Seul l'hôte lance ; les participants acceptés deviennent les joueurs (hôte en premier).
import { admin, handle, HttpError, isUuid, json, requireUser, startGame } from '../_shared/server.ts';

Deno.serve(handle(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const { roomId } = await req.json().catch(() => ({}));
  if (!isUuid(roomId)) throw new HttpError(400, 'invalid_request');
  const { data: room } = await db.from('game_rooms').select('*').eq('id', roomId).single();
  if (!room) throw new HttpError(404, 'room_not_found');
  if (room.host_id !== user.id) throw new HttpError(403, 'not_room_host');
  if (room.status === 'started') return json(req, { ok: true, gameId: room.game_id });
  if (room.status !== 'open' || new Date(room.expires_at) < new Date()) throw new HttpError(409, 'room_expired');
  const { data: members } = await db.from('room_members').select('player_id, joined_at')
    .eq('room_id', roomId).eq('status', 'accepted').order('joined_at');
  const ids = [user.id, ...(members ?? []).map((m: { player_id: string }) => m.player_id).filter((id: string) => id !== user.id)];
  if (ids.length < 2) throw new HttpError(409, 'not_enough_players');
  if (room.mode === 'duel' && ids.length !== 2) throw new HttpError(409, 'duel_needs_two');
  // create_game verrouille la salle : un second lancement simultané échoue avec room_not_open.
  const gameId = await startGame(db, room.mode, ids, { roomId });
  return json(req, { ok: true, gameId });
}));
