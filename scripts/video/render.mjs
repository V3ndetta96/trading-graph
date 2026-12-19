// Renders a vertical YouTube Short (1080×1920, 30 fps) from screenshots of the app and a list of
// scenes: each scene moves a «camera» over one screenshot and shows a caption in the top band.
// The frames are drawn by a browser page (this file's template), filmed as JPEG screenshots and
// encoded with ffmpeg; the music is generated here (no third-party audio, no copyright claims).
//
//   node scripts/video/render.mjs <guion.json> <carpeta de capturas> <salida.mp4>
//
// The script (guion) is a JSON file: { "scenes": [ { "image", "seconds", "label", "caption",
// "from": [x, y, w], "to": [x, y, w], "box"?: [x, y, w, h], "voice"?: "file.wav" } , ... ],
// "end": { ... } }. A voice file is relative to the script; the scene should last as long as it.
// Camera rectangles are in the screenshot's pixels: left, top and width (the height follows the
// frame). Needs ffmpeg on the PATH and Playwright's Chromium.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile, rename, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const [scriptPath, shotsDir, outPath] = process.argv.slice(2);
if (!scriptPath || !shotsDir || !outPath) {
    console.error('uso: node scripts/video/render.mjs <guion.json> <carpeta de capturas> <salida.mp4>');
    process.exit(1);
}
const W = 1080;
const H = 1920;
const FPS = 30;
const guion = JSON.parse(await readFile(scriptPath, 'utf8'));
const work = resolve(dirname(outPath), '.video-tmp');
await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });

function run(cmd, args) {
    return new Promise((ok, fail) => {
        const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        p.stderr.on('data', (d) => (err += d));
        p.on('close', (code) => (code === 0 ? ok() : fail(new Error(`${cmd} terminó con ${code}\n${err.slice(-1500)}`))));
    });
}

// ── The page that draws one frame ───────────────────────────────────────────────────────
const font = (await readFile(join(ROOT, 'public/fonts/archivo.woff2'))).toString('base64');
const logo = (await readFile(join(ROOT, 'public/favicon.svg'))).toString('base64');
const page = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: A; src: url(data:font/woff2;base64,${font}) format('woff2-variations'); font-weight: 100 900; font-stretch: 62% 125%; }
html, body { margin: 0; width: ${W}px; height: ${H}px; background: #0b0f17; overflow: hidden; font-family: A, sans-serif; color: #e8ebf3; }
#stage { position: absolute; inset: 0; }
#cam { position: absolute; left: 0; top: 560px; width: ${W}px; height: ${H - 560}px; overflow: hidden; }
#cam img { position: absolute; transform-origin: 0 0; image-rendering: auto; }
#box { position: absolute; border: 5px solid #e4ef3c; border-radius: 10px; box-shadow: 0 0 0 9999px rgba(11, 15, 23, 0.35); }
#band { position: absolute; left: 0; top: 0; width: ${W}px; height: 600px; background: linear-gradient(#0b0f17 82%, rgba(11, 15, 23, 0)); }
#label { position: absolute; left: 70px; top: 190px; font-size: 36px; font-weight: 600; color: #8a93ad; }
#cap { position: absolute; left: 70px; top: 240px; width: 940px; font-weight: 800; font-stretch: 72%; font-size: 84px; line-height: 0.98; letter-spacing: -0.005em; }
#scale { position: absolute; left: 70px; top: 166px; width: 140px; height: 8px; border-radius: 2px;
  background: linear-gradient(90deg, #341878, #3448be 30%, #1f9e9a 55%, #5fd068 78%, #e4ef3c 92%, #fffbd0); }
#end { position: absolute; inset: 0; display: none; }
#end .dim { position: absolute; inset: 0; background: rgba(11, 15, 23, 0.82); }
#end .in { position: absolute; left: 70px; right: 70px; top: 520px; }
#end img { width: 150px; height: 150px; display: block; margin-bottom: 36px; }
#end h1 { margin: 0 0 26px; font-weight: 800; font-stretch: 72%; font-size: 150px; line-height: 0.92; }
#end p { margin: 0 0 18px; font-size: 54px; line-height: 1.15; color: #cfd5e4; }
#end .url { margin-top: 60px; display: inline-block; padding: 22px 30px; border-radius: 10px; background: #e4ef3c; color: #10130a; font-weight: 700; font-size: 44px; }
#end .bar { margin: 46px 0 0; height: 12px; border-radius: 2px; background: linear-gradient(90deg, #0b0f17, #341878 18%, #3448be 40%, #1f9e9a 62%, #5fd068 80%, #e4ef3c 93%, #fffbd0); }
#fade { position: absolute; inset: 0; background: #0b0f17; opacity: 0; }
</style></head><body><div id="stage">
<div id="cam"><img id="img"><div id="box"></div></div>
<div id="band"></div><div id="scale"></div><div id="label"></div><div id="cap"></div>
<div id="end"><div class="dim"></div><div class="in"><img src="data:image/svg+xml;base64,${logo}"><h1></h1><p class="l1"></p><p class="l2"></p><div class="url"></div><div class="bar"></div></div></div>
<div id="fade"></div></div>
<script>
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v) => Math.max(0, Math.min(1, v));
let current = null;
window.setScene = async (s) => {
  const img = document.getElementById('img');
  if (s.src && img.getAttribute('src') !== s.src) { img.src = s.src; await img.decode(); }
  document.getElementById('label').textContent = s.label || '';
  document.getElementById('cap').textContent = s.caption || '';
  const end = document.getElementById('end');
  end.style.display = s.end ? 'block' : 'none';
  if (s.end) {
    end.querySelector('h1').textContent = s.end.title;
    end.querySelector('.l1').textContent = s.end.line1;
    end.querySelector('.l2').textContent = s.end.line2;
    end.querySelector('.url').textContent = s.end.url;
  }
  current = s;
};
window.frame = (t, dur) => {
  const s = current; const camH = ${H - 560}; const camW = ${W};
  const k = ease(clamp(t / dur));
  const [x0, y0, w0] = s.from; const [x1, y1, w1] = s.to || s.from;
  const x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k, w = w0 + (w1 - w0) * k;
  const scale = camW / w;
  const img = document.getElementById('img');
  img.style.transform = 'translate(' + (-x * scale) + 'px,' + (-y * scale) + 'px) scale(' + scale + ')';
  const box = document.getElementById('box');
  if (s.box) {
    const [bx, by, bw, bh] = s.box; const show = clamp((t - (s.boxAt ?? 0.6 * dur)) / 0.35);
    box.style.display = 'block'; box.style.opacity = show;
    box.style.left = (bx - x) * scale + 'px'; box.style.top = (by - y) * scale + 'px';
    box.style.width = bw * scale + 'px'; box.style.height = bh * scale + 'px';
  } else box.style.display = 'none';
  // Caption: rises in during the first 0.45 s.
  const c = clamp((t - 0.1) / 0.45);
  const cap = document.getElementById('cap');
  cap.style.opacity = c; cap.style.transform = 'translateY(' + (1 - ease(c)) * 24 + 'px)';
  document.getElementById('label').style.opacity = clamp(t / 0.3);
  // Through black between scenes.
  const fin = clamp(1 - t / 0.25), fout = clamp((t - (dur - 0.2)) / 0.2);
  document.getElementById('fade').style.opacity = Math.max(s.first ? 0 : fin, s.last ? 0 : fout);
};
</script></body></html>`;

// ── Film every scene, one encoded file each ──────────────────────────────────────────────
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
const ctx = await browser.newContext({ viewport: { width: W, height: H } });
const tab = await ctx.newPage();
await tab.setContent(page);
await tab.evaluate(() => document.fonts.ready);

const scenes = [...guion.scenes, ...(guion.end ? [{ ...guion.end.scene, end: guion.end }] : [])];
const files = [];
for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    const src = s.image ? `data:image/jpeg;base64,${(await readFile(join(shotsDir, s.image))).toString('base64')}` : null;
    await tab.evaluate((spec) => window.setScene(spec), { ...s, src, first: i === 0, last: i === scenes.length - 1 });
    if (process.env.PREVIEW) {
        // A look before the full render: one frame per scene, at 80 % of it.
        await tab.evaluate(([t, d]) => window.frame(t, d), [s.seconds * 0.8, s.seconds]);
        await tab.screenshot({ path: join(dirname(outPath), `muestra-${i + 1}.jpg`), type: 'jpeg', quality: 85 });
        continue;
    }
    const dir = join(work, `s${i}`);
    await mkdir(dir, { recursive: true });
    const n = Math.round(s.seconds * FPS);
    for (let f = 0; f < n; f++) {
        await tab.evaluate(([t, d]) => window.frame(t, d), [f / FPS, s.seconds]);
        await tab.screenshot({ path: join(dir, `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
    const tmp = join(work, `s${i}.tmp.mp4`);
    await run('ffmpeg', ['-y', '-framerate', String(FPS), '-i', join(dir, '%05d.jpg'), '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', String(FPS), tmp]);
    const file = join(work, `s${i}.mp4`);
    await rename(tmp, file);
    await rm(dir, { recursive: true, force: true });
    files.push(file);
    console.log(`escena ${i + 1}/${scenes.length}: ${n} cuadros`);
}
await browser.close();
if (process.env.PREVIEW) {
    await rm(work, { recursive: true, force: true });
    process.exit(0);
}

// ── Music: a quiet pad, generated (A minor, 84 bpm), with fades ────────────────────────────
const total = scenes.reduce((a, s) => a + Math.round(s.seconds * FPS) / FPS, 0);
const RATE = 44100;
const len = Math.ceil(total * RATE);
const pcm = new Float32Array(len * 2);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const chords = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 52, 55, 60], [55, 59, 62, 67]]; // Am F C G
const beat = 60 / 84;
const bar = beat * 4;
for (let i = 0; i < len; i++) {
    const t = i / RATE;
    const ci = Math.floor(t / bar) % chords.length;
    const inBar = (t % bar) / bar;
    const swell = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, inBar * 1.15));
    let l = 0;
    let r = 0;
    for (const [j, m] of chords[ci].entries()) {
        const f = midi(m);
        const a = 0.05 / (1 + j * 0.35);
        l += a * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.003 * t));
        r += a * (Math.sin(2 * Math.PI * f * 1.002 * t) + 0.35 * Math.sin(2 * Math.PI * f * 1.997 * t));
    }
    // a soft low pulse on every beat
    const tb = t % beat;
    const pulse = 0.18 * Math.exp(-tb * 9) * Math.sin(2 * Math.PI * midi(chords[ci][0] - 12) * t);
    const fade = Math.min(1, t / 1.2, (total - t) / 1.8);
    pcm[2 * i] = (l * swell + pulse) * fade;
    pcm[2 * i + 1] = (r * swell + pulse) * fade;
}
const wav = Buffer.alloc(44 + len * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + len * 4, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(len * 4, 40);
for (let i = 0; i < len * 2; i++) wav.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(pcm[i] * 32767 * 0.9))), 44 + i * 2);
const music = join(work, 'music.wav');
await writeFile(music, wav);

// ── Join and add the sound ─────────────────────────────────────────────────────────────────
const list = join(work, 'list.txt');
await writeFile(list, files.map((f) => `file '${f}'`).join('\n'));
const silent = join(work, 'video.mp4');
await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
const tmpOut = outPath.replace(/\.mp4$/, '.tmp.mp4');
// Narration: each scene's «voice» (a WAV file) starts 0.3 s into its scene; under a voice the
// music drops to a bed, so the words stay clear.
const voiced = [];
let at = 0;
for (const s of scenes) {
    if (s.voice) voiced.push({ file: resolve(dirname(scriptPath), s.voice), at: at + 0.3 });
    at += Math.round(s.seconds * FPS) / FPS;
}
const audioIn = ['-i', music, ...voiced.flatMap((v) => ['-i', v.file])];
let audioMap = ['-map', '1:a'];
if (voiced.length) {
    const parts = voiced.map((v, k) => `[${k + 2}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${Math.round(v.at * 1000)}:all=1,volume=1.25[v${k}]`);
    const filter = [
        ...parts,
        `${voiced.map((_, k) => `[v${k}]`).join('')}amix=inputs=${voiced.length}:normalize=0[voz]`,
        '[1:a]volume=0.45[bed]',
        '[bed][voz]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.84:level=false[a]',
    ].join(';');
    audioMap = ['-filter_complex', filter, '-map', '[a]'];
}
await run('ffmpeg', ['-y', '-i', silent, ...audioIn, '-map', '0:v', ...audioMap, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', tmpOut]);
await rename(tmpOut, outPath);
await rm(work, { recursive: true, force: true });
console.log(`video: ${outPath} (${total.toFixed(1)} s, ${((await stat(outPath)).size / 1e6).toFixed(1)} MB)`);
