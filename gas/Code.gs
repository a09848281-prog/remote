/**
 * Remote pairing and Ably short-lived token broker.
 * Script Property required: ABLY_API_KEY = <appId.keyId:secret>
 * This API never transports media, audio or control packets.
 */
const PAIR_PREFIX = "REMOTE_PAIR_";
const PAIR_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const QR_TTL_MS = 2 * 60 * 1000;
const TOKEN_TTL_SECONDS = 5 * 60; // Ably-compatible JWT lifetime; SDK renews through authCallback.

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    let result;
    switch (p.op) {
      case "health": result = { ok: true, service: "Remote Pairing API", version: "1.2.0", auth: "ably-jwt", tokenFormat: "JWT", tokenTtlSeconds: TOKEN_TTL_SECONDS, tokenCapabilities: ["publish", "subscribe"] }; break;
      case "create": result = createPairing_(); break;
      case "refresh": result = refreshPairing_(p.pairId, p.proof); break;
      case "auth": result = issueToken_(p); break;
      case "revoke": result = revokePairing_(p.pairId, p.proof); break;
      default: result = { ok: false, error: "unknown-operation" };
    }
    return respond_(result, p.callback);
  } catch (err) {
    return respond_({ ok: false, error: String(err && err.message || err) }, p.callback);
  }
}

function createPairing_() {
  const pairId = Utilities.getUuid().replace(/-/g, "");
  const pairSecret = randomSecret_();
  const deviceSecret = randomSecret_();
  const now = Date.now();
  const record = {
    pairId: pairId,
    channelName: "remote:" + pairId,
    pairHash: sha256_(pairSecret),
    deviceHash: sha256_(deviceSecret),
    controllerHash: "",
    claimed: false,
    createdAt: now,
    qrExpiresAt: now + QR_TTL_MS,
    expiresAt: now + PAIR_TTL_MS
  };
  PropertiesService.getScriptProperties().setProperty(PAIR_PREFIX + pairId, JSON.stringify(record));
  return {
    ok: true,
    pairId: pairId,
    pairSecret: pairSecret,
    deviceSecret: deviceSecret,
    channelName: record.channelName,
    expiresAt: record.qrExpiresAt
  };
}

function refreshPairing_(pairId, proof) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const record = getPairing_(pairId);
    verifyProof_(record, proof, "deviceHash");
    const pairSecret = randomSecret_();
    record.pairHash = sha256_(pairSecret);
    record.qrExpiresAt = Date.now() + QR_TTL_MS;
    record.expiresAt = Date.now() + PAIR_TTL_MS;
    record.claimed = false;
    PropertiesService.getScriptProperties().setProperty(PAIR_PREFIX + pairId, JSON.stringify(record));
    return {
      ok: true,
      pairId: pairId,
      pairSecret: pairSecret,
      deviceSecret: proof,
      channelName: record.channelName,
      expiresAt: record.qrExpiresAt
    };
  } finally {
    lock.releaseLock();
  }
}

function issueToken_(params) {
  const pairId = safePairId_(params.pairId);
  const role = String(params.role || "");
  const proof = String(params.proof || "");
  if (proof.length < 32 || proof.length > 256) throw new Error("invalid-proof");

  let record;
  let newControllerSecret = "";
  let pairingProofHash = "";
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    record = getPairing_(pairId);
    const digest = sha256_(proof);
    if (role === "device") {
      if (digest !== record.deviceHash) throw new Error("device-auth-denied");
    } else if (role === "web") {
      if (record.controllerHash && digest === record.controllerHash) {
        // Existing paired browser.
      } else if (!record.claimed && Date.now() <= record.qrExpiresAt && digest === record.pairHash) {
        // Do not consume the one-time QR until Ably token issuance succeeds.
        newControllerSecret = randomSecret_();
        pairingProofHash = digest;
      } else {
        throw new Error("pairing-token-invalid-or-expired");
      }
    } else {
      throw new Error("invalid-role");
    }
  } finally {
    lock.releaseLock();
  }

  const clientId = (role === "device" ? "remote-device-" : "remote-browser-") + pairId;
  const capability = {};
  capability[record.channelName] = ["publish", "subscribe"];
  const tokenDetails = requestAblyToken_(clientId, capability);

  if (newControllerSecret) {
    lock.waitLock(10000);
    try {
      const latest = getPairing_(pairId);
      if (latest.claimed || Date.now() > latest.qrExpiresAt || latest.pairHash !== pairingProofHash) {
        throw new Error("pairing-token-already-used-or-expired");
      }
      latest.controllerHash = sha256_(newControllerSecret);
      latest.pairHash = "";
      latest.claimed = true;
      PropertiesService.getScriptProperties().setProperty(PAIR_PREFIX + pairId, JSON.stringify(latest));
    } finally {
      lock.releaseLock();
    }
  }

  tokenDetails.ok = true;
  if (newControllerSecret) tokenDetails.controllerSecret = newControllerSecret;
  return tokenDetails;
}

/**
 * Issues an Ably-compatible JWT directly, matching the working web3 v3.x
 * authentication flow. The API key secret never leaves Apps Script.
 */
function requestAblyToken_(clientId, capability) {
  const apiKey = String(PropertiesService.getScriptProperties().getProperty("ABLY_API_KEY") || "").trim();
  const separator = apiKey.indexOf(":");
  if (separator < 1 || separator === apiKey.length - 1) {
    throw new Error("ABLY_API_KEY is missing or invalid. Save the complete keyName:keySecret in Script Properties.");
  }

  const keyName = apiKey.slice(0, separator);
  const keySecret = apiKey.slice(separator + 1);
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + TOKEN_TTL_SECONDS;
  const header = { typ: "JWT", alg: "HS256", kid: keyName };
  const claims = {
    iat: issuedAt,
    exp: expiresAt,
    "x-ably-clientId": String(clientId),
    "x-ably-capability": JSON.stringify(capability)
  };

  const signingInput = base64UrlJson_(header) + "." + base64UrlJson_(claims);
  const signature = Utilities.computeHmacSha256Signature(signingInput, keySecret);
  const jwt = signingInput + "." + Utilities.base64EncodeWebSafe(signature).replace(/=+$/g, "");

  return {
    token: jwt,
    clientId: String(clientId),
    expiresAt: expiresAt * 1000
  };
}

/** JSON -> unpadded Base64URL, as required by JWT. */
function base64UrlJson_(value) {
  return Utilities.base64EncodeWebSafe(
    Utilities.newBlob(JSON.stringify(value), "application/json").getBytes()
  ).replace(/=+$/g, "");
}

function revokePairing_(pairId, proof) {
  const record = getPairing_(pairId);
  verifyProof_(record, proof, "deviceHash");
  PropertiesService.getScriptProperties().deleteProperty(PAIR_PREFIX + pairId);
  return { ok: true, revoked: true };
}

function getPairing_(pairId) {
  const id = safePairId_(pairId);
  const properties = PropertiesService.getScriptProperties();
  const raw = properties.getProperty(PAIR_PREFIX + id);
  if (!raw) throw new Error("pairing-not-found");
  const record = JSON.parse(raw);
  if (Date.now() > Number(record.expiresAt || 0)) {
    properties.deleteProperty(PAIR_PREFIX + id);
    throw new Error("pairing-expired");
  }
  return record;
}

function verifyProof_(record, proof, field) {
  if (!proof || sha256_(String(proof)) !== record[field]) {
    throw new Error("pairing-authentication-failed");
  }
}

function safePairId_(value) {
  const id = String(value || "");
  if (!/^[a-f0-9]{32}$/i.test(id)) throw new Error("invalid-pair-id");
  return id;
}

function randomSecret_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
}

function sha256_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, "");
}

function respond_(result, callback) {
  const json = JSON.stringify(result);
  if (callback) {
    if (!/^RemoteAuthCB\.callbacks\.cb_[a-f0-9]{32}$/.test(callback)) {
      return ContentService.createTextOutput('{"ok":false,"error":"invalid-callback"}')
        .setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(callback + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
