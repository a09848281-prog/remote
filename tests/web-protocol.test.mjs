import test from "node:test";
import assert from "node:assert/strict";
import { isRelayCandidate, validateControlMessage, formatBytes } from "../web/app.js";

const base = {
  v: 1, id: "0123456789abcdef", sessionId: "session-1", seq: 1,
  type: "touch.tap", issuedAt: 1000, expiresAt: 2000,
  payload: { x: 0.5, y: 0.25, durationMs: 60 }
};

test("accepts a well-formed in-session tap", () => {
  assert.deepEqual(validateControlMessage(base, { sessionId: "session-1", now: 1500 }), { ok: true });
});
test("rejects wrong session, expired message and unknown type", () => {
  assert.equal(validateControlMessage(base, { sessionId: "other", now: 1500 }).reason, "stale-session");
  assert.equal(validateControlMessage(base, { sessionId: "session-1", now: 2500 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, type: "shell.exec" }, { sessionId: "session-1", now: 1500 }).reason, "type");
});
test("rejects out-of-range coordinate and oversized message", () => {
  assert.equal(validateControlMessage({ ...base, payload: { ...base.payload, x: 2 } }, { sessionId: "session-1", now: 1500 }).reason, "coordinates");
  assert.equal(validateControlMessage(base, { sessionId: "session-1", now: 1500, maxBytes: 8 }).reason, "too-large");
});
test("relay candidates are identified and host/srflx are not", () => {
  assert.equal(isRelayCandidate("candidate:1 1 UDP 1 192.0.2.1 5000 typ relay"), true);
  assert.equal(isRelayCandidate("candidate:2 1 UDP 1 192.0.2.2 5000 typ srflx"), false);
  assert.equal(isRelayCandidate("candidate:3 1 UDP 1 192.0.2.3 5000 typ host"), false);
});
test("formats non-negative traffic counters", () => {
  assert.equal(formatBytes(-10), "0.0 KB");
  assert.equal(formatBytes(2_000_000), "2.00 MB");
});
test("rejects future-issued messages, inverted time window and array payloads", () => {
  assert.equal(validateControlMessage({ ...base, issuedAt: 10_000 }, { sessionId: "session-1", now: 1000 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, expiresAt: 900 }, { sessionId: "session-1", now: 1000 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, payload: [] }, { sessionId: "session-1", now: 1500 }).reason, "payload");
});
