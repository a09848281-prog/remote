# Architecture & decisions

## Trust boundaries
1. Android app process: local capture, permissions, foreground notification, gesture dispatch.
2. Browser origin: UI, video decode, input capture, local diagnostics.
3. Signaling provider: pairing and SDP/ICE exchange only; never media or control payload.
4. Android OS: final authority for capture, accessibility, microphone and secure content.

## Data path
`Android MediaProjection -> encoder -> WebRTC video sender -> direct peer -> browser video element`
`Browser pointer/keyboard intent -> WebRTC DataChannel -> authenticated Android command dispatcher -> permitted Android API`
`Signaling adapter -> provider -> remote SDP/ICE only`

## Direct-only invariant
- ICE configuration must contain STUN only.
- Both local and remote relay candidates are rejected.
- No relay candidate pair may ever become selected.
- On failed ICE checks, show a user-readable failure and diagnostics; do not silently enable TURN.
- Automated tests must assert that a relay candidate is rejected.

## Signaling adapter boundary
The provider is not selected yet. Implement only against a narrow interface:
- `connect(deviceId, browserKey)`
- `publish(message)`
- `subscribe(handler)`
- `close()`

Provider credentials must be short-lived, scoped, issued by a trusted endpoint, and never compiled into Web assets or APK resources. Do not place a provider master API key in GitHub Secrets for a static-only client.

## DataChannel message envelope
Every message has:
- `v`: protocol version
- `id`: unique message ID
- `type`: allowlisted command type
- `sessionId`: current session binding
- `seq`: monotonic sequence
- `issuedAt` / `expiresAt`
- `payload`: validated bounded object

Reject unknown type, bad version, stale session, expired message, replayed ID/sequence, oversized payload and out-of-range values. Never accept arbitrary method names or raw code.

## Initial scope limits
- The first repository commit is a development scaffold, not a production remote-control system.
- No signaling service, token issuer or persistent trust store is included until selected and threat-modeled.
- Remote input only runs after a separately disclosed, affirmative AccessibilityService consent and user-enabled service. No hidden control or security-control bypass.
- No screen capture or media is persisted.
