# R4 bounded provider-auth amendment

Specification revision SHA256: `ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579`. Previous intent-only READYdf7ee27
and original f6afee69 spec remain historical for all unchanged R1/R2 wire, consent,
UI and state contracts; exact previous report is archived unchanged in
prior-provider-auth-validation-report.md. Fresh independent validation is required
for this bounded amendment before R4 sender implementation. No completed code or
provider behavior is claimed.

[RFC8292 section4.2](https://www.rfc-editor.org/rfc/rfc8292.html#section-4.2)
explicitly permits403 when the public key signing a request differs from the key
used to create a restricted subscription. Opened primary source2026-12-09.
The server cannot prove ownership of a client's otherwise valid browser endpoint
at registration. Thus one foreign-key endpoint can trigger403 while the server's
VAPID configuration works for every other installation. The former global-stop
rule let one client's endpoint suppress all other consenting installations.

Chosen correction:401/403 is terminal provider_auth for that event; revoke only
its still-matching installation generation and clear its encrypted subscription.
Do not retry or globally disable from this response. Independent local startup/
per-admission configuration validation still refuses every send when invalid.
404/410 and all ambiguous/retry/deadline/consent policies are unchanged.

AC6/SC-PWAR-6 must additionally prove two installations: first returns403, second
still reaches its controlled fixture; a stale first-generation auth response
cannot revoke a newly rebound subscription. A local-invalid config control must
still produce zero requests for either installation. No endpoint/user/provider
body is logged. R1/R2 parallel work does not implement sender circuits and remains
within its frozen file ownership; shared DTO/schema need no change.
