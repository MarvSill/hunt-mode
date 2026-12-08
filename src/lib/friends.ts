import { db } from './supabase';

/** Freund oder offene Anfrage. kind: 'freund', 'an_mich' (ich muss annehmen), 'von_mir' (wartet auf die andere Person). */
export interface Friend { user_id: string; username: string; display_name: string; kind: 'freund' | 'an_mich' | 'von_mir'; since: string }
export interface Invite { game_id: string; game_name: string; host_name: string | null; status: string; start_at: string | null; created_at: string }

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const myFriends = () => rpc<Friend[]>('my_friends');
/** Gibt 'freunde' (schon befreundet oder gegenseitig angefragt) oder 'angefragt' zurück. */
export const addFriend = (username: string) => rpc<'freunde' | 'angefragt'>('add_friend', { p_username: username });
export const respondFriend = (userId: string, accept: boolean) => rpc<void>('respond_friend', { p_user: userId, p_accept: accept });
export const removeFriend = (userId: string) => rpc<void>('remove_friend', { p_user: userId });

export const inviteFriends = (gameId: string, userIds: string[]) => rpc<number>('invite_friends', { p_game_id: gameId, p_users: userIds });
export const gameInviteList = (gameId: string) => rpc<{ user_id: string; status: string }[]>('game_invite_list', { p_game_id: gameId });
export const myInvites = () => rpc<Invite[]>('my_invites');
export const respondInvite = (gameId: string, accept: boolean) => rpc<void>('respond_invite', { p_game_id: gameId, p_accept: accept });

/** Nochmal spielen: alle Leute des alten Spiels ins neue übernehmen. Gibt die Anzahl zurück. */
export const replayWithPeople = (from: string, to: string) => rpc<number>('replay_with_people', { p_from: from, p_to: to });
export const nextGame = (gameId: string) => rpc<{ id: string; name: string; status: string }[]>('next_game', { p_game_id: gameId });
