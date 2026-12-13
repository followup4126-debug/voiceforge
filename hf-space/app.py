"""
Nigerian Fulfulde TTS service using facebook/mms-tts-ful (ISO 639-3 "ful" = Fulah/Fulfulde).

Deploy the hf-space/ folder to Render.com (Python 3.11, free tier).
The service exposes a Gradio API that the VoiceForge backend calls via HTTP.
Model is public — no HF token required.

Port binding strategy: Gradio launches immediately on startup so Render detects
the open port right away. The model loads in a background thread; requests
received before loading is complete return a clear error message.
"""

import logging
import os
import re
import tempfile
import threading

import gradio as gr
import numpy as np
import scipy.io.wavfile
import torch
from transformers import AutoTokenizer, VitsModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

MODEL_ID = "facebook/mms-tts-ful"  # ISO 639-3 "ful" = Fulah/Fulfulde; public, no token needed

# Global model state — populated by the background loader thread
tokenizer = None
model = None
model_ready = False
model_error = None


def load_model():
    """Download and initialise the TTS model in a background thread."""
    global tokenizer, model, model_ready, model_error
    try:
        logger.info("Background thread: loading model %s …", MODEL_ID)
        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        model = VitsModel.from_pretrained(MODEL_ID)
        model.eval()
        model_ready = True
        logger.info("Background thread: model loaded successfully.")
    except Exception as exc:
        model_error = str(exc)
        logger.error("Background thread: model load failed — %s", exc)


# Start loading immediately so it finishes as fast as possible
threading.Thread(target=load_model, daemon=True).start()


def split_sentences(text: str, max_chars: int = 200) -> list:
    """
    Split text on sentence-ending punctuation, then further chunk any
    segments that exceed max_chars so the VITS model never sees an
    input that is too long.
    """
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
    """
    Synthesize Fulfulde speech from text using facebook/mms-tts-ful.

    Splits long inputs into sentence chunks, synthesizes each chunk,
    and concatenates the audio arrays before writing to a temporary WAV file.

    Returns the path to the temporary WAV file.
    Raises gr.Error if the model is still loading or failed to load.
    """
    if model_error:
        raise gr.Error(f"Model failed to load: {model_error}")
    if not model_ready:
        raise gr.Error("Model is still loading — please wait 1–2 minutes and try again.")

    logger.info("synthesize() called, input length=%d", len(text))

    chunks = split_sentences(text)
    logger.info("Processing %d chunk(s).", len(chunks))

    audio_arrays = []
    sample_rate = 16000  # overwritten from model config below

    for i, chunk in enumerate(chunks):
        logger.info("Chunk %d/%d: %r", i + 1, len(chunks), chunk[:60])
        inputs = tokenizer(chunk, return_tensors="pt")
        with torch.no_grad():
            output = model(**inputs)
        waveform = output.waveform[0].cpu().numpy()
        sample_rate = model.config.sampling_rate
        audio_arrays.append(waveform)

    # Concatenate chunks with a short 0.1s silence gap
    silence = np.zeros(int(sample_rate * 0.1), dtype=np.float32)
    combined = audio_arrays[0]
    for arr in audio_arrays[1:]:
        combined = np.concatenate([combined, silence, arr])

    # Normalise to int16 PCM
    max_val = np.max(np.abs(combined))
    if max_val > 0:
        combined = combined / max_val
    pcm = (combined * 32767).astype(np.int16)

    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    scipy.io.wavfile.write(tmp.name, sample_rate, pcm)
    logger.info("WAV written to %s (sample_rate=%d, samples=%d)", tmp.name, sample_rate, len(pcm))
    return tmp.name


# Gradio 5.x: api_name="synthesize" wires up the /call/synthesize endpoint
iface = gr.Interface(
    fn=synthesize,
    inputs=gr.Textbox(label="Text", placeholder="Enter Fulfulde text here…", lines=5),
    outputs=gr.Audio(type="filepath", label="Generated Speech"),
    title="Nigerian Fulfulde TTS (mms-tts-ful)",
    description=(
        "Synthesizes speech in Nigerian Fulfulde (ISO 639-3 ful) using Meta's "
        "facebook/mms-tts-ful model. "
        "Note: on first start the model takes ~2 minutes to download. "
        "If you get a 'still loading' error, wait a moment and try again."
    ),
    api_name="synthesize",
)

if __name__ == "__main__":
    # Render injects PORT; bind to 0.0.0.0 so the port is externally reachable.
    # Gradio starts immediately — model loads in the background thread above.
    port = int(os.environ.get("PORT", 7860))
    logger.info("Starting Gradio on 0.0.0.0:%d (model loading in background) …", port)
    iface.launch(server_name="0.0.0.0", server_port=port)
