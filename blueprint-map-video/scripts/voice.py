"""Make one voice clip per beat. Called by make_video.mjs.

usage: python voice.py <job_voice.json> <out_dir>
job_voice.json: {"provider": "edge"|"elevenlabs"|"none"|"fake", "lines": ["...", ...],
                 "edge": {"voice": "...", "rate": "+0%"},
                 "elevenlabs": {"voice_id": "...", "model": "eleven_v3"},
                 "env_dirs": ["<dir with optional .env>", ...]}
Prints one JSON line: {"provider_used": "...", "files": [...], "notes": [...]}
Keys are read from the environment or a .env file; they are never printed.
"""
import json, os, subprocess, sys, time, urllib.request, urllib.error

EDGE_THAI = ["th-TH-PremwadeeNeural", "th-TH-NiwatNeural", "th-TH-AcharaNeural"]
notes = []


def load_env(dirs):
    for d in dirs:
        p = os.path.join(d, ".env")
        if os.path.isfile(p):
            for line in open(p, encoding="utf-8-sig"):
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def ensure_edge_tts():
    try:
        import edge_tts  # noqa
        return True
    except ImportError:
        notes.append("installing edge-tts")
        for extra in ([], ["--break-system-packages"], ["--user"]):
            r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "edge-tts", *extra],
                               capture_output=True, text=True)
            if r.returncode == 0:
                return True
        return False


def edge(lines, out, cfg):
    if not ensure_edge_tts():
        raise RuntimeError("pip install edge-tts failed")
    import asyncio, edge_tts
    rate = cfg.get("rate", "+0%")
    first = cfg.get("voice") or EDGE_THAI[0]
    voices = [first] + [v for v in EDGE_THAI if v != first]
    files = []
    for i, text in enumerate(lines):
        path = os.path.join(out, f"beat{i:02d}.mp3")
        ok, last = False, None
        for v in voices:
            for attempt in range(2):
                try:
                    async def go():
                        await edge_tts.Communicate(text, v, rate=rate).save(path)
                    asyncio.run(go())
                    if os.path.getsize(path) > 0:
                        ok = True
                        if v != voices[0]:
                            notes.append(f"line {i+1}: used {v}")
                            voices.remove(v); voices.insert(0, v)  # stick with the one that works
                        break
                except Exception as e:
                    last = f"{type(e).__name__}: {e}"
                time.sleep(2)
            if ok:
                break
        if not ok:
            raise RuntimeError(f"edge-tts line {i+1}: {last}")
        files.append(path)
        time.sleep(0.6)
    return files


def elevenlabs(lines, out, cfg):
    key = os.environ.get("ELEVENLABS_API_KEY")
    if key and (key.startswith("PASTE_") or not key.isascii()):
        raise RuntimeError("ELEVENLABS_API_KEY in .env is still the placeholder")
    if not key:
        raise RuntimeError("ELEVENLABS_API_KEY not set")
    voice_id = os.environ.get("ELEVENLABS_VOICE_ID") or cfg.get("voice_id")
    if voice_id and voice_id.startswith("PASTE_"):
        voice_id = cfg.get("voice_id")
    if not voice_id:
        raise RuntimeError("no ElevenLabs voice_id (set ELEVENLABS_VOICE_ID or spec voice.elevenlabs.voice_id)")
    model = os.environ.get("ELEVENLABS_MODEL") or cfg.get("model", "eleven_v3")
    files = []
    for i, text in enumerate(lines):
        path = os.path.join(out, f"beat{i:02d}.mp3")
        body = {"text": text, "model_id": model}
        if cfg.get("language_code", "th"):
            body["language_code"] = cfg.get("language_code", "th")
        if cfg.get("voice_settings"):
            body["voice_settings"] = cfg["voice_settings"]
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128"
        last = None
        for attempt in range(3):
            req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
                                         headers={"xi-api-key": key, "Content-Type": "application/json",
                                                  "Accept": "audio/mpeg"})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    data = r.read()
                if len(data) > 1000:
                    open(path, "wb").write(data)
                    break
                last = "empty audio"
            except urllib.error.HTTPError as e:
                msg = e.read().decode("utf-8", "replace")[:300]
                last = f"HTTP {e.code}: {msg}"
                if e.code == 400 and "language_code" in msg and "language_code" in body:
                    body.pop("language_code")  # some models reject it
                    continue
                if e.code in (401, 403, 404, 422):
                    break
            except Exception as e:
                last = f"{type(e).__name__}: {e}"
            time.sleep(2)
        else:
            pass
        if not (os.path.exists(path) and os.path.getsize(path) > 1000):
            raise RuntimeError(f"ElevenLabs line {i+1}: {last}")
        files.append(path)
    return files


def fake(lines, out, rate=14.4):
    files = []
    for i, text in enumerate(lines):
        path = os.path.join(out, f"beat{i:02d}.mp3")
        d = max(1.0, len(text) / rate)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                        f"sine=f=260:d={d:.2f},volume=0.15", path], check=True)
        files.append(path)
    return files


def main():
    job = json.load(open(sys.argv[1], encoding="utf-8"))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    load_env(job.get("env_dirs", []))
    lines = job["lines"]
    prov = (os.environ.get("BMV_VOICE") or job.get("provider") or "edge").lower()
    used, files = prov, None
    if prov == "none":
        files = []
    elif prov == "fake":
        files = fake(lines, out)
    else:
        order = ["elevenlabs", "edge"] if prov == "elevenlabs" else ["edge"]
        for p in order:
            try:
                files = elevenlabs(lines, out, job.get("elevenlabs", {})) if p == "elevenlabs" \
                    else edge(lines, out, job.get("edge", {}))
                used = p
                break
            except Exception as e:
                notes.append(f"{p} failed: {e}")
        if files is None:
            notes.append("no voice service worked -> silent video with estimated timing")
            used, files = "none", []
    print(json.dumps({"provider_used": used, "files": files, "notes": notes}, ensure_ascii=False))


if __name__ == "__main__":
    main()
