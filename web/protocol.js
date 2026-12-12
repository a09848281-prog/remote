export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 16 * 1024;

const ALLOWED_TYPES = new Set([
  "touch.tap", "touch.swipe", "touch.pinch",
  "text.commit", "key.send", "settings.quality",
  "device.ping", "session.stop"
]);

export function isRelayCandidate(candidateLine = "") {
  return /(?:^|\\s)typ\\s+relay(?:\\s|$)/i.test(String(candidateLine));
}

export function validateControlMessage(message, {
  sessionId,
  now = Date.now(),
  maxBytes = MAX_MESSAGE_BYTES
} = {}) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return { ok: false, reason: "invalid-object" };
  let encoded;
  try { encoded = JSON.stringify(message); } catch { return { ok: false, reason: "not-serializable" }; }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > maxBytes) return { ok: false, reason: "too-large" };
  if (message.v !== PROTOCOL_VERSION) return { ok: false, reason: "version" };
  if (typeof message.id !== "string" || !/^[a-f0-9]{32}$/.test(message.id)) return { ok: false, reason: "id" };
  if (typeof message.sessionId !== "string" || message.sessionId.length < 16 || message.sessionId.length > 128) return { ok: false, reason: "session" };
  if (sessionId && message.sessionId !== sessionId) return { ok: false, reason: "stale-session" };
  if (!Number.isSafeInteger(message.seq) || message.seq < 1) return { ok: false, reason: "sequence" };
  if (!Number.isFinite(message.issuedAt) || !Number.isFinite(message.expiresAt) ||
      message.issuedAt > now + 5000 || message.expiresAt <= now ||
      message.expiresAt <= message.issuedAt || message.expiresAt - message.issuedAt > 30000) {
    return { ok: false, reason: "time-window" };
  }
  if (!ALLOWED_TYPES.has(message.type)) return { ok: false, reason: "type" };
  const p = message.payload ?? {};
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, reason: "payload" };

  const inUnitRange = values => values.every(value => Number.isFinite(value) && value >= 0 && value <= 1);
  if (message.type === "touch.tap") {
    if (!inUnitRange([p.x, p.y])) return { ok: false, reason: "coordinates" };
    if (!Number.isInteger(p.durationMs) || p.durationMs < 20 || p.durationMs > 1500) return { ok: false, reason: "duration" };
  } else if (message.type === "touch.swipe") {
    if (!inUnitRange([p.x1, p.y1, p.x2, p.y2])) return { ok: false, reason: "coordinates" };
    if (!Number.isInteger(p.durationMs) || p.durationMs < 40 || p.durationMs > 5000) return { ok: false, reason: "duration" };
  } else if (message.type === "touch.pinch") {
    if (!inUnitRange([p.x1, p.y1, p.x2, p.y2, p.x1b, p.y1b, p.x2b, p.y2b])) return { ok: false, reason: "coordinates" };
    if (!Number.isInteger(p.durationMs) || p.durationMs < 80 || p.durationMs > 2500) return { ok: false, reason: "duration" };
  } else if (message.type === "text.commit") {
    if (typeof p.text !== "string" || p.text.length > 2000) return { ok: false, reason: "text" };
  } else if (message.type === "key.send") {
    const keys = ["ENTER", "BACKSPACE", "TAB", "ESCAPE", "LEFT", "RIGHT", "UP", "DOWN", "HOME", "END", "DELETE"];
    if (!keys.includes(p.key)) return { ok: false, reason: "key" };
  } else if (message.type === "settings.quality") {
    if (!Number.isInteger(p.longSide) || p.longSide < 480 || p.longSide > 1920 ||
        !Number.isInteger(p.fps) || p.fps < 15 || p.fps > 60) return { ok: false, reason: "quality" };
  } else if ((message.type === "device.ping" || message.type === "session.stop") && Object.keys(p).length !== 0) {
    return { ok: false, reason: "unexpected-payload" };
  }
  return { ok: true };
}

export function formatBytes(value) {
  const bytes = Number.isFinite(value) && value > 0 ? value : 0;
  return bytes < 1000000 ? (bytes / 1000).toFixed(1) + " KB" : (bytes / 1000000).toFixed(2) + " MB";
}
