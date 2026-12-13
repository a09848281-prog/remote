import test from "node:test";
import assert from "node:assert/strict";
import { isRelayCandidate, validateControlMessage, formatBytes } from "../web/protocol.js";
import { isValidPairingQrUrl } from "../web/remote-session.js";

const base = {
  v: 1,
  id: "0123456789abcdef0123456789abcdef",
  sessionId: "0123456789abcdef0123456789abcdef",
  seq: 1,
  type: "touch.tap",
  issuedAt: 1000,
  expiresAt: 2000,
  payload: { x: 0.5, y: 0.25, durationMs: 60 }
};

test("accepts a well-formed in-session tap", () => {
  assert.deepEqual(
    validateControlMessage(base, { sessionId: base.sessionId, now: 1500 }),
    { ok: true }
  );
});

test("rejects wrong session, expired message and unknown command", () => {
  assert.equal(validateControlMessage(base, { sessionId: "fedcba9876543210fedcba9876543210", now: 1500 }).reason, "stale-session");
  assert.equal(validateControlMessage(base, { sessionId: base.sessionId, now: 2500 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, type: "shell.exec" }, { sessionId: base.sessionId, now: 1500 }).reason, "type");
});

test("rejects out-of-range coordinate and oversized message", () => {
  assert.equal(validateControlMessage({ ...base, payload: { ...base.payload, x: 2 } }, { sessionId: base.sessionId, now: 1500 }).reason, "coordinates");
  assert.equal(validateControlMessage(base, { sessionId: base.sessionId, now: 1500, maxBytes: 8 }).reason, "too-large");
});

test("relay candidates are identified and host/srflx are not", () => {
  assert.equal(isRelayCandidate("candidate:1 1 UDP 1 192.0.2.1 5000 typ relay"), true);
  assert.equal(isRelayCandidate("candidate:2 1 UDP 1 192.0.2.2 5000 typ srflx"), false);
  assert.equal(isRelayCandidate("candidate:3 1 UDP 1 192.0.2.3 5000 typ host"), false);
});

test("formats non-negative traffic counters", () => {
  assert.equal(formatBytes(-10), "0.0 KB");
  assert.equal(formatBytes(2000000), "2.00 MB");
});

test("rejects future-issued messages, inverted time window and array payloads", () => {
  assert.equal(validateControlMessage({ ...base, issuedAt: 10000 }, { sessionId: base.sessionId, now: 1000 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, expiresAt: 900 }, { sessionId: base.sessionId, now: 1000 }).reason, "time-window");
  assert.equal(validateControlMessage({ ...base, payload: [] }, { sessionId: base.sessionId, now: 1500 }).reason, "payload");
});

test("validates multi-touch and rejects unsupported key values", () => {
  const pinch = {
    ...base,
    type: "touch.pinch",
    payload: { x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.8, x1b: 0.1, y1b: 0.1, x2b: 0.9, y2b: 0.9, durationMs: 350 }
  };
  assert.deepEqual(validateControlMessage(pinch, { sessionId: base.sessionId, now: 1500 }), { ok: true });
  assert.equal(validateControlMessage({ ...base, type: "key.send", payload: { key: "LAUNCH_APP" } }, { sessionId: base.sessionId, now: 1500 }).reason, "key");
});


test("accepts only a valid pairing QR from this web app origin and path", () => {
  const base = "https://example.github.io/remote/";
  const valid = base + "?pairId=0123456789abcdef0123456789abcdef&pairSecret=" + "a".repeat(64);
  assert.equal(isValidPairingQrUrl(valid, base), true);
  assert.equal(isValidPairingQrUrl(valid.replace("example.github.io", "evil.example"), base), false);
  assert.equal(isValidPairingQrUrl(valid.replace("/remote/", "/other/"), base), false);
  assert.equal(isValidPairingQrUrl(base + "?pairId=bad&pairSecret=short", base), false);
});
