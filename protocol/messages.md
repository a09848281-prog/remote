# DataChannel protocol draft v1

All commands are untrusted input, including commands originating from a previously paired browser. Pairing is not a substitute for per-session authorization.

## Envelope
```json
{
  "v": 1,
  "id": "128-bit-random-id",
  "sessionId": "active-session",
  "seq": 42,
  "type": "touch.tap",
  "issuedAt": 1797100000000,
  "expiresAt": 1797105000000,
  "payload": { "x": 0.5, "y": 0.5, "durationMs": 60 }
}
```

## Initial allowlist (not yet wired to Android)
- `touch.tap`: normalized x/y in [0,1], duration 20..1000ms
- `touch.swipe`: normalized start/end x/y, duration 40..5000ms
- `device.ping`: no payload
- `session.stop`: no payload; local confirmation/authorization remains authoritative

## Rejection rules
Unknown message types, invalid version, missing session, expired timestamp, replayed ID/sequence, malformed JSON, payload over 16 KiB, non-finite coordinates, coordinates outside [0,1], and commands sent while channel is not open are rejected. The Android side must independently validate every field; browser validation is only usability, not security.

No arbitrary shell, file transfer, app-launch, hidden input capture, or raw code-evaluation command exists in this protocol.
