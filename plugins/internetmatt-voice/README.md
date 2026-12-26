# Voice

A portable, zero-secret **Pi Roam** plugin adding a local walkie-talkie push-to-talk (PTT) and barge-in voice console backed by a local **Gemma** lead agent (Magnitude / MLX first, optional OpenAI-compatible gateway override).

- **Local TTS/STT:** Browser Web Speech recognition and Apple/Web Speech synthesis out of the box, with an optional `ws://127.0.0.1:8790/v1/realtime` (`wss://` required off-loopback) speech-to-speech transport slot.
- **Provider presets:** `magnitude` (`http://127.0.0.1:11434/v1`), `mlx` (`http://127.0.0.1:8080/v1`), and `gateway` (`http://127.0.0.1:8000/v1` with Realtime WS `ws://127.0.0.1:8790/v1/realtime`, a neutral loopback OpenAI-compatible default).
- **Fail-closed spoken authority:** Spoken turns are recorded strictly as `read_only_draft` and never carry mutating or destructive approval authority.
- **Model provenance:** Every lead reply records `requestedModel`, `reportedModel`, and `modelMismatch`.

## Run a local Gemma backend

```sh
# Option 1: Magnitude local inference
magnitude app open
# or headless:
magnitude serve

# Option 2: MLX on Apple Silicon
mlx_lm.server --model mlx-community/gemma-3-12b-it-4bit --port 8080
```

## Install locally

```sh
pi-roam plugin install ./plugins/internetmatt-voice
```

## Verify

```sh
npm run check
npm test
```
