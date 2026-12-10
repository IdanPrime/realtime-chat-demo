import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeMessages, lastConfirmedId, type Message } from "./messages.ts";

const m = (client_id: string, id: number | null, body = client_id): Message => ({
  id,
  client_id,
  body,
  room_id: "general",
  user_id: "u1",
  author: "Maya",
  created_at: "2026-12-10T10:00:00Z",
  status: id === null ? "sending" : undefined,
});

test("orders by server id, not arrival order", () => {
  const out = mergeMessages([], [m("c", 3), m("a", 1), m("b", 2)]);
  assert.deepEqual(out.map((x) => x.id), [1, 2, 3]);
});

test("server echo replaces the pending copy (no duplicate)", () => {
  const pending = mergeMessages([m("a", 1)], [m("x", null)]);
  const out = mergeMessages(pending, [m("x", 2)]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((x) => x.id), [1, 2]);
});

test("same message delivered twice (realtime + gap fetch) appears once", () => {
  const out = mergeMessages([m("a", 1), m("b", 2)], [m("b", 2), m("c", 3)]);
  assert.deepEqual(out.map((x) => x.client_id), ["a", "b", "c"]);
});

test("a late pending copy never overwrites a confirmed message", () => {
  const out = mergeMessages([m("x", 5)], [m("x", null)]);
  assert.equal(out[0].id, 5);
});

test("pending messages stay below confirmed ones, in send order", () => {
  const out = mergeMessages([m("p1", null), m("p2", null)], [m("a", 9)]);
  assert.deepEqual(out.map((x) => x.client_id), ["a", "p1", "p2"]);
});

test("lastConfirmedId ignores pending messages", () => {
  assert.equal(lastConfirmedId([m("a", 4), m("p", null), m("b", 7)]), 7);
  assert.equal(lastConfirmedId([]), 0);
});
