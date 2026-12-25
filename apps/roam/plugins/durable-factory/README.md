# Durable Factory & Local Voice Plugin (`pi.durable-factory`)

Portable, work-safe plugin providing Spot-parity workflows inside Pi Roam and the `pi` coding-agent extension:

- Durable Gherkin discovery (`discoverScenarios`) with deterministic IDs and SHA-256 content hashes.
- Scenario grooming (`groomScenario`) with runner targets (`playwright`, `maestro`, `replay`, `api`), risk tiers, and ISO 42001 evidence levels.
- Playwright and Maestro UI receipt normalization (`uiProofOnly: true`).
- Idempotent `build -> test -> deploy -> runtime_verify` pipeline state with exact `scopeRevision` approval gates and mechanical `spoken_untrusted` refusal.
- Local walkie-talkie push-to-talk and full-duplex 2-stage duck/flush barge-in controller.
- Streamable HTTP MCP 2.0 client with OAuth 2.1 device-code initiation.

## Configuration

Set `MCP_HUB_URL` (default `http://127.0.0.1:8787`), `MCP_SESSION_TOKEN`, and `VOICE_REALTIME_URL` (default `ws://127.0.0.1:8765/v1/realtime`).
