// Pure message-list logic, kept framework-free so it can be unit tested.

export type Message = {
  id: number | null; // server sequence; null while still sending
  room_id: string;
  user_id: string;
  author: string;
  client_id: string; // generated on the device, makes resends idempotent
  body: string;
  created_at: string;
  status?: "sending" | "failed";
};

// Merge incoming rows into the list:
// - the same client_id is one message (a server echo replaces the pending copy)
// - confirmed messages sort by server id, never by device clock
// - pending ones stay at the bottom in the order they were sent
export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const byClient = new Map<string, Message>();
  for (const m of current) byClient.set(m.client_id, m);
  for (const m of incoming) {
    const prev = byClient.get(m.client_id);
    // Never let a pending copy overwrite a confirmed one.
    if (prev && prev.id !== null && m.id === null) continue;
    byClient.set(m.client_id, m);
  }
  const all = [...byClient.values()];
  const confirmed = all.filter((m) => m.id !== null).sort((a, b) => a.id! - b.id!);
  const pending = all.filter((m) => m.id === null);
  return [...confirmed, ...pending];
}

// Highest confirmed id; used to fetch only what was missed after a reconnect.
export function lastConfirmedId(list: Message[]): number {
  let max = 0;
  for (const m of list) if (m.id !== null && m.id > max) max = m.id;
  return max;
}
