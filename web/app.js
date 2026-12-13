import { DirectRemoteSession, parsePairingUrl, isValidPairingQrUrl } from "./remote-session.js";

function initApp() {

const $ = selector => document.querySelector(selector);
const ui = {
  frame: $("#screenFrame"),
  video: $("#remoteVideo"),
  connect: $("#connectButton"),
  stop: $("#stopButton"),
  status: $("#pairStatus"),
  scanButton: $("#scanQrButton"),
  scanPanel: $("#qrScanner"),
  scanVideo: $("#qrVideo"),
  scanStatus: $("#qrScanStatus"),
  stopScan: $("#stopQrButton"),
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
let qrStream = null;
let qrAnimation = 0;
let qrLastFrameAt = 0;
let qrHandling = false;
const qrCanvas = document.createElement("canvas");
const qrContext = qrCanvas.getContext("2d", { willReadFrequently: true });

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
  ui.scanButton.disabled = !!session;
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
  ui.scanButton.disabled = true;
  ui.auth.textContent = "認証中";
  setStatus("Ably接続中", "短期トークンを取得しています…");
  try {
    await session.connect();
    ui.auth.textContent = "認証済み";
    ui.stop.disabled = false;
    ui.status.textContent = "接続要求を送信しました。Android側で画面共有を許可してください。";
  } catch (error) {
    ui.auth.textContent = "認証失敗";
    const authDetail = session?.authCallbackError;
    ui.status.textContent = "接続できません: " + error.message +
      (authDetail && authDetail !== error.message ? " / 認証詳細: " + authDetail : "");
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

function stopQrScanner(hidePanel = true) {
  if (qrAnimation) cancelAnimationFrame(qrAnimation);
  qrAnimation = 0;
  if (qrStream) {
    qrStream.getTracks().forEach(track => track.stop());
    qrStream = null;
  }
  if (ui.scanVideo) ui.scanVideo.srcObject = null;
  qrHandling = false;
  ui.scanButton.disabled = !!session;
  if (hidePanel) ui.scanPanel.hidden = true;
}

function handleScannedQr(value) {
  if (qrHandling) return;
  if (!isValidPairingQrUrl(value, location.href)) {
    ui.scanStatus.textContent = "Remoteアプリが表示したQRコードをカメラに映してください。";
    return;
  }
  qrHandling = true;
  try {
    const nextPairing = parsePairingUrl(value);
    if (!nextPairing) throw new Error("ペアリング情報を読み取れませんでした。");
    pairing = nextPairing;
    stopQrScanner();
    ui.auth.textContent = "ペアリング済み";
    updateButtons();
    setStatus("ペアリング完了", "QRコードを読み取りました。Android端末への接続を開始します。");
    connect();
  } catch (error) {
    qrHandling = false;
    ui.scanStatus.textContent = "読み取りエラー: " + error.message;
  }
}

function scanQrFrame() {
  if (!qrStream) return;
  const video = ui.scanVideo;
  const now = performance.now();
  if (video.readyState >= 2 && now - qrLastFrameAt >= 120) {
    qrLastFrameAt = now;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (sourceWidth && sourceHeight) {
      const width = Math.min(960, sourceWidth);
      const height = Math.round(sourceHeight * width / sourceWidth);
      if (qrCanvas.width !== width || qrCanvas.height !== height) {
        qrCanvas.width = width;
        qrCanvas.height = height;
      }
      qrContext.drawImage(video, 0, 0, width, height);
      const frame = qrContext.getImageData(0, 0, width, height);
      const result = window.jsQR?.(frame.data, width, height, { inversionAttempts: "dontInvert" });
      if (result?.data) {
        handleScannedQr(result.data);
        if (!qrHandling && qrStream) qrAnimation = requestAnimationFrame(scanQrFrame);
        return;
      }
    }
  }
  qrAnimation = requestAnimationFrame(scanQrFrame);
}

async function startQrScanner() {
  if (session) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.jsQR) {
    ui.scanPanel.hidden = false;
    ui.scanStatus.textContent = "このブラウザではカメラ読み取りを利用できません。Safari/Chromeを最新版にしてHTTPSで開いてください。";
    return;
  }
  stopQrScanner(false);
  ui.scanPanel.hidden = false;
  ui.scanButton.disabled = true;
  ui.scanStatus.textContent = "カメラの使用を許可してください。";
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });
    ui.scanVideo.srcObject = qrStream;
    await ui.scanVideo.play();
    ui.scanStatus.textContent = "AndroidアプリのQRコードを映してください。読み取ると自動で接続します。";
    qrLastFrameAt = 0;
    qrAnimation = requestAnimationFrame(scanQrFrame);
  } catch (error) {
    stopQrScanner(false);
    const reason = error?.name === "NotAllowedError"
      ? "カメラの使用が許可されていません。ブラウザ設定でカメラを許可してください。"
      : error?.name === "NotFoundError"
        ? "カメラが見つかりません。"
        : "カメラを起動できません: " + (error?.message || error);
    ui.scanStatus.textContent = reason;
  }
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
ui.scanButton.addEventListener("click", startQrScanner);
ui.stopScan.addEventListener("click", () => stopQrScanner());
ui.connect.addEventListener("click", connect);
ui.stop.addEventListener("click", disconnect);
window.addEventListener("pagehide", () => {
  disconnect();
  stopQrScanner();
});

pairing = parsePairingUrl();
if (pairing) {
  updateButtons();
  setStatus("接続準備完了", "ペアリング情報を読み込みました。接続を開始します。");
  connect();
} else {
  ui.status.textContent = "Androidアプリで「接続待機を開始・QR表示」を押し、このページの「QRコードを読み取ってペアリング」から読み取ってください。";
  updateButtons();
  setStatus("ペアリング待ち");
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

}

if (typeof document !== "undefined") initApp();
