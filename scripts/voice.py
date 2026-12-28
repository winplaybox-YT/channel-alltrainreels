"""Port of the scene narrator in Winplaybox/Remotion at the pinned SHA."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("--spec", required=True)
p.add_argument("--out-dir", required=True)
p.add_argument("--engines", required=True)
p.add_argument("--kokoro-voice", required=True)
p.add_argument("--kokoro-speed", type=float, required=True)
p.add_argument("--gemini-voice", required=True)
p.add_argument("--gemini-style", required=True)
p.add_argument("--edge-voice", required=True)
p.add_argument("--edge-rate", required=True)
a = p.parse_args()
ffmpeg = shutil.which("ffmpeg") or sys.exit("ffmpeg not found on PATH")


def finish(raw_wav: str, dest: str) -> None:
    """Trim silence, normalise loudness, 48 kHz mono."""
    af = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5:LRA=11"
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", raw_wav, "-af", af, "-ar", "48000", "-ac", "1", dest], check=True)


# ---------- engines: each writes a WAV for one line or raises ----------
_kokoro = {}


# kokoro-onnx language per Kokoro voice prefix (used when the torch `kokoro` package is not installed).
KOKORO_ONNX_LANG = {"h": "hi", "e": "es", "j": "ja", "a": "en-us", "b": "en-gb", "f": "fr-fr", "i": "it", "p": "pt-br", "z": "cmn"}


def say_kokoro_onnx(text: str, raw: str) -> None:
    """Same Kokoro-82M voices through kokoro-onnx (CPU, no torch): uses the original release files."""
    import soundfile as sf
    from kokoro_onnx import Kokoro

    from urllib.request import urlretrieve
    home = Path(os.environ.get("KOKORO_HOME", Path.home() / ".kokoro"))
    home.mkdir(parents=True, exist_ok=True)
    files = [home / name for name in ("kokoro-v1.0.onnx", "voices-v1.0.bin")]
    for file in files:
        if not file.is_file():
            part = file.with_suffix(".part")
            urlretrieve("https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/" + file.name, part)
            part.replace(file)
    if "onnx" not in _kokoro:
        _kokoro["onnx"] = Kokoro(*(str(file) for file in files))
    audio, sr = _kokoro["onnx"].create(text, voice=a.kokoro_voice, speed=a.kokoro_speed, lang=KOKORO_ONNX_LANG.get(a.kokoro_voice[0], "en-us"))
    sf.write(raw, audio, sr)


def say_kokoro(text: str, raw: str) -> None:
    import numpy as np, soundfile as sf
    try:
        from kokoro import KPipeline
    except ImportError:
        return say_kokoro_onnx(text, raw)
    lang = a.kokoro_voice[0]  # voice prefix = language: h Hindi, a American English, b British English
    if lang not in _kokoro:
        _kokoro[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    parts = [np.asarray(audio, dtype=np.float32) for _, _, audio in _kokoro[lang](text, voice=a.kokoro_voice, speed=a.kokoro_speed) if audio is not None]
    if not parts:
        raise RuntimeError("kokoro produced no audio")
    sf.write(raw, np.concatenate(parts), samplerate=24000)


GEMINI_MODELS = [m for m in [os.environ.get("GEMINI_TTS_MODEL"), "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"] if m]


def say_gemini(text: str, raw: str) -> None:
    import base64, time, urllib.request, urllib.error, wave
    key = os.environ.get("GEMINI_API_KEY") or ""
    if not key:
        raise RuntimeError("GEMINI_API_KEY not set")
    prompt = f"{a.gemini_style.strip()}:\n{text}" if a.gemini_style.strip() else text
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseModalities": ["AUDIO"],
        "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": a.gemini_voice}}}}}).encode()
    last = None
    for model_id in GEMINI_MODELS:
        for attempt in range(3):
            req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent",
                                         data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    j = json.load(r)
                data = j["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
                with wave.open(raw, "wb") as w:  # 16-bit PCM, 24 kHz mono
                    w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(base64.b64decode(data))
                return
            except urllib.error.HTTPError as e:
                last = f"{model_id}: HTTP {e.code}"
                if e.code == 429 and attempt < 2:
                    time.sleep(20 * (attempt + 1)); continue
                break  # 404 (model gone) / 403 / quota for the day -> next model
            except (KeyError, IndexError, TimeoutError) as e:
                last = f"{model_id}: {e}"; break
    raise RuntimeError(f"gemini failed ({last})")


def say_edge(text: str, raw: str, tries: int = 5) -> None:
    """Edge drops connections now and then (close code 1006, 'closed before sending any audio'): retry with backoff."""
    for attempt in range(tries):
        with tempfile.TemporaryDirectory() as tmp:
            mp3 = os.path.join(tmp, "raw.mp3")
            try:
                subprocess.run([sys.executable, "-m", "edge_tts", "--voice", a.edge_voice, f"--rate={a.edge_rate}", "--text", text, "--write-media", mp3], check=True, timeout=90)
                subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", mp3, raw], check=True)
                return
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                if attempt == tries - 1:
                    raise
                print(f"[edge] try {attempt + 1}/{tries} failed, retrying", flush=True)
                time.sleep(min(30, 2 ** (attempt + 1)))


ENGINES = {"kokoro": say_kokoro, "gemini": say_gemini, "edge": say_edge}

lines = json.loads(Path(a.spec).read_text(encoding="utf-8"))
if not lines:
    sys.exit("No narration lines")
if any(line["file"] != f"scene-{i}.wav" for i, line in enumerate(lines, 1)):
    sys.exit("Expected sequential scene WAV names")
out = Path(a.out_dir)
out.mkdir(parents=True, exist_ok=True)
for engine in a.engines.split(","):
    with tempfile.TemporaryDirectory() as work:
        try:
            for i, line in enumerate(lines):
                raw = os.path.join(work, f"raw-{i}.wav")
                ENGINES[engine](line["text"], raw)
                finish(raw, os.path.join(work, line["file"]))
        except Exception as error:
            print(f"[{engine}] {type(error).__name__}; trying the next voice engine", flush=True)
            continue
        for line in lines:
            shutil.copyfile(os.path.join(work, line["file"]), out / line["file"])
        print(f"[{engine}] {len(lines)} scenes")
        break
else:
    sys.exit("Every narration engine failed")
