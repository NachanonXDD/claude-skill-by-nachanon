#!/usr/bin/env node
// Blueprint 3D map video — one run: voice -> timing -> frames -> sound -> MP4 + SRT + summary.
// usage: node make_video.mjs <spec.json> [--voice edge|elevenlabs|none|fake] [--stills 1.5,4] [--fps 30] [--doctor]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const log = (...a) => console.log('[bmv]', ...a);
const die = m => { console.error('[bmv] ERROR:', m); process.exit(1); };

// ---------- environment ----------
function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const L = process.env.LOCALAPPDATA || '', PF = process.env.PROGRAMFILES || 'C:\\Program Files', PF86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const c = process.platform === 'win32' ? [
    `${PF}\\Google\\Chrome\\Application\\chrome.exe`, `${PF86}\\Google\\Chrome\\Application\\chrome.exe`, `${L}\\Google\\Chrome\\Application\\chrome.exe`,
    `${PF86}\\Microsoft\\Edge\\Application\\msedge.exe`, `${PF}\\Microsoft\\Edge\\Application\\msedge.exe`]
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium'];
  return c.find(p => p && fs.existsSync(p));
}
function findPython() {
  for (const p of process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python']) {
    const r = spawnSync(p, ['--version'], { encoding: 'utf8' });
    if (r.status === 0 && !/Microsoft Store/i.test(r.stdout + r.stderr)) return p;
  }
}
const has = cmd => spawnSync(cmd, ['-version'], { encoding: 'utf8' }).status === 0;
function ensureNodeDeps() {
  const need = ['three', 'puppeteer-core', '@fontsource/kanit'].filter(m => !fs.existsSync(path.join(HERE, 'node_modules', m)));
  if (!need.length) return;
  log('installing', need.join(', '), '(first run only)');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['install', '--no-audit', '--no-fund', '--silent'], { cwd: HERE, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) die('npm install failed in ' + HERE);
}
function doctor() {
  const rows = [
    ['node', process.version, Number(process.versions.node.split('.')[0]) >= 18],
    ['ffmpeg', has('ffmpeg') ? 'ok' : 'missing', has('ffmpeg')],
    ['ffprobe', has('ffprobe') ? 'ok' : 'missing', has('ffprobe')],
    ['chrome/edge', findChrome() || 'missing (set CHROME_PATH)', !!findChrome()],
    ['python', findPython() || 'missing (needed for voice)', !!findPython()],
    ['ELEVENLABS_API_KEY', process.env.ELEVENLABS_API_KEY ? 'set' : 'not set (optional)', true],
  ];
  for (const [k, v, ok] of rows) console.log(`${ok ? 'OK ' : 'XX '} ${k.padEnd(20)} ${v}`);
  if (!has('ffmpeg')) console.log('install ffmpeg: Windows `winget install Gyan.FFmpeg` · macOS `brew install ffmpeg` · Linux `sudo apt install ffmpeg`');
  return rows.every(r => r[2]);
}
if (opt('doctor')) process.exit(doctor() ? 0 : 1);

// ---------- spec ----------
const specPath = args.find(a => !a.startsWith('--') && a.endsWith('.json'));
if (!specPath) die('usage: node make_video.mjs <spec.json> [--voice edge|elevenlabs|none|fake] [--stills 1,5]');
const PROJ = path.dirname(path.resolve(specPath));
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const slug = spec.slug || path.basename(specPath, '.json');
const OUT = path.join(PROJ, 'out', slug);
fs.mkdirSync(OUT, { recursive: true });
if (!Array.isArray(spec.beats) || !spec.beats.length) die('spec.beats is empty');
for (const tool of ['ffmpeg', 'ffprobe']) if (!has(tool)) die(`${tool} not found — run with --doctor`);
const chrome = findChrome(); if (!chrome) die('Chrome or Edge not found — set CHROME_PATH');
ensureNodeDeps();

const dataRef = spec.data || 'thailand-provinces';
const dataFile = fs.existsSync(path.resolve(PROJ, dataRef)) ? path.resolve(PROJ, dataRef) : path.join(SKILL, 'data', dataRef.replace(/\.json$/, '') + '.json');
if (!fs.existsSync(dataFile)) die('map data not found: ' + dataRef);
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
// validate focus names early
const names = new Set(data.features.flatMap(f => [f.id, f.name, ...(f.alt || []), f.group].filter(Boolean).map(s => String(s).trim().toLowerCase())));
spec.beats.forEach((b, i) => { for (const n of [].concat(b.focus || [])) if (n !== 'all' && !names.has(String(n).trim().toLowerCase())) die(`beat ${i + 1}: unknown area "${n}" in ${path.basename(dataFile)}`); });

// ---------- 1. voice ----------
const probe = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());
const vcfg = spec.voice || {};
const provider = opt('voice', process.env.BMV_VOICE || vcfg.provider || 'edge');
const lines = spec.beats.map(b => (b.say || '').trim());
const vdir = path.join(OUT, 'voice');
fs.rmSync(vdir, { recursive: true, force: true }); fs.mkdirSync(vdir, { recursive: true });
let voice = { provider_used: 'none', files: [], notes: [] };
if (provider !== 'none' && lines.some(Boolean)) {
  const py = findPython();
  if (!py) { log('python not found -> silent video'); }
  else {
    const jobV = path.join(OUT, 'voice-job.json');
    fs.writeFileSync(jobV, JSON.stringify({ provider, lines: lines.map(l => l || '.'), edge: vcfg.edge || {}, elevenlabs: vcfg.elevenlabs || {}, env_dirs: [PROJ, SKILL] }));
    log('voice:', provider, '...');
    const r = spawnSync(py, [path.join(HERE, 'voice.py'), jobV, vdir], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    const lastLine = (r.stdout || '').trim().split('\n').pop();
    try { voice = JSON.parse(lastLine); } catch { log('voice step failed:', (r.stderr || '').slice(-400)); }
    voice.notes.forEach(n => log('voice note:', n));
  }
}
const rate = vcfg.charsPerSec || 14.4;
const vdur = lines.map((l, i) => voice.files[i] ? probe(voice.files[i]) : Math.max(1.2, l.length / rate));

// ---------- 2. timing ----------
const LEAD = 0.6, GAP = 0.55, TAIL = 1.0;
let cur = 0; const beats = [];
spec.beats.forEach((b, i) => {
  const lead = i === 0 ? (b.lead ?? 2.2) : (b.lead ?? 0.35);   // first beat: let the map rise
  const start = cur, voiceAt = start + lead;
  const minDur = b.minDuration ?? 2.8;
  const end = Math.max(start + minDur, voiceAt + vdur[i] + GAP) + (b.hold || 0);
  const prevB = beats.at(-1);
  const labelContinue = !!(prevB && b.label && prevB.label && JSON.stringify(b.label) === JSON.stringify(prevB.label));
  beats.push({ ...b, start, voiceAt, end, voiceDur: vdur[i], show: i === 0 ? Math.max(0, voiceAt - 0.5) : start, labelContinue });
  cur = end;
});
const total = +(cur + TAIL).toFixed(2);
beats.at(-1).end = total;
const job = { spec, data, timeline: { beats, total } };
fs.writeFileSync(path.join(OUT, 'job.json'), JSON.stringify(job));
log(`timing: ${beats.length} beats, ${total}s`);

// ---------- 3. frames ----------
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u === '/job.json' ? path.join(OUT, 'job.json') : u === '/' ? path.join(HERE, 'page', 'index.html') : path.join(HERE, u);
  if (!f.startsWith(HERE) && f !== path.join(OUT, 'job.json')) { s.writeHead(403); s.end(); return; }
  fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); s.end(b); });
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const puppeteer = (await import('puppeteer-core')).default;
const flags = ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'];
if (process.platform === 'linux') flags.push('--no-sandbox', '--use-angle=swiftshader');
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: flags });
const page = await browser.newPage();
page.on('pageerror', e => log('page error:', e.message));
await page.setViewport({ width: 1080, height: 1920 });
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction('window.READY === true', { timeout: 120000 });
const fps = Number(opt('fps', 30));
const stills = opt('stills');
const silent = path.join(OUT, 'video-silent.mp4');
if (stills) {
  const ts = stills === true ? beats.map(b => +(b.voiceAt + Math.min(1.8, b.voiceDur)).toFixed(2)) : String(stills).split(',').map(Number);
  const sdir = path.join(OUT, 'stills'); fs.mkdirSync(sdir, { recursive: true });
  for (const t of ts) { await page.evaluate(t => window.renderAt(t), t); await page.screenshot({ path: path.join(sdir, `t${t}.png`) }); }
  const ins = ts.flatMap(t => ['-i', path.join(sdir, `t${t}.png`)]);
  spawnSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', ts.map((_, i) => `[${i}]scale=360:640[s${i}]`).join(';') + ';' + ts.map((_, i) => `[s${i}]`).join('') + `hstack=inputs=${ts.length}`, path.join(sdir, 'sheet.jpg')]);
  log('stills ->', path.join(sdir, 'sheet.jpg'));
  await browser.close(); srv.close(); process.exit(0);
}
const N = Math.round(total * fps);
const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  await page.evaluate(t => window.renderAt(t), i / fps);
  const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (i % (fps * 3) === 0) log(`frame ${i}/${N}`);
}
ff.stdin.end(); await new Promise(r => ff.on('close', r));
await browser.close(); srv.close();
log(`frames done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

// ---------- 4. sound ----------
const sound = spec.sound || {};
const inputs = ['-i', silent];
const parts = []; let n = 1;
const T = total.toFixed(2);
// soft pad
inputs.push('-f', 'lavfi', '-i', `aevalsrc='(0.10*sin(2*PI*110*t)+0.06*sin(2*PI*164.8*t)+0.04*sin(2*PI*220*t+sin(2*PI*0.3*t)))*min(1,t/1.5)*min(1,(${T}-t)/1.2)':s=48000:d=${T}`);
parts.push(`[${n++}]volume=${sound.music ?? 1}[pad]`);
const mix = ['[pad]'];
if (sound.sfx !== false) {
  beats.forEach((b, i) => {
    inputs.push('-f', 'lavfi', '-i', `aevalsrc='0.22*sin(2*PI*(80+260*t)*t)*exp(-3*t)*min(1,t/0.05)':s=48000:d=1.2`);
    const ms = Math.round(Math.max(0, b.start - 0.1) * 1000);
    parts.push(`[${n++}]adelay=${ms}|${ms},volume=${i === 0 ? 0.6 : 0.8}[w${i}]`); mix.push(`[w${i}]`);
    if (b.label) {
      inputs.push('-f', 'lavfi', '-i', `aevalsrc='0.35*sin(2*PI*(880-500*t)*t)*exp(-18*t)':s=48000:d=0.4`);
      const m2 = Math.round((b.start + 0.5) * 1000);
      parts.push(`[${n++}]adelay=${m2}|${m2}[p${i}]`); mix.push(`[p${i}]`);
    }
  });
}
let bgOut = `${mix.join('')}amix=inputs=${mix.length}:normalize=0[bg]`;
parts.push(bgOut);
const vmix = [];
voice.files.forEach((f, i) => {
  inputs.push('-i', f);
  const ms = Math.round(beats[i].voiceAt * 1000);
  parts.push(`[${n++}]adelay=${ms}|${ms},volume=${vcfg.volume ?? 1.5}[v${i}]`); vmix.push(`[v${i}]`);
});
if (vmix.length) parts.push(`[bg]volume=${voice.files.length ? 0.5 : 1}[bgd]`, `[bgd]${vmix.join('')}amix=inputs=${vmix.length + 1}:normalize=0,alimiter=limit=0.95[a]`);
else parts.push(`[bg]alimiter=limit=0.95[a]`);
const final = path.join(OUT, `${slug}.mp4`);
const r2 = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]',
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', T, final], { encoding: 'utf8' });
if (r2.status !== 0) die('audio mix failed: ' + r2.stderr);

// ---------- 5. SRT, check sheet, summary ----------
const ts = s => { const ms = Math.round(s * 1000); const h = String(Math.floor(ms / 3600000)).padStart(2, '0'), m = String(Math.floor(ms / 60000) % 60).padStart(2, '0'), sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0'); return `${h}:${m}:${sec},${String(ms % 1000).padStart(3, '0')}`; };
fs.writeFileSync(path.join(OUT, `${slug}.srt`), beats.filter(b => b.say).map((b, i) => `${i + 1}\n${ts(b.voiceAt)} --> ${ts(b.voiceAt + b.voiceDur)}\n${b.say}\n`).join('\n'));
spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', final, '-vf', `fps=${(Math.min(12, Math.ceil(total)) / total).toFixed(4)},scale=216:-1,tile=${Math.min(12, Math.ceil(total))}x1`, '-frames:v', '1', path.join(OUT, 'check-sheet.jpg')]);
const summary = [`# ${spec.title ? spec.title.replace(/<[^>]+>/g, ' ') : slug}`, '',
  `- ไฟล์: ${slug}.mp4 (1080×1920, ${total} วินาที) + ${slug}.srt`,
  `- เสียงพากย์: ${voice.provider_used}${voice.notes.length ? ' (' + voice.notes.join('; ') + ')' : ''}`,
  `- แหล่งข้อมูล: ${spec.source || '-'}`, `- แผนที่: ${data.attribution || '-'}`, '',
  '## บทพากย์', ...beats.map((b, i) => `${i + 1}. [${b.voiceAt.toFixed(1)}s] ${b.say || '(ไม่มีเสียง)'}`), '',
  `แจ้งการใช้ AI สำหรับโพสต์: ${spec.aiDisclosure || (voice.provider_used === 'none' ? 'วิดีโอนี้สร้างด้วยโค้ดและ AI' : 'เสียงพากย์สร้างด้วย AI · วิดีโอสร้างด้วยโค้ด')}`].join('\n');
fs.writeFileSync(path.join(OUT, `${slug}-summary.md`), summary);
log('DONE ->', final);
log('voice:', voice.provider_used);
