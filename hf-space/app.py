"""
Nigerian Fulfulde TTS service using facebook/mms-tts-ful.

Deployment strategy for Render.com free tier:
- A minimal HTTP server opens on PORT within the first second (satisfies Render's port scan).
- All heavy imports (torch, transformers, gradio) and model download happen after.
- Once Gradio is ready it takes over the port; the bootstrap server shuts down.
"""

import logging
import os
import socket
import threading
import time

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

PORT = int(os.environ.get("PORT", 7860))


# ---------------------------------------------------------------------------
# Step 1: open a plain TCP socket immediately so Render detects the port
# ---------------------------------------------------------------------------

class BootstrapServer(threading.Thread):
    """Tiny HTTP server that accepts connections and returns 200 OK until Gradio is ready."""

    def __init__(self, port: int):
        super().__init__(daemon=True)
        self.port = port
        self._stop_event = threading.Event()
        self.server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server_socket.bind(("0.0.0.0", port))
        self.server_socket.listen(5)
        self.server_socket.settimeout(1.0)
        logger.info("Bootstrap server bound to port %d", port)

    def run(self):
        body = b"VoiceForge TTS warming up - please wait"
        response = (
            b"HTTP/1.1 200 OK\r\n"
            b"Content-Type: text/plain\r\n"
            b"Connection: close\r\n"
            b"Content-Length: " + str(len(body)).encode() + b"\r\n"
            b"\r\n" + body
        )
        while not self._stop_event.is_set():
            try:
                conn, _ = self.server_socket.accept()
                try:
                    conn.recv(1024)  # consume the request
                    conn.sendall(response)
                finally:
                    conn.close()
            except socket.timeout:
                continue
            except Exception:
                break
        try:
            self.server_socket.close()
        except Exception:
            pass
        logger.info("Bootstrap server stopped.")

    def stop(self):
        self._stop_event.set()


bootstrap = BootstrapServer(PORT)
bootstrap.start()
logger.info("Bootstrap server started on port %d — Render port scan will now succeed.", PORT)


# ---------------------------------------------------------------------------
# Step 2: do all heavy imports now that the port is open
# ---------------------------------------------------------------------------

logger.info("Importing torch, transformers, gradio (this takes ~60s on free CPU) …")

import re
import tempfile

import gradio as gr
import numpy as np
import scipy.io.wavfile
import torch
from transformers import AutoTokenizer, VitsModel

logger.info("Heavy imports done.")

# ---------------------------------------------------------------------------
# Step 3: load the model
# ---------------------------------------------------------------------------

MODEL_ID = "facebook/mms-tts-ful"
tokenizer = None
model = None
model_ready = False
model_error = None


def load_model():
    global tokenizer, model, model_ready, model_error
    try:
        logger.info("Loading model %s …", MODEL_ID)
        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        model = VitsModel.from_pretrained(MODEL_ID)
        model.eval()
        model_ready = True
        logger.info("Model loaded successfully.")
    except Exception as exc:
        model_error = str(exc)
        logger.error("Model load failed: %s", exc)


model_thread = threading.Thread(target=load_model, daemon=True)
model_thread.start()


# ---------------------------------------------------------------------------
# Step 4: define the Gradio interface
# ---------------------------------------------------------------------------

def split_sentences(text: str, max_chars: int = 200) -> list:
    raw = re.split(r"(?<=[.?!])\s+", text.strip())
    chunks = []
    for segment in raw:
        segment = segment.strip()
        if not segment:
            continue
        while len(segment) > max_chars:
            split_at = segment.rfind(" ", 0, max_chars)
            if split_at == -1:
                split_at = max_chars
            chunks.append(segment[:split_at].strip())
            segment = segment[split_at:].strip()
        if segment:
            chunks.append(segment)
    return chunks if chunks else [text.strip()]


def synthesize(text: str) -> str:
    if model_error:
        raise gr.Error(f"Model failed to load: {model_error}")
    if not model_ready:
        raise gr.Error("Model is still loading — please wait a moment and try again.")

    logger.info("synthesize() called, len=%d", len(text))
    chunks = split_sentences(text)
    audio_arrays = []
    sample_rate = 16000

    for i, chunk in enumerate(chunks):
        logger.info("Chunk %d/%d: %r", i + 1, len(chunks), chunk[:60])
        inputs = tokenizer(chunk, return_tensors="pt")
        with torch.no_grad():
            output = model(**inputs)
        waveform = output.waveform[0].cpu().numpy()
        sample_rate = model.config.sampling_rate
        audio_arrays.append(waveform)

    silence = np.zeros(int(sample_rate * 0.1), dtype=np.float32)
    combined = audio_arrays[0]
    for arr in audio_arrays[1:]:
        combined = np.concatenate([combined, silence, arr])

    max_val = np.max(np.abs(combined))
    if max_val > 0:
        combined = combined / max_val
    pcm = (combined * 32767).astype(np.int16)

    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    scipy.io.wavfile.write(tmp.name, sample_rate, pcm)
    logger.info("WAV written: %s (%d samples at %d Hz)", tmp.name, len(pcm), sample_rate)
    return tmp.name


iface = gr.Interface(
    fn=synthesize,
    inputs=gr.Textbox(label="Text", placeholder="Enter Fulfulde text here…", lines=5),
    outputs=gr.Audio(type="filepath", label="Generated Speech"),
    title="Nigerian Fulfulde TTS (mms-tts-ful)",
    description=(
        "Synthesizes Fulfulde speech using facebook/mms-tts-ful. "
        "On first start the model takes ~2 minutes to download. "
        "If you see 'still loading', wait a moment and try again."
    ),
    api_name="synthesize",
)

# ---------------------------------------------------------------------------
# Step 5: stop the bootstrap server and hand the port to Gradio
# ---------------------------------------------------------------------------

logger.info("Stopping bootstrap server and launching Gradio on port %d …", PORT)
bootstrap.stop()
time.sleep(0.5)  # give the socket a moment to release

iface.launch(server_name="0.0.0.0", server_port=PORT)
