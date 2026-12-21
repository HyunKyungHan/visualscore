# VisualScore

A browser-based visual score for live music. Build a section-based stage design before a show, then perform it using a live audio input. The procedural editor works without a GPU or cloud account. Optional LTX-2.3 audio-to-video pre-generation and private GPU live rendering have separate backends.

## Run

```bash
npm start
```

Open http://localhost:8000 in a modern desktop browser. This is a dependency-free static app; no npm install or build is needed. The bundled synthetic demo is created locally with Web Audio when Play is pressed.

## Studio and live workflow

1. Import a WAV or MP3 (other formats depend on browser decoding support). The waveform and a rough tempo estimate appear. The demo starts with four example scenes.
2. Click the ruler/waveform to move the playhead. Split at the playhead, drag the right edge of a scene, or change its start/end values. Suggest sections uses local energy change points; it does not understand musical structure such as verse/chorus. Select a section in the timeline to edit its letter label, assign a visual preset, or attach an image/video directly in the timeline editor. The preview jumps to the selected section. Choosing a preset preserves an attached media file as an inactive layer; choose Attached media to reactivate it.
3. Choose one of twenty procedural visual styles (with rendered thumbnails), palette, motif, motion, variation and frequency-band mappings. Recurring motif names preserve the procedural particle pattern across scenes. Attach a local image or muted looping video layer.
4. Play the reference track or enable the microphone for Live mode. Low/mid/high frequency bands control scale, motion, brightness and particle density. This is **frequency-band mapping, not instrument source separation**.
5. Tune the large LED panel count and seam strength beneath the preview. Fine pixel texture remains subtle within each cabinet. Auto-suggested sections use letter labels (A, B, A′); repeated and varied labels are approximate RMS envelope similarity, not semantic musical theme recognition. Click Stage output, move the new window onto the stage display, and click Fullscreen. The output window shares scene and audio-feature data through BroadcastChannel; no audio is sent to speakers from the microphone. A dropped connection holds the last scene. The main preview can also be made fullscreen.
6. Save project (or Save score in the timeline) saves the full project in the current browser, including reference audio, attached/generated image and video files, scene settings, LED configuration, and editing view. Open Saved projects to reuse it, save a copy, or export a portable file. See Project library below.

## Project library and portable files

- Click **Save project** in the header or **Save score** in the timeline. The first save creates a named local project; later saves update that project. Click **Saved projects** to open earlier scores, or **Save a copy** to make a new version.
- The local library uses browser IndexedDB, including uploaded reference audio, attached image/video blobs, generated clips, inactive media layers, timing, labels, styles, color palettes, reactivity, LED settings, and editing position. Live microphones, access tokens, and GPU frames are not saved. The demo is recreated on playback.
- **Export project file** downloads one portable `.visualscore` bundle with the settings and locally available audio/media. Import the same file in any VisualScore 0.5+ browser, including the private GPU studio at localhost. Old `.visualscore.json` files are supported but lack embedded audio/media and may require relinking. After importing, click Save project to add the imported copy to the local library.
- Library data belongs to the browser profile and origin (GitHub Pages and localhost are separate). It is not uploaded or synced. Clearing browser/site storage, private browsing, browser storage eviction, and storage quota limits can remove or prevent local saves. Export and back up important performance projects. Large media files take time and disk space; failed saves report errors rather than silently omitting unreadable media.
- Saving does not automatically archive live GPU output. To keep reusable footage, attach a clip or pre-generate it first.

## GitHub Pages deployment

Create a new **public repository** (suggested name: `visualscore`). Push this directory as the repository root. Enable GitHub Pages for the main branch (root) or use a suitable Pages workflow.

```bash
git init -b main
git add .
git commit -m "Initial VisualScore MVP"
gh auth login
gh repo create visualscore --public --source=. --remote=origin --push
```

If using an existing repository, verify its contents and remote first. Do not overwrite a personal homepage repository. Expected URL for this owner's new repository: `https://hyunkyunghan.github.io/visualscore/` (actual availability depends on successful Pages deployment).

## Design and roadmap

- `core.js`: score schema, timelines, serialization and deterministic scene edits.
- `audio.js`: Web Audio analysis, playback, synthetic demo and microphone capture.
- `visuals.js`: twenty procedural Canvas 2D animation styles and adjustable LED grid, motif seed and audio feature mapping.
- `app.js`: studio interface and stage window synchronization.
- `generation.js`: A2V browser adapter and bounded WAV encoder.
- `stage.html`: presentation-only output.

- `server.mjs`: optional Node 20+ fal.ai proxy, queue submission, polling and video download.

Next: native streaming A2V, real instrument stems, online score following, learned motif memory and constrained visual improvisation.

## Private GPU live rendering (VPN + SSH)

This mode uses pretrained DreamShaper 7 (SD 1.5) and LCM-LoRA; no training or custom model compression is required. Audio-reactive procedural frames, not raw microphone audio, condition the image-to-image neural renderer. The browser blends the latest GPU frame over the continuously running procedural output and applies the LED cabinet grid last. It drops old results when a scene changes and does not queue frames if the GPU is busy. The stage window receives the same generated frames. This is **audio-reactive image-to-image generation, not native causal A2V**, and FPS/temporal consistency depend on real hardware.

### Quick start on a CUDA Linux server

Confirm that personal project use is allowed, check a GPU assigned to you, disk capacity and CUDA. Use a separate Conda environment (the example clones an existing working CUDA environment named `flux`). Run these commands **on the research server** in the extracted project folder:

```bash
nvidia-smi
conda create -n visualscore-live --clone flux
conda activate visualscore-live
python -m pip install -r requirements-live.txt
python -c "import torch; print(torch.__version__, torch.cuda.is_available())"
# Example: select GPU 0 ONLY if assigned to you; otherwise replace 0.
CUDA_VISIBLE_DEVICES=0 python live_server.py --engine lcm
```

The default LCM engine uses a pretrained SD1.5 LoRA and a 4-step scheduler; it is the easier compatibility path with a recent PyTorch environment. The first frame will trigger weight downloads and model loading. To warm up before a show, start with `--preload` and enable Live AI briefly. The server prints a randomly generated **private GPU access token**. Copy it into the local studio only; do not add it to GitHub or chat. It binds only to 127.0.0.1:8790 and requires the token for GPU requests.

On your **personal computer** (not inside the remote SSH shell), while VPN is connected, run:

```bash
ssh -N -L 127.0.0.1:8790:127.0.0.1:8790 YOUR_EXISTING_SSH_HOST
```

Replace YOUR_EXISTING_SSH_HOST with the host or user@host in your regular SSH command; keep the tunnel running. Open http://127.0.0.1:8790/ in your local browser. Load an audio file or use the demo, enter the GPU token, enable **Live AI**, and adjust **AI mix**. The status displays measured completed-frame rate and browser request latency once a frame arrives. The GPU connection is not available from the public Pages site; use this private studio URL. If your institution disallows forwarding, ask the server administrator rather than opening the port.

### Optional original StreamDiffusion pipeline

For the actual upstream streaming denoising implementation, use a separate environment because upstream StreamDiffusion pins old Diffusers versions; do not mix this with the environment above:

```bash
conda create -n visualscore-stream --clone flux
conda activate visualscore-stream
python -m pip install -r requirements-stream.txt
CUDA_VISIBLE_DEVICES=0 python live_server.py --engine streamdiffusion
```

Replace the GPU index with your assigned device. This engine loads the same pretrained LCM-LoRA, the stock upstream StreamDiffusion implementation and TinyVAE, with two denoising positions; no user training or TensorRT compilation. Its legacy Python dependency stack may need adjustments for your CUDA/Torch installation. If it fails, use the LCM backend first. Both engines run at 512×288, with asynchronous one-at-a-time frame requests and continuous procedural fallback. The two engines are explicit; the interface does not label LCM as StreamDiffusion. Initial generation may take a while while weights load. Keep stage playback local and rehearse in advance. No GPU benchmark has yet been measured on your specific server.

The live GPU server uses the public official [LCM-LoRA inference approach](https://huggingface.co/docs/diffusers/using-diffusers/inference_with_lcm_lora) and optional [StreamDiffusion](https://github.com/cumulo-autumn/StreamDiffusion). Model weights retain their own licenses. Do not expose the server to the public network. API routes are `GET /api/live/health` and `POST /api/live/frame` (authenticated JSON frame and prompt → JPEG). The existing Node fal.ai pre-generator remains a separate optional service.

## AI video generation

The optional backend calls the real [LTX-2.3 audio-to-video endpoint](https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video/api). It uses the first 2–8 seconds of the selected scene, its text prompt (or the selected preset's default), and a 16:9 ratio. It attaches the returned video as a muted looping background layer with live procedural overlays and audio-dependent scaling. Save the project to retain the clip, or download the result separately. This is **pre-generation, not real-time neural rendering**; live effects work without the backend.

1. Install Node.js 20+ and obtain a [fal.ai API key](https://fal.ai/dashboard/keys). The inference is billed by fal.ai; no local NVIDIA GPU is necessary for this cloud provider.
2. In a terminal in the repository folder, enter your key without storing it in the source:

   ```bash
   read -s -p "fal API key: " FAL_KEY; echo
   export FAL_KEY
   npm run ai
   ```

3. Open `http://127.0.0.1:8787/` (the local studio, rather than GitHub Pages). Import audio or use the included demo. Select a scene of at least two seconds. In Inspector → Audio-to-video, open backend settings, then click **Test connection**. Ready means the key is configured, not that billing or key validity has been verified.
4. Enter a prompt or choose a preset, click **Generate scene video**, and review the confirmation before uploading audio. Wait for the result; it is applied to the selected scene. No live microphone recording is sent to the provider. Only generate from content you have the right to upload.

For advanced remote use, run the backend behind HTTPS, set a strong `BACKEND_TOKEN`, `HOST=0.0.0.0` and `ALLOWED_ORIGIN` (default: `https://hyunkyunghan.github.io`). Enter the public HTTPS backend URL and token into the web app. The proxy accepts one generation at a time and validates audio size and duration. Implement durable rate limits, job accounting, access controls, TLS and monitoring before offering a public/shared generation service. GitHub Pages hosts only the editor, not the backend. Never commit a key or token. Failed/timed-out requests may still be billable. The backend API contract is GET /api/health and POST /api/generate (JSON with prompt and a bounded WAV data URI; returns MP4).

The integration is covered by mocked provider tests; end-to-end paid inference requires a valid API key and credits.

The default mode uses procedural rendering; AI video generation is optional and requires the backend. Scene tracking in Live mode is manual. Browser audio capture needs HTTPS or localhost, and permissions. Timing and performance should be tested on the actual show hardware. Avoid rapid strobing on stage; this renderer uses smooth reactive effects and no intentional flashes. Always rehearse.

## Tests

```bash
npm test
# With FastAPI, Pillow and httpx installed:
python -m unittest discover -p test_live_server.py
```

## License

MIT for this source code; any future model weights and attached media retain their own licenses.

The Thermal liquid and Fog light presets adapt the noise field, thermal ramp, and soft light pools of [stage-backdrop](https://github.com/HyunKyungHan/stage-backdrop) (MIT), with a Canvas 2D fallback and audio feature mapping. Section changes blend the outgoing frame into the next section, with an adaptive bridge while waiting for an AI keyframe.

## Band-focused presets and instrument layers (v0.6)
Choose Noir grain, Ink wash, Velvet dusk, Tape feedback, Embers or Rain window for more restrained guitar-band aesthetics. The default rehearsal and suggested sections use the new band palette. Presets also update the optional AI prompt.

- **Separate instruments · AI** performs local pre-analysis with six-source HTDemucs (`htdemucs_6s`), using a fixed-shape fp16-weight [ONNX export](https://huggingface.co/StemSplitio/htdemucs-6s-onnx) and ONNX Runtime Web. It downloads ~136 MB for the first run, executes in a separate browser worker, and extracts four 20 Hz RMS control envelopes for drums, bass, guitar, vocals. Other and piano are not independently controlled. The reference mix is not uploaded. No real-time mixed-microphone separation is claimed. A desktop browser and substantial free memory are recommended; analysis may take minutes. Browser WASM inference is experimental: memory limits can abort model loading or execution. If it fails, use the native Demucs path below.
- **Import separated stems** accepts four aligned audio files named drums, bass, guitar and vocals (e.g. Demucs output), all matching the imported song duration. The saved project contains the derived control envelopes, not individual separated audio files.
  Native alternative (run in a separate Python environment, with CUDA if available):
  ```sh
  python -m pip install demucs
  python -m demucs.separate -n htdemucs_6s -o separated song.wav
  ```
  Select `drums.wav`, `bass.wav`, `guitar.wav`, and `vocals.wav` from the generated song folder with **Import separated stems**. Demucs also produces other and piano, which are not used by this mixer.
- **Instrument layers**: adjust gain (0–2×) and target independently in each section. In recorded playback, the envelopes follow the playhead. In live mode, select **4-channel audio interface** before connecting: audio interface channels 1–4 must carry drums, bass, guitar, vocals respectively. Unsupported/stereo capture falls back to the ordinary frequency-band analyzer. Optionally use already analyzed recorded envelopes as a **reference**, clearly marked as such.
- **AWS demo on GitHub Pages**: on the official project URL, enter the existing private demo token and enable Live AI. The client sends only the rendered image and prompt to the configured AWS Lambda URL, not the microphone recording or reference audio. The token is held in memory and is never stored in project files. The AWS backend allows this Pages origin only, with token authorization and the original demo deadline. When demo compute is stopped, use local rendering or your own locally hosted GPU service.
