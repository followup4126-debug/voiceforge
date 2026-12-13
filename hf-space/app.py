"""
Nigerian Fulfulde TTS service using facebook/mms-tts-ful.

Deployment for Render.com free tier (512 MB RAM):
- CPU-only torch (see requirements.txt) keeps the base footprint ~200 MB.
- Bootstrap HTTP server opens the port instantly so Render's scanner is happy.
- Model is loaded lazily on the FIRST synthesis request, not at startup,
  so the process stabilises before the heavy download begins.
"""

import logging
import os
import re
import socket
import tempfile
import threading
import time

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

PORT = int(os.environ.get("PORT", 7860))

# ---------------------------------------------------------------------------
# Step 1: open a plain TCP socket immediately so Render detects the port
# ---------------------------------------------------------------------------

class BootstrapServer(threading.Thread):
    """Minimal HTTP server that keeps the port open until Gradio takes over."""

    def __init__(self, port: int):
        super().__init__(daemon=True)
        self.port = port
        self._stop = threading.Event()
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("0.0.0.0", port))
        self.sock.listen(5)
        self.sock.settimeout(1.0)
        logger.info("Bootstrap server bound to port %d", port)

    def run(self):
        body = b"VoiceForge TTS is starting up - please wait"
        resp = (
            b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n"
            b"Connection: close\r\nContent-Length: "
            + str(len(body)).encode()
            + b"\r\n\r\n" + body
        )
        while not self._stop.is_set():
            try:
                conn, _ = self.sock.accept()
                try:
                    conn.recv(1024)
                    conn.sendall(resp)
                finally:
                    conn.close()
            except socket.timeout:
                continue
            except Exception:
                break
        try:
            self.sock.close()
        except Exception:
            pass
        logger.info("Bootstrap server stopped.")

    def stop(self):
        self._stop.set()


bootstrap = BootstrapServer(PORT)
bootstrap.start()
logger.info("Bootstrap server started — Render port scan will succeed.")

# ---------------------------------------------------------------------------
# Step 2: heavy imports (after port is open)
# ---------------------------------------------------------------------------

logger.info("Importing libraries …")
import gradio as gr
import numpy as np
import scipy.io.wavfile
import torch
from transformers import AutoTokenizer, VitsModel
logger.info("Imports done.")

# ---------------------------------------------------------------------------
# Step 3: lazy model loader — loads on first request, not at startup
# ---------------------------------------------------------------------------

MODEL_ID = "facebook/mms-tts-ful"
_tokenizer = None
_model = None
_model_lock = threading.Lock()


def get_model():
    """Return (tokenizer, model), loading from HF Hub on the first call."""
    global _tokenizer, _model
    if _model is not None:
        return _tokenizer, _model
    with _model_lock:
        if _model is not None:          # double-checked locking
            return _tokenizer, _model
        logger.info("First request — loading model %s …", MODEL_ID)
        _tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        _model = VitsModel.from_pretrained(MODEL_ID)
        _model.eval()
        logger.info("Model loaded.")
    return _tokenizer, _model

# ---------------------------------------------------------------------------
# Step 4: Gradio interface
# ---------------------------------------------------------------------------

def split_sentences(text: str, max_chars: int = 200) -> list:
    raw = re.split(r"(?<=[.?!])\s+", text.strip())
    chunks = []
    for seg in raw:
        seg = seg.strip()
        if not seg:
            continue
        while len(seg) > max_chars:
            at = seg.rfind(" ", 0, max_chars)
            if at == -1:
                at = max_chars
            chunks.append(seg[:at].strip())
            seg = seg[at:].strip()
        if seg:
            chunks.append(seg)
    return chunks or [text.strip()]


def synthesize(text: str) -> str:
    tokenizer, model = get_model()

    chunks = split_sentences(text)
    logger.info("synthesize(): %d chunk(s)", len(chunks))

    audio_arrays = []
    sample_rate = 16000

    for chunk in chunks:
        inputs = tokenizer(chunk, return_tensors="pt")
        with torch.no_grad():
            out = model(**inputs)
        audio_arrays.append(out.waveform[0].cpu().numpy())
        sample_rate = model.config.sampling_rate

    silence = np.zeros(int(sample_rate * 0.1), dtype=np.float32)
    combined = audio_arrays[0]
    for arr in audio_arrays[1:]:
        combined = np.concatenate([combined, silence, arr])

    mx = np.max(np.abs(combined))
    if mx > 0:
        combined = combined / mx
    pcm = (combined * 32767).astype(np.int16)

    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    scipy.io.wavfile.write(tmp.name, sample_rate, pcm)
    return tmp.name


iface = gr.Interface(
    fn=synthesize,
    inputs=gr.Textbox(label="Text", placeholder="Enter Fulfulde text here…", lines=5),
    outputs=gr.Audio(type="filepath", label="Generated Speech"),
    title="Nigerian Fulfulde TTS (mms-tts-ful)",
    description=(
        "Synthesizes Fulfulde speech using facebook/mms-tts-ful. "
        "The first request triggers a one-time model download (~150 MB) "
        "and may take 2–3 minutes. Subsequent requests are fast."
    ),
    api_name="synthesize",
)

# ---------------------------------------------------------------------------
# Step 5: hand port to Gradio
# ---------------------------------------------------------------------------

logger.info("Stopping bootstrap server, launching Gradio on port %d …", PORT)
bootstrap.stop()
time.sleep(0.5)

iface.launch(server_name="0.0.0.0", server_port=PORT)
