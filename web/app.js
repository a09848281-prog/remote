export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 16 * 1024;
const ALLOWED_TYPES = new Set(["touch.tap", "touch.swipe", "device.ping", "session.stop"]);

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
  if (typeof message.id !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(message.id)) return { ok: false, reason: "id" };
  if (typeof message.sessionId !== "string" || message.sessionId.length < 4 || message.sessionId.length > 128) return { ok: false, reason: "session" };
  if (sessionId && message.sessionId !== sessionId) return { ok: false, reason: "stale-session" };
  if (!Number.isSafeInteger(message.seq) || message.seq < 1) return { ok: false, reason: "sequence" };
  if (!Number.isFinite(message.issuedAt) || !Number.isFinite(message.expiresAt) ||
      message.issuedAt > now + 5_000 || message.expiresAt <= now ||
      message.expiresAt <= message.issuedAt || message.expiresAt - message.issuedAt > 30_000) {
    return { ok: false, reason: "time-window" };
  }
  if (!ALLOWED_TYPES.has(message.type)) return { ok: false, reason: "type" };
  const p = message.payload ?? {};
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, reason: "payload" };
  if (message.type === "touch.tap") {
    if (![p.x, p.y].every(Number.isFinite) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return { ok: false, reason: "coordinates" };
    if (!Number.isInteger(p.durationMs) || p.durationMs < 20 || p.durationMs > 1000) return { ok: false, reason: "duration" };
  }
  if (message.type === "touch.swipe") {
    if (![p.x1, p.y1, p.x2, p.y2].every(Number.isFinite) || [p.x1, p.y1, p.x2, p.y2].some(v => v < 0 || v > 1)) return { ok: false, reason: "coordinates" };
    if (!Number.isInteger(p.durationMs) || p.durationMs < 40 || p.durationMs > 5000) return { ok: false, reason: "duration" };
  }
  if ((message.type === "device.ping" || message.type === "session.stop") && Object.keys(p).length !== 0) {
    return { ok: false, reason: "unexpected-payload" };
  }
  return { ok: true };
}

export function formatBytes(value) {
  const bytes = Number.isFinite(value) && value > 0 ? value : 0;
  return bytes < 1_000_000
    ? `${(bytes / 1_000).toFixed(1)} KB`
    : `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function sdpContainsRelay(sdp = "") {
  return String(sdp).split(/\\r?\\n/).some(line => /^a=candidate:/i.test(line) && isRelayCandidate(line.slice(2)));
}

export class DirectPeer {
  constructor({ onState = () => {}, onStream = () => {}, onData = () => {} } = {}) {
    this.onState = onState;
    this.onStream = onStream;
    this.onData = onData;
    this.pc = null;
    this.channel = null;
    this.sessionId = null;
    this.closed = true;
    this.lastInboundSequence = 0;
    this.lastOutboundSequence = 0;
    this.inboundIds = new Set();
    this.outboundIds = new Set();
  }

  createPeer(sessionId) {
    if (typeof sessionId !== "string" || sessionId.length < 4 || sessionId.length > 128) {
      throw new TypeError("Invalid session ID");
    }
    this.close();
    this.sessionId = sessionId;
    this.closed = false;
    this.lastInboundSequence = 0;
    this.lastOutboundSequence = 0;
    this.inboundIds.clear();
    this.outboundIds.clear();
    this.pc = new RTCPeerConnection({
      iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
      iceTransportPolicy: "all",
      bundlePolicy: "max-bundle"
    });
    this.channel = this.pc.createDataChannel("remote-control-v1", { ordered: true });
    this.channel.addEventListener("open", () => this.onState("data-open"));
    this.channel.addEventListener("close", () => this.onState("data-closed"));
    this.channel.addEventListener("message", event => this.#handleIncoming(event.data));
    this.pc.addEventListener("track", event => {
      if (event.streams?.[0]) this.onStream(event.streams[0]);
    });
    this.pc.addEventListener("iceconnectionstatechange", () => this.onState(this.pc?.iceConnectionState ?? "closed"));
    this.pc.addEventListener("icecandidate", event => {
      if (event.candidate && isRelayCandidate(event.candidate.candidate)) {
        this.onState("relay-candidate-rejected");
        return;
      }
      // Forward non-relay candidates through the selected signaling adapter.
    });
    return this.pc;
  }

  async createOffer() {
    if (!this.pc || this.closed) throw new Error("Peer not initialized");
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return offer;
  }

  async setRemoteDescription(description) {
    if (!this.pc || this.closed) throw new Error("Peer not initialized");
    if (!description || typeof description.sdp !== "string" || sdpContainsRelay(description.sdp)) {
      this.onState("relay-candidate-rejected");
      throw new Error("Remote SDP contains a relay candidate or is invalid");
    }
    return this.pc.setRemoteDescription(description);
  }

  async addRemoteCandidate(candidate) {
    if (!this.pc || this.closed) throw new Error("Peer not initialized");
    if (candidate?.candidate && isRelayCandidate(candidate.candidate)) {
      this.onState("relay-candidate-rejected");
      return false;
    }
    await this.pc.addIceCandidate(candidate);
    return true;
  }

  send(message) {
    if (!this.channel || this.channel.readyState !== "open" || this.closed) return false;
    const result = validateControlMessage(message, { sessionId: this.sessionId });
    if (!result.ok || message.seq <= this.lastOutboundSequence || this.outboundIds.has(message.id)) return false;
    this.channel.send(JSON.stringify(message));
    this.lastOutboundSequence = message.seq;
    this.outboundIds.add(message.id);
    if (this.outboundIds.size > 256) this.outboundIds.delete(this.outboundIds.values().next().value);
    return true;
  }

  #handleIncoming(raw) {
    if (typeof raw !== "string") {
      this.onState("message-rejected:binary-not-supported");
      return;
    }
    let message;
    try { message = JSON.parse(raw); } catch {
      this.onState("message-rejected:invalid-json");
      return;
    }
    const result = validateControlMessage(message, { sessionId: this.sessionId });
    if (!result.ok || message.seq <= this.lastInboundSequence || this.inboundIds.has(message.id)) {
      this.onState(`message-rejected:${result.ok ? "replay" : result.reason}`);
      return;
    }
    this.lastInboundSequence = message.seq;
    this.inboundIds.add(message.id);
    if (this.inboundIds.size > 256) this.inboundIds.delete(this.inboundIds.values().next().value);
    this.onData(message);
  }

  close() {
    this.closed = true;
    try { this.channel?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.channel = null;
    this.pc = null;
    this.sessionId = null;
    this.onState("closed");
  }
}

function initUi() {
  const pill = document.querySelector("#connectionPill");
  const connectionText = document.querySelector("#connectionText");
  const frame = document.querySelector("#screenFrame");
  const video = document.querySelector("#remoteVideo");
  const emptyState = document.querySelector("#emptyState");
  const setStatus = state => {
    const connected = state === "connected" || state === "completed" || state === "data-open";
    pill.dataset.state = connected ? "connected" : "offline";
    connectionText.textContent = connected ? "接続中" : state === "relay-candidate-rejected" ? "中継候補を拒否" : "未接続";
    document.querySelector("#iceState").textContent = state;
  };
  video.addEventListener("loadedmetadata", () => {
    frame.dataset.live = "true";
    document.querySelector("#resolutionText").textContent = `${video.videoWidth} × ${video.videoHeight}`;
    emptyState.hidden = true;
  });
  video.addEventListener("emptied", () => {
    frame.dataset.live = "false";
    emptyState.hidden = false;
  });
  setStatus("未開始");
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  window.remoteUi = { setStatus };
}

if (typeof document !== "undefined") initUi();
