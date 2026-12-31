import { useEffect, useState } from 'react';
import { db } from './supabase';

/**
 * Blockieren und Melden (Pflicht für Apps mit Chat in den App-Stores).
 * Die Liste der blockierten Personen wird einmal geladen und von allen Chats geteilt.
 */
let blocked: Set<string> = new Set();
let loaded = false;
const subs = new Set<(b: Set<string>) => void>();
const emit = () => subs.forEach((f) => f(blocked));

export type BlockedPerson = { user_id: string; display_name: string; username: string; created_at: string };

export async function loadBlocks(): Promise<BlockedPerson[]> {
  const { data, error } = await db().rpc('my_blocks');
  if (error) throw error;
  const list = (data ?? []) as BlockedPerson[];
  blocked = new Set(list.map((b) => b.user_id));
  loaded = true;
  emit();
  return list;
}

/** IDs der blockierten Personen; Nachrichten von ihnen werden ausgeblendet. */
export function useBlocked() {
  const [b, setB] = useState(blocked);
  useEffect(() => {
    subs.add(setB);
    if (!loaded) void loadBlocks().catch(() => {});
    return () => { subs.delete(setB); };
  }, []);
  return b;
}

export async function blockUser(userId: string) {
  const { error } = await db().rpc('block_user', { p_user: userId });
  if (error) throw error;
  blocked = new Set([...blocked, userId]);
  emit();
}

export async function unblockUser(userId: string) {
  const { error } = await db().rpc('unblock_user', { p_user: userId });
  if (error) throw error;
  blocked = new Set([...blocked].filter((x) => x !== userId));
  emit();
}

export async function reportMessage(messageId: number, reason: string, note: string, alsoBlock: boolean, senderId: string | null) {
  const { error } = await db().rpc('report_message', { p_message_id: messageId, p_reason: reason, p_note: note || null, p_block: alsoBlock });
  if (error) throw error;
  if (alsoBlock && senderId) { blocked = new Set([...blocked, senderId]); emit(); }
}
