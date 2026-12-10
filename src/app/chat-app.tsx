"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import {
  ArrowClockwise,
  ChatsCircle,
  Hash,
  PaperPlaneRight,
  SignOut,
  WifiHigh,
  WifiSlash,
} from "@phosphor-icons/react";
import { supabase } from "@/lib/supabase";
import { lastConfirmedId, mergeMessages, type Message } from "@/lib/messages";
import { readOutbox, writeOutbox } from "@/lib/outbox";

type Room = { id: string; name: string; topic: string };
type Conn = "connecting" | "live" | "reconnecting" | "offline";

const PAGE = 50;
const COLS = "id, room_id, user_id, author, client_id, body, created_at";

export default function ChatApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!ready) return <Shell><div className="m-auto h-10 w-10 animate-pulse rounded-full bg-[var(--line)]" /></Shell>;
  return <Shell>{session ? <Chat session={session} /> : <SignIn />}</Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-[100dvh] bg-[var(--ground)] text-[var(--ink)]">{children}</main>;
}

/* ---------------- Sign in ---------------- */

function SignIn() {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"guest" | "email">("guest");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const display = name.trim();
    if (!display) return setError("Pick a display name first.");
    setBusy(true);
    const opts = { data: { display_name: display } };
    const res =
      mode === "guest"
        ? await supabase.auth.signInAnonymously({ options: opts })
        : await signInOrUp(email.trim(), password, opts);
    setBusy(false);
    if (res.error) setError(res.error.message);
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-12 md:grid-cols-[1.1fr_1fr] md:px-10">
      <section className="max-w-xl">
        <div className="mb-6 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)] text-white">
          <ChatsCircle size={30} weight="fill" />
        </div>
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
          Chat that keeps up when the Wi-Fi doesn&apos;t.
        </h1>
        <p className="mt-5 text-lg leading-relaxed text-[var(--muted)]">
          Live rooms, typing and presence. Messages sent offline go out on reconnect, in order, never twice.
        </p>
      </section>

      <form onSubmit={submit} className="w-full rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-[0_24px_60px_-30px_var(--shadow)] md:p-8">
        <div className="mb-6 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--ground)] p-1">
          {(["guest", "email"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`h-11 rounded-xl text-base font-medium transition ${
                mode === m ? "bg-[var(--card)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {m === "guest" ? "Guest" : "Email"}
            </button>
          ))}
        </div>

        <Field label="Display name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus className="input" />
        </Field>
        {mode === "email" && (
          <>
            <Field label="Email">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="input" />
            </Field>
            <Field label="Password">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required className="input" />
            </Field>
          </>
        )}
        {error && <p className="mb-4 text-sm text-[var(--danger)]">{error}</p>}
        <button disabled={busy} className="btn-primary h-12 w-full text-base">
          {busy ? "Joining..." : mode === "guest" ? "Join as guest" : "Sign in"}
        </button>
        <p className="mt-4 text-sm text-[var(--muted)]">
          {mode === "guest" ? "No account needed. Open a second tab to see messages arrive live." : "New email? An account is created for you."}
        </p>
      </form>
    </div>
  );
}

async function signInOrUp(email: string, password: string, options: { data: { display_name: string } }) {
  const res = await supabase.auth.signInWithPassword({ email, password });
  if (!res.error || res.error.code !== "invalid_credentials") return res;
  return supabase.auth.signUp({ email, password, options });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mb-4 flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

/* ---------------- Chat ---------------- */

function Chat({ session }: { session: Session }) {
  const me = session.user.id;
  const myName = (session.user.user_metadata?.display_name as string) || "Guest";
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomId, setRoomId] = useState("general");
  const room = rooms.find((r) => r.id === roomId);

  useEffect(() => {
    supabase.from("rooms").select("*").order("id").then(({ data }) => setRooms(data ?? []));
  }, []);

  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-6xl flex-col gap-3 p-3 md:flex-row md:gap-4 md:p-6">
      <aside className="flex shrink-0 items-center gap-2 rounded-3xl md:flex-col md:items-stretch md:gap-0 border border-[var(--line)] bg-[var(--card)] p-3 md:w-64 md:p-4">
        <div className="mb-3 hidden items-center gap-3 px-2 md:flex">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-white">
            <ChatsCircle size={20} weight="fill" />
          </span>
          <span className="text-lg font-semibold">Rooms</span>
        </div>
        <nav className="flex min-w-0 flex-1 gap-2 overflow-x-auto md:flex-none md:flex-col md:gap-1">
          {rooms.map((r) => (
            <button
              key={r.id}
              onClick={() => setRoomId(r.id)}
              className={`flex h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-base font-medium transition active:scale-[0.98] ${
                r.id === roomId ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "hover:bg-[var(--ground)]"
              }`}
            >
              <Hash size={18} weight="bold" />
              {r.name}
            </button>
          ))}
        </nav>
        <button onClick={() => supabase.auth.signOut()} title="Sign out" aria-label="Sign out" className="icon-btn h-11 w-11 shrink-0 md:hidden">
          <SignOut size={20} />
        </button>
        <div className="mt-auto hidden items-center gap-3 border-t border-[var(--line)] px-2 pt-4 md:flex">
          <Avatar name={myName} />
          <span className="min-w-0 flex-1 truncate font-medium">{myName}</span>
          <button onClick={() => supabase.auth.signOut()} title="Sign out" className="icon-btn">
            <SignOut size={20} />
          </button>
        </div>
      </aside>

      {room && <RoomView key={room.id} room={room} me={me} myName={myName} />}
    </div>
  );
}

function RoomView({ room, me, myName }: { room: Room; me: string; myName: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [conn, setConn] = useState<Conn>("connecting");
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState("");
  const channelRef = useRef<RealtimeChannel | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Message[]>([]);
  useEffect(() => {
    msgsRef.current = messages;
  }, [messages]);
  const lastTypingSent = useRef(0);

  const merge = useCallback((incoming: Message[]) => setMessages((cur) => mergeMessages(cur, incoming)), []);

  // Send one message. Safe to call again for the same client_id: the unique
  // constraint turns a duplicate into "already delivered".
  const deliver = useCallback(
    async (msg: Message) => {
      merge([{ ...msg, status: "sending" }]);
      const { data, error } = await supabase
        .from("messages")
        .insert({ room_id: msg.room_id, author: msg.author, client_id: msg.client_id, body: msg.body })
        .select(COLS)
        .single();
      if (data) {
        merge([data as Message]);
        writeOutbox(room.id, readOutbox(room.id).filter((m) => m.client_id !== msg.client_id));
      } else if (error?.code === "23505") {
        const { data: row } = await supabase.from("messages").select(COLS).eq("client_id", msg.client_id).single();
        if (row) merge([row as Message]);
        writeOutbox(room.id, readOutbox(room.id).filter((m) => m.client_id !== msg.client_id));
      } else {
        merge([{ ...msg, status: "failed" }]);
      }
    },
    [merge, room.id],
  );

  const flushOutbox = useCallback(() => {
    for (const m of readOutbox(room.id)) deliver(m);
  }, [deliver, room.id]);

  // Fetch everything after the newest message we have. Called after every
  // (re)subscribe so nothing sent while we were disconnected is missed.
  const fillGap = useCallback(async () => {
    const after = lastConfirmedId(msgsRef.current);
    const { data } = await supabase.from("messages").select(COLS).eq("room_id", room.id).gt("id", after).order("id").limit(500);
    if (data?.length) merge(data as Message[]);
  }, [merge, room.id]);

  // Initial page (newest 50) + realtime channel.
  useEffect(() => {
    let alive = true;
    let wasLive = false;

    (async () => {
      const { data } = await supabase.from("messages").select(COLS).eq("room_id", room.id).order("id", { ascending: false }).limit(PAGE);
      if (!alive) return;
      const rows = (data ?? []) as Message[];
      setMessages(mergeMessages(readOutbox(room.id).map((m) => ({ ...m, status: "sending" as const })), rows));
      setHasMore(rows.length === PAGE);
      setLoading(false);
    })();

    const ch = supabase.channel(`room:${room.id}`, { config: { presence: { key: me } } });
    channelRef.current = ch;
    ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${room.id}` }, (p) =>
      merge([p.new as Message]),
    )
      .on("presence", { event: "sync" }, () => {
        const state = ch.presenceState<{ name: string }>();
        setOnline(Object.values(state).map((v) => v[0]?.name ?? "Guest"));
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload.user === me) return;
        setTyping((t) => ({ ...t, [payload.name]: Date.now() }));
      })
      .subscribe(async (status) => {
        if (!alive) return;
        if (status === "SUBSCRIBED") {
          setConn("live");
          ch.track({ name: myName });
          if (wasLive) await fillGap();
          wasLive = true;
          flushOutbox();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConn(navigator.onLine ? "reconnecting" : "offline");
        }
      });

    const goOffline = () => setConn("offline");
    const goOnline = () => setConn("reconnecting");
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      alive = false;
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
      supabase.removeChannel(ch);
    };
  }, [room.id, me, myName, merge, fillGap, flushOutbox]);

  // Expire typing names after 3s of silence.
  useEffect(() => {
    if (!Object.keys(typing).length) return;
    const t = setInterval(() => {
      setTyping((cur) => Object.fromEntries(Object.entries(cur).filter(([, at]) => Date.now() - at < 3000)));
    }, 1000);
    return () => clearInterval(t);
  }, [typing]);

  // Stick to the bottom when new messages arrive, unless reading history.
  const lastKey = messages.at(-1)?.client_id;
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight;
  }, [lastKey]);

  async function loadEarlier() {
    const first = messages.find((m) => m.id !== null)?.id;
    if (!first) return;
    const el = listRef.current;
    const before = el?.scrollHeight ?? 0;
    const { data } = await supabase.from("messages").select(COLS).eq("room_id", room.id).lt("id", first).order("id", { ascending: false }).limit(PAGE);
    const rows = (data ?? []) as Message[];
    merge(rows);
    setHasMore(rows.length === PAGE);
    requestAnimationFrame(() => el && (el.scrollTop += el.scrollHeight - before));
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    const msg: Message = {
      id: null,
      room_id: room.id,
      user_id: me,
      author: myName,
      client_id: crypto.randomUUID(),
      body,
      created_at: new Date().toISOString(),
      status: "sending",
    };
    writeOutbox(room.id, [...readOutbox(room.id), msg]);
    if (conn === "live") deliver(msg);
    else merge([msg]);
  }

  function onType(v: string) {
    setDraft(v);
    const now = Date.now();
    if (conn === "live" && now - lastTypingSent.current > 1500) {
      lastTypingSent.current = now;
      channelRef.current?.send({ type: "broadcast", event: "typing", payload: { user: me, name: myName } });
    }
  }

  const typingNames = Object.keys(typing);
  const groups = useMemo(() => group(messages), [messages]);

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-3xl border border-[var(--line)] bg-[var(--card)]">
      <header className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-4 md:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-xl font-semibold">
            <Hash size={20} weight="bold" className="text-[var(--muted)]" />
            {room.name}
          </h2>
          <p className="truncate text-sm text-[var(--muted)]">{room.topic}</p>
        </div>
        <div className="hidden -space-x-2 sm:flex" title={online.join(", ")}>
          {online.slice(0, 4).map((n, i) => (
            <Avatar key={i} name={n} ring />
          ))}
        </div>
        <span className="text-sm text-[var(--muted)]">{online.length} online</span>
        <ConnPill conn={conn} />
      </header>

      {conn !== "live" && conn !== "connecting" && (
        <div className="flex items-center gap-2 bg-[var(--warn-soft)] px-6 py-2.5 text-sm font-medium text-[var(--warn)]">
          <WifiSlash size={18} />
          {conn === "offline" ? "You're offline. Messages will send when you're back." : "Reconnecting. Missed messages will load automatically."}
        </div>
      )}

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6">
        {loading ? (
          <Skeleton />
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <ChatsCircle size={44} className="text-[var(--accent)]" />
            <p className="mt-3 text-lg font-medium">No messages yet</p>
            <p className="text-[var(--muted)]">Say hi. Open a second tab to watch it arrive.</p>
          </div>
        ) : (
          <>
            {hasMore && (
              <button onClick={loadEarlier} className="btn-quiet mx-auto mb-4 flex h-9 items-center gap-2 px-4 text-sm">
                <ArrowClockwise size={16} /> Load earlier
              </button>
            )}
            {groups.map((g) => (
              <MessageGroup key={g[0].client_id} msgs={g} mine={g[0].user_id === me} onRetry={deliver} />
            ))}
          </>
        )}
      </div>

      <div className="h-6 px-6 text-sm text-[var(--muted)]">
        {typingNames.length > 0 && `${typingNames.slice(0, 2).join(" and ")} ${typingNames.length > 1 ? "are" : "is"} typing...`}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-[var(--line)] p-3 md:p-4">
        <input
          value={draft}
          onChange={(e) => onType(e.target.value)}
          placeholder={`Message #${room.name.toLowerCase()}`}
          maxLength={2000}
          className="input flex-1"
          aria-label="Message"
        />
        <button className="btn-primary h-12 w-12 shrink-0" aria-label="Send" disabled={!draft.trim()}>
          <PaperPlaneRight size={22} weight="fill" />
        </button>
      </form>
    </section>
  );
}

// Consecutive messages from one person within 5 minutes share a header.
function group(list: Message[]): Message[][] {
  const out: Message[][] = [];
  for (const m of list) {
    const g = out.at(-1);
    const prev = g?.at(-1);
    if (prev && prev.user_id === m.user_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 300_000) g!.push(m);
    else out.push([m]);
  }
  return out;
}

function MessageGroup({ msgs, mine, onRetry }: { msgs: Message[]; mine: boolean; onRetry: (m: Message) => void }) {
  const head = msgs[0];
  return (
    <div className={`mb-4 flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
      {!mine && <Avatar name={head.author} />}
      <div className={`flex max-w-[80%] flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
        <div className="flex items-baseline gap-2 px-1 text-sm">
          {!mine && <span className="font-semibold">{head.author}</span>}
          <time className="text-[var(--muted)]" suppressHydrationWarning>
            {new Date(head.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </time>
        </div>
        {msgs.map((m) => (
          <div key={m.client_id} className="flex items-center gap-2">
            {m.status === "failed" && (
              <button onClick={() => onRetry(m)} className="text-sm font-medium text-[var(--danger)] underline-offset-2 hover:underline">
                Retry
              </button>
            )}
            <p
              className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[16px] leading-snug transition-opacity ${
                mine ? "bg-[var(--accent)] text-white" : "bg-[var(--bubble)]"
              } ${m.status ? "opacity-60" : ""}`}
            >
              {m.body}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ConnPill({ conn }: { conn: Conn }) {
  const live = conn === "live";
  return (
    <span
      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${
        live ? "bg-[var(--ok-soft)] text-[var(--ok)]" : "bg-[var(--warn-soft)] text-[var(--warn)]"
      }`}
    >
      {live ? <WifiHigh size={16} weight="bold" /> : <WifiSlash size={16} weight="bold" />}
      {live ? "Live" : conn === "connecting" ? "Connecting" : conn === "offline" ? "Offline" : "Reconnecting"}
    </span>
  );
}

const HUES = [222, 12, 152, 280, 36, 190];
function Avatar({ name, ring }: { name: string; ring?: boolean }) {
  const hue = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  return (
    <span
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${ring ? "ring-2 ring-[var(--card)]" : ""}`}
      style={{ background: `hsl(${hue} 62% 48%)` }}
      aria-hidden
    >
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

function Skeleton() {
  return (
    <div className="space-y-5">
      {[60, 40, 72].map((w, i) => (
        <div key={i} className="flex gap-3">
          <span className="h-9 w-9 rounded-full bg-[var(--bubble)]" />
          <div className="flex-1 space-y-2">
            <span className="block h-3 w-24 rounded bg-[var(--bubble)]" />
            <span className="block h-10 rounded-2xl bg-[var(--bubble)]" style={{ width: `${w}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
