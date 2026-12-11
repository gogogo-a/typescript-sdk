---
'@modelcontextprotocol/server': minor
---

Add `ServerOptions.onRawRequest`, a pre-validation inspection hook for inbound requests. It receives the message exactly as the transport delivered it, before schema validation normalizes `params`, and may return a `ProtocolError` to refuse the request. Leaving the option unset keeps existing behavior.
