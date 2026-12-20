# VisualScore

A browser-based visual score for live music. Build a section-based stage design before a show, then perform it using a live audio input. No cloud account or diffusion GPU is required for the initial release.

## Run

```bash
npm start
```

Open http://localhost:8000 in a modern desktop browser. This is a dependency-free static app; no npm install or build is needed. The bundled synthetic demo is created locally with Web Audio when Play is pressed.

## Studio and live workflow

1. Import a WAV or MP3 (other formats depend on browser decoding support). The waveform and a rough tempo estimate appear. The demo starts with four example scenes.
2. Click the ruler/waveform to move the playhead. Split at the playhead, drag the right edge of a scene, or change its start/end values. Suggest sections uses local energy change points; it does not understand musical structure such as verse/chorus. Rename scenes as needed.
3. Choose a procedural visual style, palette, motif, motion, variation and frequency-band mappings. Recurring motif names preserve the procedural particle pattern across scenes. Attach a local image or muted looping video layer.
4. Play the reference track or enable the microphone for Live mode. Low/mid/high frequency bands control scale, motion, brightness and particle density. This is **frequency-band mapping, not instrument source separation**.
5. Click Stage output, move the new window onto the stage display, and click Fullscreen. The output window shares scene and audio-feature data through BroadcastChannel; no audio is sent to speakers from the microphone. A dropped connection holds the last scene. The main preview can also be made fullscreen.
6. Save project exports the score as JSON. Audio/media are never uploaded; re-import the original audio and attach media after reopening the project. The project file contains settings and media filenames, not media bytes.

## GitHub Pages

This static application can be served directly from the repository root. In GitHub, choose **Settings → Pages → Deploy from a branch → main / (root)**. No build step is required.

Live app: https://hyunkyunghan.github.io/visualscore/

## Design and roadmap

- `core.js`: score schema, timelines, serialization and deterministic scene edits.
- `audio.js`: Web Audio analysis, playback, synthetic demo and microphone capture.
- `visuals.js`: four procedural Canvas 2D animation styles, motif seed and audio feature mapping.
- `app.js`: studio interface and stage window synchronization.
- `generation.js`: optional future HTTP generator adapter; not connected in this version.
- `stage.html`: presentation-only output.

Phase 2: a separately hosted NVIDIA GPU backend for LTX or other native A2V, plus real-time diffusion adapters. The interface in `generation.js` accepts multipart fields `prompt`, `audio`, and optionally `reference`; the proposed endpoint returns a video MIME type. Backend must enforce authentication, file size limits, consent and CORS policy; do not expose server credentials in the static frontend. GitHub Pages cannot host Python/PyTorch services. Phase 3: real instrument stems, online score following, learned motif memory and constrained visual improvisation.

This MVP uses procedural rendering, not neural video generation. Scene tracking in Live mode is manual. Browser audio capture needs HTTPS or localhost, and permissions. Timing and performance should be tested on the actual show hardware. Avoid rapid strobing on stage; this renderer uses smooth reactive effects and no intentional flashes. Always rehearse.

## Tests

```bash
npm test
```

## License

MIT for this source code; any future model weights and attached media retain their own licenses.
