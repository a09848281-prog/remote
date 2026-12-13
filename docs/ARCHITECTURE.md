# Architecture & security boundaries

## Components

- **Android APK (Kotlin)**: MediaProjection, foreground service, WebRTC peer, AccessibilityService gesture bridge, optional IME bridge.
- **Web/PWA**: browser UI, QR query parsing, Ably signaling client, WebRTC receiver, DataChannel input.
- **Ably Pub/Sub**: QR pairing followed by SDP/ICE signaling only.
- **Google Apps Script**: pair challenge store and short-lived, channel-scoped Ably token issuance.
- **GitHub Actions / Pages**: CI, APK build and static PWA hosting.

## Trust boundaries and data path

```text
Android MediaProjection -> WebRTC video track -> direct P2P -> browser video element
Browser pointer/keyboard -> WebRTC DataChannel -> Android validated command dispatcher -> user-enabled Android API
GAS -> Ably short-lived scoped token
Ably Pub/Sub -> join / offer / answer / ICE candidate only
```

Video and input data do not travel through Ably or GAS. The Ably master API key is stored only in GAS Script Properties (`ABLY_API_KEY`), never in Web assets or APK resources.

## Direct-only transport invariant

- ICE uses Google STUN only in the current implementation.
- TURN/SFU/VPS/self-hosted media relay are not configured.
- Both sides reject relay candidates and remote SDP containing relay candidates.
- Some NAT/firewall combinations cannot establish direct connections. A successful connection across every network is not promised.
- The browser attempts an ICE-restart offer after a failed ICE state. Android now accepts the renegotiation offer and returns an answer; the browser applies it. This code path still requires real-device Wi-Fi/mobile handoff testing, so automatic recovery is not guaranteed.

## Pairing and authentication

- Android creates a pair record through GAS.
- QR challenge expires after approximately 2 minutes and is one-use.
- Android stores the device secret encrypted with Android Keystore.
- Browser stores the pending QR secret in sessionStorage and the long-lived controller secret in localStorage. This browser storage is a remaining security limitation; use only a trusted device and revoke/re-pair after shared-device use.
- GAS issues Ably tokens scoped to one `remote:<pairId>` channel with publish/subscribe capability and a 20-minute TTL.
- The public GAS web app is intended to be called with a pair proof; add rate limiting and abuse monitoring before wider public deployment.

## DataChannel envelope

Messages include protocol version, message ID, session ID, sequence number, issue/expiry times, type and bounded payload. Browser protocol tests cover schema bounds and stale/expired sessions. Android additionally checks session, sequence and expiry before dispatch.

## Android permission model

- MediaProjection requires explicit Android OS approval; this app does not bypass it.
- Touch gestures require the user to enable Remote gesture control in Android Accessibility settings.
- Text input requires the user to enable and select Remote keyboard.
- AccessibilityService does not retrieve window text or content.
- OS-protected screens, secure surfaces, DRM and lock-screen restrictions are not bypassed.

## Lifecycle

The foreground service keeps the Ably signaling session alive while waiting or sharing. The foreground notification contains a stop action. Android may still stop a service under OS/device conditions; production hardening requires lifecycle, process-death and long-duration device tests.

## Non-goals and known gaps

No recording/storage of screen video, screenshots or audio. Current version does not implement bidirectional audio, durable monthly data accounting, multi-controller leases, production signing, guaranteed reconnection, or universal NAT traversal.
