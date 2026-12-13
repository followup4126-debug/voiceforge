"""
Nigerian Fulfulde TTS service using facebook/mms-tts-fuv.

Deploy the hf-space/ folder to Render.com (Python 3.11, free tier).
The service exposes a Gradio API that the VoiceForge backend calls via HTTP.
"""

import logging
import os
import re
import tempfile

import gradio as gr
import numpy as np
import scipy.io.wavfile
import torch
from transformers import AutoTokenizer, VitsModel

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

MODEL_ID = "facebook/mms-tts-fuv"

# HF_TOKEN is required to download gated Meta models.
# Set it as an environment variable on Render (or any host).
HF_TOKEN = os.environ.get("HF_TOKEN") or None

logger.info("Loading model and tokenizer from %s …", MODEL_ID)
tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, token=HF_TOKEN)
model = VitsModel.from_pretrained(MODEL_ID, token=HF_TOKEN)
model.eval()
logger.info("Model loaded successfully.")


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
    Synthesize Fulfulde speech from text using facebook/mms-tts-fuv.

    Splits long inputs into sentence chunks, synthesizes each chunk,
    and concatenates the audio arrays before writing to a temporary WAV file.

    Returns the path to the temporary WAV file.
    """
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


# Gradio 5.x: gr.Audio(type="filepath") still works; api_name wires up /call/synthesize
iface = gr.Interface(
    fn=synthesize,
    inputs=gr.Textbox(label="Text", placeholder="Enter Fulfulde text here…", lines=5),
    outputs=gr.Audio(type="filepath", label="Generated Speech"),
    title="Nigerian Fulfulde TTS (mms-tts-fuv)",
    description=(
        "Synthesizes speech in Nigerian Fulfulde (ISO fuv) using Meta's "
        "facebook/mms-tts-fuv model. Enter text and click Submit."
    ),
    api_name="synthesize",
)

if __name__ == "__main__":
    # Render injects PORT; bind to 0.0.0.0 so the port is externally reachable.
    port = int(os.environ.get("PORT", 7860))
    iface.launch(server_name="0.0.0.0", server_port=port)
