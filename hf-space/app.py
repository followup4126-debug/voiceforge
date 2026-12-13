"""
Nigerian Fulfulde TTS Space using facebook/mms-tts-fuv.

Deploy this folder to a Hugging Face Space (CPU is sufficient).
The Space exposes a Gradio API that the VoiceForge backend calls via HTTP.
"""

import logging
import re
import tempfile

import gradio as gr
import numpy as np
import scipy.io.wavfile
from transformers import AutoTokenizer, VitsModel
import torch

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

MODEL_ID = "facebook/mms-tts-fuv"

logger.info("Loading model and tokenizer from %s …", MODEL_ID)
tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
model = VitsModel.from_pretrained(MODEL_ID)
model.eval()
logger.info("Model loaded successfully.")


def split_sentences(text: str, max_chars: int = 200) -> list[str]:
    """
    Split text on sentence-ending punctuation, then further chunk any
    segments that exceed max_chars so the VITS model never sees an
    input that is too long.
    """
    # Split on . ? ! keeping the delimiter
    raw = re.split(r"(?<=[.?!])\s+", text.strip())
    chunks: list[str] = []
    for segment in raw:
        segment = segment.strip()
        if not segment:
            continue
        while len(segment) > max_chars:
            # Hard-split at the last space before max_chars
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
    and concatenates the resulting audio arrays before writing to a
    temporary WAV file.

    Returns the path to the temporary WAV file.
    """
    logger.info("synthesize() called, input length=%d", len(text))

    chunks = split_sentences(text)
    logger.info("Processing %d chunk(s).", len(chunks))

    audio_arrays: list[np.ndarray] = []
    sample_rate: int = 16000  # default; will be overwritten from model output

    for i, chunk in enumerate(chunks):
        logger.info("Chunk %d/%d: %r", i + 1, len(chunks), chunk[:60])
        inputs = tokenizer(chunk, return_tensors="pt")
        with torch.no_grad():
            output = model(**inputs)
        # output.waveform shape: (1, num_samples)
        waveform = output.waveform[0].cpu().numpy()
        # MMS-TTS models embed the sample rate in config.sampling_rate
        sample_rate = model.config.sampling_rate
        audio_arrays.append(waveform)

    # Concatenate all chunks with a short 0.1s silence gap between them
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
    import os
    # Render.com injects PORT; HF Spaces injects its own port automatically.
    # Binding to 0.0.0.0 is required on both platforms.
    port = int(os.environ.get("PORT", 7860))
    iface.launch(server_name="0.0.0.0", server_port=port)
