import type { Message } from "./messages";

// Messages typed while offline survive a reload and resend on reconnect.
const key = (room: string) => `outbox:${room}`;

export function readOutbox(room: string): Message[] {
  try {
    return JSON.parse(localStorage.getItem(key(room)) ?? "[]");
  } catch {
    return [];
  }
}

export function writeOutbox(room: string, list: Message[]) {
  if (list.length) localStorage.setItem(key(room), JSON.stringify(list));
  else localStorage.removeItem(key(room));
}
