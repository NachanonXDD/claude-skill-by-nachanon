---
name: blueprint-map-video
description: ทำคลิปแผนที่ 3D สไตล์ blueprint แนวตั้ง 9:16 พร้อมเสียงพากย์ไทยในการรันครั้งเดียว — พื้นตารางสีเข้ม พื้นที่ผุดเป็นก้อน 3D เปลี่ยนสี ป้ายนับตัวเลข ซับตัวหนา เสียงฟรี (edge-tts) หรือ ElevenLabs. Use for map explainer reels such as province facts, region comparisons or territory stories.
---

# Blueprint Map Video — คลิปแผนที่ 3D แนวตั้ง + เสียงพากย์ ในการรันครั้งเดียว

## วิธีใช้ (สำหรับผู้ใช้)
**ทำอะไรได้:** คลิป 9:16 (1080×1920) ยาวประมาณ 10–60 วินาที บนพื้นตารางพิมพ์เขียวสีเข้ม แผนที่ค่อยๆ ผุดขึ้น ทั้งประเทศถูกคลุมสี จังหวัดหรือภูมิภาคที่พูดถึงยกตัวเป็นก้อน 3D เรืองแสง ป้ายนับตัวเลขขึ้น ซับตัวหนามีคำเน้นสีเหลือง เสียงพากย์ไทยตรงจังหวะภาพอัตโนมัติ
**ต้องมี:** Claude Code บนคอม (Windows/Mac/Linux) · Node.js 18+ · ffmpeg · Python 3 · Chrome หรือ Edge · อินเทอร์เน็ต (ตอนติดตั้งครั้งแรกและตอนสร้างเสียง)
**สั่งได้เช่น:** "ทำคลิปจังหวัดที่ใหญ่ที่สุดในไทย" · "เทียบพื้นที่ภาคอีสานกับภาคเหนือ" · "ใช้เสียง ElevenLabs"
**ได้กลับมา:** `out/<ชื่อ>/<ชื่อ>.mp4` + ไฟล์ซับ `.srt` + `-summary.md` (มีบรรทัดแจ้งการใช้ AI)
**ค่าใช้จ่าย:** ฟรี (เสียง edge-tts) · ElevenLabs คิดเงินตามแพ็กเกจของคุณ ใช้ key ของคุณเอง

---

Everything runs on the user's machine in one command. You write `spec.json` (facts, lines, what
the map does); `scripts/make_video.mjs` does the rest: voice → beat timing from the real voice
lengths → frames (three.js in headless Chrome) → pad + sfx + voice mix → MP4, SRT, summary.

```bash
BMV="<this skill's folder>/scripts/make_video.mjs"     # quote it; it has spaces on Windows
node "$BMV" --doctor                                   # node, ffmpeg, ffprobe, Chrome/Edge, python, key present?
```
If doctor shows `XX`, give the user the install line it prints and wait. The first real run
installs the renderer's npm packages into `scripts/` and edge-tts via pip by itself.

## Step 0 — ask once (one short message, user's language; skip what is answered)
1. **Topic + the facts** — and where each number comes from (a link, a report). If none, offer to look them up.
2. **Length** (default 15–25 s, 3–6 beats).
3. **Voice** — free edge-tts (default; female `th-TH-PremwadeeNeural`, male `th-TH-NiwatNeural`) or **ElevenLabs** (their own key; see below).

## Steps
1. **Facts** — search for current figures; list every number with its source and show the list.
   No figure without a source. Use the source's exact value on screen; round only in speech ("ราว…").
2. **Beats** — 3–6 beats, one spoken line each (≤ ~70 Thai characters ≈ 5 s). First beat usually
   `focus: "all"` with a tint + the national figure; then zoom to the areas. Numbers in `say` as Thai
   words; numbers in `caption` / `label` as digits. **Show the beat list + facts and wait for a yes.**
3. **Spec** — write `<project>/<slug>.json` (format: `references/spec.md`; examples: `examples/korat.json`, `examples/regions.json`).
   Area names must exist in the data (Thai, English, code or region group); the run stops on a typo.
4. **Look first** — `node "$BMV" <spec> --voice none --stills` → Read `out/<slug>/stills/sheet.jpg`:
   labels inside the frame and above the caption band, caption ≤ 2 lines, focus visible. Fix the spec.
5. **Make it** — `node "$BMV" <spec>` (≈ 10–20 s of render per second of video on a laptop).
6. **Check** — Read `out/<slug>/check-sheet.jpg`; read the summary's `เสียงพากย์:` line. If it says
   `none` or a fallback, tell the user why (the notes say). You cannot listen: ask the user to check
   pronunciation of names and numbers, and offer to respell a word in `say` if it is misread.
7. **Deliver** `out/<slug>/<slug>.mp4`, `.srt`, `-summary.md`. Do not upload or post anything.

## ElevenLabs (optional)
- The user puts the key **in their own environment or a `.env` file** next to the spec or in this
  skill's folder — never in the chat, never in the spec:
  `ELEVENLABS_API_KEY=...` and `ELEVENLABS_VOICE_ID=...` (a voice from their ElevenLabs library;
  choose one that speaks Thai well). Optional `ELEVENLABS_MODEL` (default `eleven_v3`, which supports Thai).
- Run with `--voice elevenlabs` (or `"voice": {"provider": "elevenlabs"}` in the spec).
- If the key is missing or a call fails, the run falls back to free edge-tts by itself and the
  summary says so. Never print, store or echo the key. Billing is the user's ElevenLabs plan.

## Other maps
`thailand-provinces` (77 provinces, OpenGISData-Thailand, CC BY 4.0) is bundled. For other areas
(countries, historical regions) convert a GeoJSON with `scripts/prep_geojson.py` and put its
author + licence in `--attribution` (shown on every frame). Historical borders are approximate:
keep the `แผนที่โดยประมาณ` tag on.

## Rules
- Facts only from sources; the source line goes in `spec.source` (shown on screen).
- Keep the map credit (`data.attribution`) on screen — it is a licence condition.
- Neutral wording on border or territory topics; no mockery of any country or people.
- Do not edit `scripts/page/index.html` for one video — everything per-video goes in the spec.
- Keys only from env / `.env`; never in chat, files you write, logs, or summaries.

## Troubleshooting
- `Chrome or Edge not found` → set `CHROME_PATH` to chrome.exe / msedge.exe.
- edge-tts `NoAudioReceived` → the script already retries and tries other Thai voices; also sync
  the computer clock (Windows: Settings → Time & language → Sync now) and retry later.
- Black frames / WebGL error → update Chrome/Edge; on Linux the script uses SwiftShader (slower).
- `unknown area "…"` → spelling must match the data; English names and province codes work too.
