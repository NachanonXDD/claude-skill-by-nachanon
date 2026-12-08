# spec.json — full reference

One JSON file per video. The pipeline reads it, makes the voice, times every beat to its voice
line, renders, mixes and writes everything to `out/<slug>/` next to the spec.

```json
{
  "slug": "thailand-largest-province",          // output name (a–z, 0–9, -)
  "data": "thailand-provinces",                   // bundled map, or a path to a converted file
  "title": "",                                    // optional banner during beat 1 (HTML <b> ok)
  "source": "ข้อมูลพื้นที่: สำนักงานสถิติแห่งชาติ (2567)",  // shown on screen with the map credit
  "aiDisclosure": "",                             // optional; default line goes in the summary
  "style": { "background": "#08111f", "landColor": "#e4eaf2", "approxTag": "แผนที่โดยประมาณ" },
  "sound": { "music": 1, "sfx": true },           // music = pad volume (0 = off)
  "voice": {
    "provider": "edge",                           // edge | elevenlabs | none
    "edge": { "voice": "th-TH-PremwadeeNeural", "rate": "+0%" },
    "elevenlabs": { "voice_id": "", "model": "eleven_v3" },
    "volume": 1.5,
    "charsPerSec": 14.4                           // timing estimate when there is no voice
  },
  "beats": [ ... ]
}
```

## Beats

A beat = one spoken line + what the map does while it is spoken. Its length is set by the voice
(`lead` + voice + 0.55 s, at least `minDuration`), so never write times.

| key | meaning |
|---|---|
| `say` | the line spoken (numbers as Thai words read better: "ห้าแสน…"). Empty = silent beat |
| `caption` | big text near the bottom; `<b>` = yellow, `<br>` = new line. Keep ≤ 2 lines |
| `focus` | `"all"` or a list of areas by Thai name, English name, id or group (e.g. `"Northeast"`) |
| `color` | hex colour for the focused areas. With `"all"` it tints the whole map |
| `raise` | how high focused areas rise (default 9; `0` = colour only) |
| `dimOthers` | default true when focus is not `"all"` |
| `keep` | true = areas coloured in earlier beats stay coloured (good for "1 of 14" counting) |
| `keepRaise` | height kept by those earlier areas (default 2) |
| `camera` | `"overview"` = stay on the whole map instead of zooming to the focus |
| `zoom` | > 1 closer, < 1 farther (default 1) |
| `label` | chip above the focus: `{ "title": "…", "value": 20494, "unit": "ตร.กม.", "decimals": 0 }` — the value counts up. Or `{ "title": "…", "text": "ครั้งที่ 7 / 14" }`. `"at": [lon, lat]` pins it elsewhere |
| `lead` | seconds before the voice starts (beat 1 default 2.2 for the map to rise, others 0.35) |
| `hold` | extra seconds after the line |
| `minDuration` | default 2.8 |

The same `label` on two beats in a row stays on screen without counting again.

## Bundled data

`thailand-provinces` — 77 provinces. Names: Thai (`นครราชสีมา`), English (`Nakhon Ratchasima`),
code (`30`), region group (`North`, `Northeast`, `Central`, `East`, `West`, `South`).
Unknown names stop the run with the name that failed.

## Other maps

Convert any GeoJSON first (polygons in lon/lat):

```bash
python scripts/prep_geojson.py countries.geojson my-map.json --name NAME_TH --id ISO_A3 --alt NAME_EN --tol 0.04 --attribution "Natural Earth (public domain)"
```

then `"data": "my-map.json"` (path relative to the spec). The attribution string is printed on
every frame — include the author and licence.
