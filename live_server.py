"""Private, single-user VisualScore live neural renderer.

Serve the studio and a local GPU API on loopback; access through SSH -L.
No raw audio is received. No external image or audio inference API is used.
"""
from __future__ import annotations

import argparse
import base64
import binascii
import io
import json
import logging
import hmac
import os
import secrets
import threading
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

ROOT = Path(__file__).resolve().parent
LOG = logging.getLogger("visualscore")
MAX_BODY = 1_200_000
WIDTH, HEIGHT = 512, 288
BASE_MODEL = "Lykon/dreamshaper-7"
LCM_LORA = "latent-consistency/lcm-lora-sdv1-5"
STATIC = {"index.html", "stage.html", "app.js", "audio.js", "core.js",
          "generation.js", "visuals.js", "live.js", "projects.js", "style.css"}
Image.MAX_IMAGE_PIXELS = 2_000_000


def parse_frame(payload: bytes) -> tuple[Image.Image, str, str]:
    """Read a bounded JPEG/PNG frame, scene key, and stable prompt."""
    try:
        obj = json.loads(payload)
        prompt = obj["prompt"]
        scene = obj["scene"]
        encoded = obj["image"]
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 1400:
            raise ValueError("invalid prompt")
        if not isinstance(scene, str) or not 1 <= len(scene) <= 180:
            raise ValueError("invalid scene")
        if not isinstance(encoded, str) or not encoded.startswith(("data:image/jpeg;base64,", "data:image/png;base64,")):
            raise ValueError("expected JPEG or PNG data URL")
        raw = base64.b64decode(encoded.split(",", 1)[1], validate=True)
        with Image.open(io.BytesIO(raw)) as image:
            if image.format not in {"JPEG", "PNG"} or image.width * image.height > 1_000_000:
                raise ValueError("invalid frame dimensions or format")
            frame = ImageOps.fit(image.convert("RGB"), (WIDTH, HEIGHT), method=Image.Resampling.LANCZOS)
        return frame, prompt.strip(), scene
    except (KeyError, TypeError, ValueError, binascii.Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
        raise HTTPException(422, "Invalid input frame or prompt.") from None


def jpeg(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="JPEG", quality=86, optimize=False)
    return buf.getvalue()


class NeuralEngine:
    """Keep the pretrained model warm; exactly one inference at a time."""
    def __init__(self, engine: str, model: str = BASE_MODEL, steps: int = 4):
        self.name = engine
        self.model = model
        self.steps = steps
        self.lock = threading.Lock()
        self.pipeline = None
        self.stream = None
        self.torch = None
        self.prompt_key = None
        self.status = "not_loaded"
        self.gpu = None

    def load(self):
        if self.pipeline is not None:
            return
        self.status = "loading"
        try:
            import torch
            if not torch.cuda.is_available():
                raise RuntimeError("CUDA is not available in this Python environment.")
            self.torch = torch
            self.gpu = torch.cuda.get_device_name(0)
            if self.name == "streamdiffusion":
                from diffusers import AutoencoderTiny, StableDiffusionPipeline
                from streamdiffusion import StreamDiffusion
                from streamdiffusion.image_utils import postprocess_image
                pipe = StableDiffusionPipeline.from_pretrained(
                    self.model, torch_dtype=torch.float16, variant="fp16", use_safetensors=True
                ).to("cuda")
                stream = StreamDiffusion(pipe, t_index_list=[32, 45],
                                         torch_dtype=torch.float16, width=WIDTH, height=HEIGHT)
                stream.load_lcm_lora(pretrained_model_name_or_path_or_dict=LCM_LORA)
                stream.fuse_lora()
                stream.vae = AutoencoderTiny.from_pretrained("madebyollin/taesd").to(
                    device="cuda", dtype=torch.float16)
                self.stream, self.postprocess, self.pipeline = stream, postprocess_image, pipe
            else:
                from diffusers import AutoPipelineForImage2Image, LCMScheduler
                pipe = AutoPipelineForImage2Image.from_pretrained(
                    self.model, torch_dtype=torch.float16, variant="fp16", use_safetensors=True
                ).to("cuda")
                pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
                pipe.load_lora_weights(LCM_LORA)
                pipe.fuse_lora()
                pipe.set_progress_bar_config(disable=True)
                self.pipeline = pipe
            self.status = "ready"
            LOG.info("Ready: %s on %s", self.name, self.gpu)
        except Exception:
            self.status = "error"
            LOG.exception("Model loading failed; inspect server terminal.")
            raise

    def infer(self, image: Image.Image, prompt: str, scene: str) -> tuple[Image.Image, float]:
        if not self.lock.acquire(blocking=False):
            raise HTTPException(429, "GPU is busy; the next frame will be retried.")
        try:
            self.load()
            start = time.perf_counter()
            # Stable seed and same prompt across a scene reduce jitter; image conditioning
            # carries the live audio reaction. This is not native audio-to-video.
            key = (scene, prompt)
            with self.torch.inference_mode():
                if self.name == "streamdiffusion":
                    if self.prompt_key != key:
                        self.stream.prepare(prompt, seed=42)
                        for _ in range(2):
                            self.stream(image)
                        self.prompt_key = key
                    output = self.postprocess(self.stream(image), output_type="pil")[0]
                else:
                    gen = self.torch.Generator(device="cuda").manual_seed(42)
                    output = self.pipeline(prompt=prompt, image=image,
                        num_inference_steps=self.steps, strength=0.65, guidance_scale=1.0,
                        generator=gen).images[0]
            return output, (time.perf_counter() - start) * 1000
        except HTTPException:
            raise
        except Exception:
            self.status = "error"
            LOG.exception("Inference failed")
            raise HTTPException(503, "GPU inference failed. Check the server terminal and free VRAM.") from None
        finally:
            self.lock.release()

    def health(self):
        return {"service": "visualscore-live", "engine": self.name,
                "model": self.model, "status": self.status, "gpu": self.gpu,
                "width": WIDTH, "height": HEIGHT, "mock": False}


def make_app(engine, token: str) -> FastAPI:
    app = FastAPI(title="VisualScore Live GPU", docs_url=None, redoc_url=None, openapi_url=None)
    # No CORS and no public bind: local studio accessed via SSH forwarding on localhost.
    @app.middleware("http")
    async def local_only(request: Request, call_next):
        host = request.url.hostname
        if host not in {"127.0.0.1", "localhost", "::1"}:
            return JSONResponse({"detail": "Use the localhost SSH tunnel."}, status_code=403)
        origin = request.headers.get("origin")
        if origin and origin != f"{request.url.scheme}://{request.url.netloc}":
            return JSONResponse({"detail": "Cross-origin requests are disabled."}, status_code=403)
        if request.url.path.startswith("/api/live/") and not hmac.compare_digest(request.headers.get("authorization", ""), "Bearer " + token):
            return JSONResponse({"detail": "Enter the GPU access token printed in the server terminal."}, status_code=401)
        resp = await call_next(request)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.get("/api/live/health")
    async def health():
        return engine.health()

    @app.post("/api/live/frame")
    async def render(request: Request):
        if not request.headers.get("content-type", "").startswith("application/json"):
            raise HTTPException(415, "Expected JSON.")
        chunks = bytearray()
        async for chunk in request.stream():
            chunks.extend(chunk)
            if len(chunks) > MAX_BODY:
                raise HTTPException(413, "Frame too large.")
        image, prompt, scene = parse_frame(bytes(chunks))
        result, elapsed = await run_in_threadpool(engine.infer, image, prompt, scene)
        return Response(jpeg(result), media_type="image/jpeg",
                        headers={"X-Inference-Ms": f"{elapsed:.1f}"})

    @app.get("/")
    @app.get("/{name:path}")
    async def static(name: str = "index.html"):
        # Whitelist only browser files, never serve weights, source secrets or dotfiles.
        if name == "": name = "index.html"
        prefix, _, base = name.rpartition("/")
        if base not in STATIC or prefix not in {"", "src"}:
            raise HTTPException(404)
        path = ROOT / name
        if not path.is_file():
            path = ROOT / base
        if not path.is_file():
            path = ROOT / "src" / base
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path)

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("lcm", "streamdiffusion"), default="lcm")
    parser.add_argument("--model", default=BASE_MODEL)
    parser.add_argument("--steps", type=int, choices=(4, 6, 8), default=4)
    parser.add_argument("--port", type=int, default=8790)
    parser.add_argument("--preload", action="store_true", help="Load weights before serving studio.")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    engine = NeuralEngine(args.engine, args.model, args.steps)
    if args.preload:
        engine.load()
    import uvicorn
    token = os.environ.get("VISUALSCORE_LIVE_TOKEN") or secrets.token_urlsafe(24)
    print("Private GPU access token: " + token, flush=True)
    uvicorn.run(make_app(engine, token), host="127.0.0.1", port=args.port, workers=1)
