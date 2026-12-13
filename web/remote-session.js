import { GAS_API_URL } from "./config.js";

const MAX_MESSAGE_BYTES = 16 * 1024;
const PROTOCOL_VERSION = 1;

function randomId() {
  const data = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(data, value => value.toString(16).padStart(2, "0")).join("");
}

export function isValidPairingQrUrl(value, currentUrl = location.href) {
  try {
    const page = new URL(currentUrl);
    const candidate = new URL(value);
    const trimTrailingSlash = path => path.endsWith("/") ? path.slice(0, -1) : path;
    const pagePath = trimTrailingSlash(new URL(".", page).pathname);
    const candidatePath = trimTrailingSlash(candidate.pathname);
    const pairId = candidate.searchParams.get("pairId");
    const pairSecret = candidate.searchParams.get("pairSecret");
    return candidate.protocol === "https:" &&
      candidate.origin === page.origin &&
      candidatePath === pagePath &&
      /^[a-f0-9]{32}$/i.test(pairId || "") &&
      /^[a-f0-9]{64}$/i.test(pairSecret || "");
  } catch {
    return false;
  }
}

export function parsePairingUrl(url = location.href) {
  const parsed = new URL(url);
  const pairId = parsed.searchParams.get("pairId") || parsed.searchParams.get("device");
  const api = GAS_API_URL;
  let pairSecret = parsed.searchParams.get("pairSecret");
  if (!pairId || !api.startsWith("https://") || !api.endsWith("/exec")) return null;

  const storageKey = "remote.pending." + pairId;
  if (pairSecret) {
    sessionStorage.setItem(storageKey, pairSecret);
    const cleanUrl = new URL(location.href);
    cleanUrl.search = "?device=" + encodeURIComponent(pairId);
    history.replaceState({}, "", cleanUrl);
  } else {
    pairSecret = sessionStorage.getItem(storageKey) || "";
  }

  const controllerSecret = localStorage.getItem("remote.controller." + pairId) || "";
  return {
    pairId,
    api,
    pairSecret: controllerSecret ? "" : pairSecret,
    controllerSecret,
    channelName: "remote:" + pairId
  };
}

function jsonpAuth(apiUrl, params) {
  return new Promise((resolve, reject) => {
    const callbackId = "cb_" + randomId();
    const callbackPath = "RemoteAuthCB.callbacks." + callbackId;
    const root = window.RemoteAuthCB || (window.RemoteAuthCB = {});
    root.callbacks = root.callbacks || {};
    const script = document.createElement("script");
    const url = new URL(apiUrl);
    Object.entries({ op: "auth", callback: callbackPath, ...params }).forEach(([key, value]) => {
      url.searchParams.set(key, String(value));
    });
    let settled = false;
    const cleanup = () => {
      delete root.callbacks[callbackId];
      script.remove();
    };
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("GAS認証APIが時間内に応答しませんでした。"));
    }, 15000);
    root.callbacks[callbackId] = result => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      cleanup();
      if (!result || !result.ok || !result.token) {
        reject(new Error(result?.error || "Ably token request failed"));
        return;
      }
      resolve(result);
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      cleanup();
      reject(new Error("認証APIへ接続できません。GASの/exec URLを確認してください。"));
    };
    script.src = url.toString();
    document.head.append(script);
  });
}

function isRelayCandidate(candidate = "") {
  return /(?:^|\s)typ\s+relay(?:\s|$)/i.test(String(candidate));
}

function sdpHasRelay(sdp = "") {
  return String(sdp).split(/\r?\n/).some(line =>
    line.startsWith("a=candidate:") && isRelayCandidate(line.slice(2))
  );
}

function makeControlMessage(sessionId, seq, type, payload) {
  const now = Date.now();
  return {
    v: PROTOCOL_VERSION,
    id: randomId(),
    sessionId,
    seq,
    type,
    issuedAt: now,
    expiresAt: now + 5000,
    payload
  };
}

function validateControlMessage(message, sessionId) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  if (message.v !== PROTOCOL_VERSION || message.sessionId !== sessionId) return false;
  if (typeof message.id !== "string" || !/^[a-f0-9]{32}$/.test(message.id)) return false;
  if (!Number.isSafeInteger(message.seq) || message.seq < 1) return false;
  const now = Date.now();
  if (!Number.isFinite(message.issuedAt) || !Number.isFinite(message.expiresAt) ||
      message.expiresAt <= now || message.issuedAt > now + 5000 ||
      message.expiresAt <= message.issuedAt || message.expiresAt - message.issuedAt > 30000) return false;
  const payload = message.payload || {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;

  if (message.type === "touch.tap") {
    return [payload.x, payload.y].every(Number.isFinite) &&
      payload.x >= 0 && payload.x <= 1 && payload.y >= 0 && payload.y <= 1 &&
      Number.isInteger(payload.durationMs) && payload.durationMs >= 20 && payload.durationMs <= 1500;
  }
  if (message.type === "touch.swipe") {
    return [payload.x1, payload.y1, payload.x2, payload.y2].every(Number.isFinite) &&
      [payload.x1, payload.y1, payload.x2, payload.y2].every(value => value >= 0 && value <= 1) &&
      Number.isInteger(payload.durationMs) && payload.durationMs >= 40 && payload.durationMs <= 5000;
  }
  if (message.type === "touch.pinch") {
    return ["x1", "y1", "x2", "y2", "x1b", "y1b", "x2b", "y2b"].every(key =>
      Number.isFinite(payload[key]) && payload[key] >= 0 && payload[key] <= 1
    ) && Number.isInteger(payload.durationMs) && payload.durationMs >= 80 && payload.durationMs <= 2500;
  }
  if (message.type === "text.commit") {
    return typeof payload.text === "string" && payload.text.length <= 2000;
  }
  if (message.type === "key.send") {
    return ["ENTER", "BACKSPACE", "TAB", "ESCAPE", "LEFT", "RIGHT", "UP", "DOWN", "HOME", "END", "DELETE"].includes(payload.key);
  }
  if (message.type === "settings.quality") {
    return Number.isInteger(payload.longSide) && payload.longSide >= 480 && payload.longSide <= 1920 &&
      Number.isInteger(payload.fps) && payload.fps >= 15 && payload.fps <= 60;
  }
  return message.type === "session.stop" || message.type === "device.ping";
}

export class DirectRemoteSession {
  constructor(options) {
    this.pairing = options.pairing;
    this.onState = options.onState || (() => {});
    this.onStream = options.onStream || (() => {});
    this.onDataState = options.onDataState || (() => {});
    this.onStats = options.onStats || (() => {});
    this.client = null;
    this.channel = null;
    this.pc = null;
    this.dataChannel = null;
    this.sessionId = randomId();
    this.seq = 0;
    this.remoteSeq = 0;
    this.remoteIds = new Set();
    this.pendingCandidates = [];
    this.statsTimer = 0;
    this.lastBytes = 0;
    this.totalBytes = 0;
    this.lastStatsAt = performance.now();
    this.reconnectAttempts = 0;
    this.iceRestartInFlight = false;
    this.awaitingRemoteAnswer = false;
    this.closed = false;
  }

  async connect() {
    const sdk = window.AblyPubSub;
    if (!sdk || typeof sdk.createClient !== "function") {
      throw new Error("Ably Pub/Sub SDKを読み込めませんでした。");
    }

    this.client = sdk.createClient({
      authCallback: async (_params, callback) => {
        try {
          const proof = this.pairing.controllerSecret || this.pairing.pairSecret;
          if (!proof) throw new Error("QRの有効期限が切れています。Androidで新しいQRを発行してください。");
          const details = await jsonpAuth(this.pairing.api, {
            pairId: this.pairing.pairId,
            role: "web",
            proof
          });
          if (details.controllerSecret) {
            this.pairing.controllerSecret = details.controllerSecret;
            localStorage.setItem("remote.controller." + this.pairing.pairId, details.controllerSecret);
            sessionStorage.removeItem("remote.pending." + this.pairing.pairId);
            this.pairing.pairSecret = "";
          }
          callback(null, details.token);
        } catch (error) {
          this.authCallbackError = error?.message || String(error);
          callback(error, null);
        }
      }
    });

    await new Promise((resolve, reject) => {
      let settled = false;
      const connection = this.client.connection;
      const describe = change => {
        const reason = change?.reason || connection.errorReason || {};
        return [
          "state=" + (change?.current || connection.state || "unknown"),
          reason.message ? "message=" + reason.message : "",
          reason.code ? "code=" + reason.code : "",
          reason.statusCode ? "http=" + reason.statusCode : ""
        ].filter(Boolean).join(" / ");
      };
      const finish = (error = null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (error) reject(error);
        else resolve();
      };
      const timeout = window.setTimeout(() => {
        finish(new Error("Ably接続タイムアウト（" + describe() + "）。Safariの通信制限・Ably接続先・認証トークンを確認してください。"));
      }, 30000);
      connection.on("connecting", change => {
        if (!settled) this.onState("ably-connecting", describe(change));
      });
      connection.on("disconnected", change => {
        if (!settled) this.onState("ably-disconnected", describe(change));
      });
      connection.on("suspended", change => {
        if (!settled) this.onState("ably-suspended", describe(change));
      });
      connection.once("connected", () => finish());
      connection.once("failed", change => {
        finish(new Error("Ably接続失敗（" + describe(change) + "）"));
      });
    });

    this.channel = this.client.channels.get(this.pairing.channelName);
    await this.channel.subscribe(message => {
      const signal = typeof message.data === "string" ? safeJson(message.data) : message.data;
      if (!signal || signal.from === "web") return;
      this.handleSignal(signal).catch(error => this.onState("failed", error.message));
    });

    await this.publishSignal({ type: "join", sessionId: this.sessionId });
    this.onState("waiting-android", "Android側で画面共有を許可してください。");
  }

  async publishSignal(signal) {
    if (!this.channel || this.closed) return;
    await this.channel.publish("signal", JSON.stringify({
      ...signal,
      from: "web",
      sessionId: signal.sessionId || this.sessionId
    }));
  }

  async handleSignal(signal) {
    if (signal.sessionId !== this.sessionId) return;
    if (signal.type === "offer") {
      await this.acceptOffer(signal.sdp);
    } else if (signal.type === "answer") {
      if (!this.pc || !signal.sdp || sdpHasRelay(signal.sdp)) return;
      if (this.awaitingRemoteAnswer) {
        await this.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
        this.awaitingRemoteAnswer = false;
        this.iceRestartInFlight = false;
        for (const candidate of this.pendingCandidates.splice(0)) {
          await this.pc.addIceCandidate(candidate);
        }
        this.onState("reconnected", "ICE再交渉が完了しました。");
      }
    } else if (signal.type === "candidate") {
      if (!signal.candidate || isRelayCandidate(signal.candidate)) {
        this.onState("relay-candidate-rejected", "relay candidateを拒否しました。");
        return;
      }
      const candidate = new RTCIceCandidate({
        candidate: signal.candidate,
        sdpMid: signal.sdpMid,
        sdpMLineIndex: signal.sdpMLineIndex
      });
      if (this.pc?.remoteDescription && !this.awaitingRemoteAnswer) {
        await this.pc.addIceCandidate(candidate);
      } else if (this.pendingCandidates.length < 256) {
        this.pendingCandidates.push(candidate);
      } else {
        this.onState("failed", "ICE候補が多すぎるため接続を中断しました。");
      }
    } else if (signal.type === "device-stopped") {
      this.onState("device-stopped", "Android側で停止されました。");
      this.close();
    }
  }

  async acceptOffer(sdp) {
    if (!sdp || sdpHasRelay(sdp)) {
      this.onState("relay-candidate-rejected", "remote SDPにrelay candidateが含まれています。");
      return;
    }
    this.closePeerOnly();
    this.pc = new RTCPeerConnection({
      iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
      iceTransportPolicy: "all",
      bundlePolicy: "max-bundle"
    });

    this.pc.addEventListener("track", event => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      this.onStream(stream);
    });
    this.pc.addEventListener("datachannel", event => this.attachDataChannel(event.channel));
    this.pc.addEventListener("icecandidate", event => {
      const candidate = event.candidate;
      if (!candidate) return;
      if (isRelayCandidate(candidate.candidate)) {
        this.onState("relay-candidate-rejected", "local relay candidateを拒否しました。");
        return;
      }
      this.publishSignal({
        type: "candidate",
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
        candidate: candidate.candidate
      }).catch(() => {});
    });
    this.pc.addEventListener("iceconnectionstatechange", () => {
      const state = this.pc?.iceConnectionState || "closed";
      if (state === "connected" || state === "completed") {
        this.onState("connected", "WebRTC直接接続中");
        this.startStats();
      } else {
        this.onState(state);
        if (state === "failed") this.tryIceRestart();
      }
    });

    await this.pc.setRemoteDescription({ type: "offer", sdp });
    for (const candidate of this.pendingCandidates.splice(0)) {
      await this.pc.addIceCandidate(candidate);
    }
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.publishSignal({ type: "answer", sdp: answer.sdp });
  }

  attachDataChannel(channel) {
    this.dataChannel = channel;
    channel.binaryType = "arraybuffer";
    channel.addEventListener("open", () => {
      this.onDataState("open");
      this.sendControl("settings.quality", { longSide: 1280, fps: 30 });
    });
    channel.addEventListener("close", () => this.onDataState("closed"));
    channel.addEventListener("error", () => this.onDataState("error"));
    channel.addEventListener("message", event => {
      if (typeof event.data !== "string" || event.data.length > MAX_MESSAGE_BYTES) return;
      const message = safeJson(event.data);
      if (!message || message.sessionId !== this.sessionId) return;
      if (!Number.isSafeInteger(message.seq) || message.seq <= this.remoteSeq) return;
      if (typeof message.id !== "string" || this.remoteIds.has(message.id)) return;
      this.remoteSeq = message.seq;
      this.remoteIds.add(message.id);
      if (this.remoteIds.size > 256) this.remoteIds.delete(this.remoteIds.values().next().value);
      if (message.type === "device.pong") this.onState("connected");
    });
  }

  sendControl(type, payload = {}) {
    if (!this.dataChannel || this.dataChannel.readyState !== "open" || this.closed) return false;
    const message = makeControlMessage(this.sessionId, ++this.seq, type, payload);
    if (!validateControlMessage(message, this.sessionId)) return false;
    const encoded = JSON.stringify(message);
    if (new TextEncoder().encode(encoded).byteLength > MAX_MESSAGE_BYTES) return false;
    this.dataChannel.send(encoded);
    return true;
  }

  async tryIceRestart() {
    if (!this.pc || this.reconnectAttempts >= 3 || this.closed || this.iceRestartInFlight) return;
    this.reconnectAttempts += 1;
    this.iceRestartInFlight = true;
    this.awaitingRemoteAnswer = true;
    this.onStats({ reconnects: this.reconnectAttempts });
    this.onState("reconnecting", "直接接続のICE再起動を試しています。");
    try {
      this.pc.restartIce();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      await this.publishSignal({ type: "offer", sdp: offer.sdp });
    } catch (error) {
      this.awaitingRemoteAnswer = false;
      this.iceRestartInFlight = false;
      this.onState("failed", "ICE再起動に失敗しました: " + error.message);
    }
  }

  startStats() {
    if (this.statsTimer) return;
    this.statsTimer = window.setInterval(async () => {
      if (!this.pc || this.closed) return;
      try {
        const report = await this.pc.getStats();
        let bytes = 0, width = 0, height = 0, fps = 0, rttMs = null;
        let candidateType = null, ipFamily = null, lost = 0, received = 0;
        report.forEach(stat => {
          if (stat.type === "inbound-rtp" && stat.kind === "video") {
            bytes += stat.bytesReceived || 0;
            width = stat.frameWidth || width;
            height = stat.frameHeight || height;
            fps = stat.framesPerSecond || fps;
            lost += stat.packetsLost || 0;
            received += stat.packetsReceived || 0;
          }
          if (stat.type === "candidate-pair" && stat.state === "succeeded" && stat.nominated) {
            if (stat.currentRoundTripTime != null) rttMs = stat.currentRoundTripTime * 1000;
            const local = report.get(stat.localCandidateId);
            const remote = report.get(stat.remoteCandidateId);
            candidateType = local?.candidateType || remote?.candidateType || candidateType;
            const address = local?.address || remote?.address || "";
            ipFamily = address.includes(":") ? "IPv6" : address ? "IPv4" : ipFamily;
          }
        });
        const now = performance.now();
        const elapsed = Math.max(0.1, (now - this.lastStatsAt) / 1000);
        const delta = Math.max(0, bytes - this.lastBytes);
        this.totalBytes += delta;
        this.lastBytes = bytes;
        this.lastStatsAt = now;
        this.onStats({
          width, height, fps, rttMs, candidateType, ipFamily,
          packetLoss: lost + received > 0 ? (lost / (lost + received)) * 100 : null,
          mbps: (delta * 8 / elapsed) / 1000000,
          totalBytes: this.totalBytes,
          reconnects: this.reconnectAttempts
        });
      } catch {
        // getStats may reject while the connection is closing.
      }
    }, 1000);
  }

  closePeerOnly() {
    if (this.statsTimer) window.clearInterval(this.statsTimer);
    this.statsTimer = 0;
    try { this.dataChannel?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.dataChannel = null;
    this.pc = null;
    this.awaitingRemoteAnswer = false;
    this.iceRestartInFlight = false;
  }

  close() {
    if (this.closed) return;
    // Buffer a stop command on the reliable DataChannel before closing it.
    if (this.dataChannel?.readyState === "open") {
      try {
        const stopMessage = makeControlMessage(this.sessionId, ++this.seq, "session.stop", {});
        this.dataChannel.send(JSON.stringify(stopMessage));
      } catch {}
    }
    this.closed = true;
    this.closePeerOnly();
    try {
      const stopPublish = this.channel?.publish("signal", JSON.stringify({
        from: "web", type: "stop", sessionId: this.sessionId
      }));
      if (stopPublish && typeof stopPublish.catch === "function") stopPublish.catch(() => {});
    } catch {}
    try { this.channel?.detach(); } catch {}
    try { this.client?.close(); } catch {}
    this.channel = null;
    this.client = null;
  }
}

function safeJson(value) {
  try { return JSON.parse(value); } catch { return null; }
}
