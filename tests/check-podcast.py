"""Inspect the actual downloads with standard Python and a separate audio decoder."""
import array
import io
import json
import math
import subprocess
import sys
import wave
import zipfile
from pathlib import Path


def wav(file_bytes):
    with wave.open(io.BytesIO(file_bytes)) as f:
        assert (f.getnchannels(), f.getframerate(), f.getsampwidth()) == (1, 48000, 2)
        pcm = f.readframes(f.getnframes())
        assert len(pcm) == f.getnframes() * 2
    return array.array("h", pcm)


def tones(data, frequencies):
    # Inspect the beginning of the take, before the optional disconnect and mute.
    x = data[7200:min(len(data), 31200)]
    assert len(x) >= 12000
    levels = []
    for frequency in frequencies:
        c = 2 * math.cos(2 * math.pi * frequency / 48000)
        a = b = 0.0
        for sample in x:
            a, b = sample + c * a - b, a
        amp = math.sqrt(max(0, a*a + b*b - c*a*b)) * 2 / len(x) / 32768
        levels.append(round(amp, 5))
    return levels


def decode_mp3(file_bytes):
    # Force the MP3 demuxer. An incorrectly named WAV is not a valid result.
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0",
        "-ar", "48000", "-ac", "1", "-f", "s16le", "pipe:1"
    ], input=file_bytes)
    return array.array("h", raw)


def verify(path, frequencies):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        tracks = sorted(n for n in archive.namelist() if n[0].isdigit() and n.endswith(".wav"))
        assert len(tracks) == len(frequencies), tracks
        assert len(archive.namelist()) == len(tracks) + 4, archive.namelist()
        mix = wav(archive.read("Gesamtmix.wav"))
        for index, name in enumerate(tracks):
            data = wav(archive.read(name))
            assert len(data) == len(mix), (name, len(data), len(mix))
            levels = tones(data, frequencies)
            print(name, len(data), levels)
            assert levels[index] > .1
            assert all(v < .005 for i, v in enumerate(levels) if i != index)
        mp3 = decode_mp3(archive.read("Gesamtmix.mp3"))
        assert abs(len(mix)-len(mp3)) <= 3000
        for label, data in [("WAV", mix), ("MP3", mp3)]:
            levels = tones(data, frequencies)
            print(label, len(data), levels)
            assert min(levels) > .035
        annotations = json.loads(archive.read("Kapitel.json"))
        assert annotations["title"] == "Folge Alpha"
        assert abs(annotations["duration"]-len(mix)/48000) < .001
        assert any(c["title"] == "Kapitel 1" for c in annotations["chapters"])
        assert b"# Folge Alpha" in archive.read("Transkript-mit-Sprechern.md")


if __name__ == "__main__":
    verify(Path(sys.argv[1]), [int(f) for f in sys.argv[2:]])
