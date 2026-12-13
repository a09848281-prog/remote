import { DirectRemoteSession, parsePairingUrl } from "./remote-session.js";

function initApp() {

const $ = selector => document.querySelector(selector);
const ui = {
  frame: $("#screenFrame"),
  video: $("#remoteVideo"),
  connect: $("#connectButton"),
  stop: $("#stopButton"),
  status: $("#pairStatus"),
  auth: $("#authState"),
  quality: $("#qualitySelect"),
  text: $("#remoteTextInput")
};

let pairing = null;
let session = null;
let composing = false;
let skipNextInput = false;
let pointerMap = new Map();
let pinchStart = null;
let pinchPointerIds = new Set();
let pinchSent = false;

function setStatus(state, detail = "") {
  const connected = state === "connected";
  $("#connectionText").textContent = connected ? "接続中" : state === "failed" ? "直接接続できません" : state;
  $("#connectionPill").dataset.state = connected ? "connected" : "offline";
  $("#iceState").textContent = state;
  if (detail) ui.status.textContent = detail;
}
function setDiagnostic(id, value) {
  const node = $(id);
  if (node) node.textContent = value;
}
function updateButtons() {
  ui.connect.disabled = !pairing || !!session;
  ui.stop.disabled = !session;
  ui.connect.textContent = session ? "接続中" : "接続";
}

function createSession() {
  session = new DirectRemoteSession({
    pairing,
    onState: (state, detail) => {
      setStatus(state, detail);
      updateButtons();
    },
    onStream: stream => {
      ui.video.srcObject = stream;
      ui.frame.dataset.live = "true";
      ui.video.play().catch(() => {});
    },
    onDataState: value => setDiagnostic("#dataState", value),
    onStats: stats => {
      if (stats.width && stats.height) $("#resolutionText").textContent = stats.width + " × " + stats.height;
      $("#fpsText").textContent = stats.fps ? stats.fps.toFixed(0) + " fps" : "— fps";
      $("#bitrateText").textContent = stats.mbps ? stats.mbps.toFixed(2) + " Mbps" : "— Mbps";
      $("#rttText").textContent = stats.rttMs == null ? "— ms" : stats.rttMs.toFixed(0) + " ms";
      $("#sessionBytes").textContent = stats.totalBytes == null ? "—" : (stats.totalBytes / 1000000).toFixed(2) + " MB";
      setDiagnostic("#candidateType", stats.candidateType || "—");
      setDiagnostic("#ipFamily", stats.ipFamily || "—");
      setDiagnostic("#packetLoss", stats.packetLoss == null ? "—" : stats.packetLoss.toFixed(2) + "%");
      setDiagnostic("#reconnectCount", String(stats.reconnects || 0));
    }
  });
}

async function connect() {
  if (!pairing || session) return;
  createSession();
  ui.connect.disabled = true;
  ui.auth.textContent = "認証中";
  setStatus("Ably接続中", "短期トークンを取得しています…");
  try {
    await session.connect();
    ui.auth.textContent = "認証済み";
    ui.stop.disabled = false;
    ui.status.textContent = "接続要求を送信しました。Android側で画面共有を許可してください。";
  } catch (error) {
    ui.auth.textContent = "認証失敗";
    ui.status.textContent = "接続できません: " + error.message;
    session.close();
    session = null;
    setStatus("未接続");
    updateButtons();
  }
}

function disconnect() {
  if (!session) return;
  session.close();
  session = null;
  ui.video.srcObject = null;
  ui.frame.dataset.live = "false";
  ui.auth.textContent = "未接続";
  setStatus("未接続");
  updateButtons();
}

function normalizePoint(clientX, clientY) {
  const rect = ui.frame.getBoundingClientRect();
  const videoWidth = ui.video.videoWidth;
  const videoHeight = ui.video.videoHeight;
  if (!videoWidth || !videoHeight) return null;
  const scale = Math.min(rect.width / videoWidth, rect.height / videoHeight);
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = rect.left + (rect.width - renderedWidth) / 2;
  const offsetY = rect.top + (rect.height - renderedHeight) / 2;
  const x = (clientX - offsetX) / renderedWidth;
  const y = (clientY - offsetY) / renderedHeight;
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

function resetPointerState() {
  pointerMap.clear();
  pinchStart = null;
  pinchPointerIds.clear();
  pinchSent = false;
}

function pointerDown(event) {
  if (!session || !ui.video.videoWidth) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (pointerMap.size >= 2) return;
  const point = normalizePoint(event.clientX, event.clientY);
  if (!point) return;
  ui.frame.setPointerCapture(event.pointerId);
  pointerMap.set(event.pointerId, { start: point, current: point, at: performance.now(), moved: false });
  if (pointerMap.size === 2) {
    pinchStart = Array.from(pointerMap.values()).map(item => item.current);
    pinchPointerIds = new Set(pointerMap.keys());
    pinchSent = false;
  }
}

function pointerMove(event) {
  const item = pointerMap.get(event.pointerId);
  if (!item) return;
  const point = normalizePoint(event.clientX, event.clientY);
  if (!point) return;
  item.current = point;
  if (Math.hypot(point.x - item.start.x, point.y - item.start.y) > 0.012) item.moved = true;
}

function pointerUp(event) {
  const item = pointerMap.get(event.pointerId);
  if (!item || !session) return;
  if (pinchPointerIds.has(event.pointerId)) {
    if (!pinchSent && pointerMap.size === 2 && pinchStart) {
      const others = Array.from(pointerMap.entries()).filter(([id]) => id !== event.pointerId);
      if (others.length) {
        const other = others[0][1];
        const duration = Math.max(80, Math.min(2500, Math.round(performance.now() - item.at)));
        session.sendControl("touch.pinch", {
          x1: pinchStart[0].x, y1: pinchStart[0].y,
          x2: pinchStart[1].x, y2: pinchStart[1].y,
          x1b: item.current.x, y1b: item.current.y,
          x2b: other.current.x, y2b: other.current.y,
          durationMs: duration
        });
      }
      pinchSent = true;
    }
    pointerMap.delete(event.pointerId);
    if (pointerMap.size === 0) resetPointerState();
    return;
  }
  const duration = Math.max(40, Math.min(1500, Math.round(performance.now() - item.at)));
  if (item.moved) {
    session.sendControl("touch.swipe", {
      x1: item.start.x, y1: item.start.y, x2: item.current.x, y2: item.current.y,
      durationMs: Math.max(40, Math.min(5000, duration))
    });
  } else {
    session.sendControl("touch.tap", {
      x: item.current.x, y: item.current.y, durationMs: duration
    });
  }
  pointerMap.delete(event.pointerId);
}

function pointerCancel(event) {
  if (pinchPointerIds.has(event.pointerId)) {
    pointerMap.delete(event.pointerId);
    pinchSent = true;
    if (pointerMap.size === 0) resetPointerState();
    return;
  }
  pointerMap.delete(event.pointerId);
  pinchStart = null;
}

ui.frame.addEventListener("pointerdown", pointerDown);
ui.frame.addEventListener("pointermove", pointerMove);
ui.frame.addEventListener("pointerup", pointerUp);
ui.frame.addEventListener("pointercancel", pointerCancel);
ui.frame.addEventListener("contextmenu", event => event.preventDefault());
window.addEventListener("blur", resetPointerState);

ui.text.addEventListener("compositionstart", () => { composing = true; });
ui.text.addEventListener("compositionend", event => {
  composing = false;
  if (event.data) session?.sendControl("text.commit", { text: event.data });
  ui.text.value = "";
  skipNextInput = true;
});
ui.text.addEventListener("input", event => {
  if (composing || event.isComposing) return;
  if (skipNextInput) {
    skipNextInput = false;
    return;
  }
  const value = ui.text.value;
  if (value) session?.sendControl("text.commit", { text: value });
  ui.text.value = "";
});
ui.text.addEventListener("keydown", event => {
  const keys = {
    Enter: "ENTER", Backspace: "BACKSPACE", Tab: "TAB", Escape: "ESCAPE",
    ArrowLeft: "LEFT", ArrowRight: "RIGHT", ArrowUp: "UP", ArrowDown: "DOWN",
    Home: "HOME", End: "END", Delete: "DELETE"
  };
  if (keys[event.key]) {
    event.preventDefault();
    session?.sendControl("key.send", { key: keys[event.key] });
  }
});

ui.quality.addEventListener("change", () => {
  const parts = ui.quality.value.split(":").map(Number);
  session?.sendControl("settings.quality", { longSide: parts[0], fps: parts[1] });
});
ui.connect.addEventListener("click", connect);
ui.stop.addEventListener("click", disconnect);
window.addEventListener("pagehide", disconnect);

pairing = parsePairingUrl();
if (pairing) {
  updateButtons();
  setStatus("接続準備完了", "ペアリング情報を読み込みました。接続を開始します。");
  connect();
} else {
  ui.status.textContent = "Androidアプリで表示したQRコードを読み取ってください。";
  updateButtons();
  setStatus("ペアリング待ち");
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

}

if (typeof document !== "undefined") initApp();
