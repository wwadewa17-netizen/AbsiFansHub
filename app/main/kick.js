// خدمة "بث عبسي": تجيب بث (VOD) من كيك وتحوله لمقطع mp4
const { app, session, BrowserWindow, shell, protocol, net, powerSaveBlocker } = require('electron');
const { pathToFileURL } = require('url');
protocol.registerSchemesAsPrivileged([{ scheme: 'absifile', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } }]);
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// ffmpeg يتحمّل عند الحاجة فقط (يسرّع فتح البرنامج)
let _ff;
function getFfmpeg() {
  if (_ff !== undefined) return _ff;
  _ff = null;
  try {
    let p = require('ffmpeg-static');
    if (p) _ff = p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
  } catch (e) { /* يتم التنبيه للمستخدم لاحقاً */ }
  return _ff;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
let current = null; // عملية ffmpeg الحالية

const outDir = () => {
  const d = path.join(app.getPath('videos') || app.getPath('userData'), 'AbsiFansHub', 'streams');
  fs.mkdirSync(d, { recursive: true });
  return d;
};

function parseUUID(input) {
  const m = String(input || '').match(/kick\.com\/(?:[^\/\s?#]+\/)?videos?\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)
    || String(input || '').match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return m ? m[1].toLowerCase() : null;
}

// جلب JSON عبر شبكة كروميوم (احتياطي، الـ API القديم ما عاد يشتغل لأغلب البثوث الجديدة)
async function getJSON(url) {
  const r = await session.defaultSession.fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Referer': 'https://kick.com/' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return JSON.parse(await r.text());
}

// الطريقة الأساسية: نفتح صفحة البث في نافذة مخفية، ومشغّل كيك نفسه بيطلب الـ m3u8 فنلتقطه
function sniffManifest(pageUrl) {
  return new Promise((resolve, reject) => {
    const ses = session.defaultSession;
    const w = new BrowserWindow({ show: false, width: 1280, height: 720, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', sandbox: true } });
    try { w.webContents.setAudioMuted(true); w.webContents.setUserAgent(UA); } catch (_) {}
    const found = []; let done = false, poll, t0 = Date.now();
    const isMaster = u => /manifest\.m3u8|master\.m3u8|multivariant/i.test(u);
    const pick = () => found.find(isMaster) || found[0];
    const finish = err => {
      if (done) return; done = true; clearInterval(poll);
      ses.webRequest.onBeforeRequest(null);
      let title = ''; try { title = w.webContents.getTitle(); } catch (_) {}
      try { w.destroy(); } catch (_) {}
      if (err) return reject(err);
      resolve({ m3u8: pick(), title: String(title || '').replace(/\s*[-|]\s*Kick.*$/i, '').trim() });
    };
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*.m3u8*'] }, (d, cb) => { cb({}); if (!found.includes(d.url)) found.push(d.url); });
    poll = setInterval(() => {
      if (done) return;
      if (found.some(isMaster)) return finish();
      if (found.length && Date.now() - t0 > 12000) return finish();
      if (Date.now() - t0 > 35000) return finish(new Error('ما قدرت ألقط رابط البث من صفحة كيك. تأكد إن الرابط صحيح والبث مو للمشتركين فقط.'));
      try { w.webContents.executeJavaScript("(()=>{const v=document.querySelector('video');if(v){v.muted=true;v.play&&v.play().catch(()=>{})}})()").catch(() => {}); } catch (_) {}
    }, 1500);
    w.webContents.on('did-fail-load', (_e, code, desc, u, main) => { if (main && code !== -3) finish(new Error('فشل فتح صفحة البث: ' + desc)); });
    w.loadURL(pageUrl, { userAgent: UA }).catch(() => {});
  });
}

async function getText(url) {
  const r = await session.defaultSession.fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://kick.com/' } });
  if (!r.ok) throw new Error('فشل تحميل قائمة التشغيل (' + r.status + ')');
  return r.text();
}

function parseMaster(text, base) {
  const lines = text.split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const res = (lines[i].match(/RESOLUTION=(\d+)x(\d+)/) || []);
    const bw = +((lines[i].match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
    const fr = +((lines[i].match(/FRAME-RATE=([\d.]+)/) || [])[1] || 0);
    let uri = (lines[i + 1] || '').trim();
    if (!uri || uri.startsWith('#')) continue;
    uri = new URL(uri, base).href;
    const h = +res[2] || 0;
    out.push({ label: h ? h + 'p' + (fr > 40 ? Math.round(fr) : '') : Math.round(bw / 1000) + 'kbps', height: h, bandwidth: bw, url: uri });
  }
  return out.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
}

async function info(input) {
  input = String(input || '').trim();
  let m3u8 = null, title = 'بث عبسي', duration = 0;
  if (/\.m3u8(\?|$)/i.test(input)) {
    m3u8 = input;
  } else {
    const id = parseUUID(input);
    if (!id) throw new Error('الرابط غير صحيح. مثال: https://kick.com/absi/videos/xxxxxxxx-xxxx-...');
    const page = /^https?:/i.test(input) ? input : 'https://kick.com/video/' + id;
    let lastErr;
    try { const r = await sniffManifest(page); m3u8 = r.m3u8; if (r.title) title = r.title; } catch (e) { lastErr = e; }
    if (!m3u8) { // احتياطي: الـ API القديم
      for (const u of ['https://kick.com/api/v1/video/' + id, 'https://kick.com/api/v2/video/' + id]) {
        try { const j = await getJSON(u); m3u8 = j.source || (j.livestream && j.livestream.source); if (m3u8) { title = (j.livestream && j.livestream.session_title) || title; break; } } catch (e) {}
      }
    }
    if (!m3u8) throw lastErr || new Error('ما لقيت مصدر للبث (ممكن محذوف أو للمشتركين فقط).');
  }
  const text = await getText(m3u8);
  let qualities = text.includes('#EXT-X-STREAM-INF') ? parseMaster(text, m3u8) : [];
  if (!qualities.length) qualities = [{ label: 'الأصلية', height: 0, bandwidth: 0, url: m3u8 }];
  try { // مدة البث = مجموع مقاطع قائمة التشغيل
    const lowest = qualities[qualities.length - 1].url;
    const t = lowest === m3u8 ? text : await getText(lowest);
    duration = Math.round([...t.matchAll(/#EXTINF:([\d.]+)/g)].reduce((s, x) => s + parseFloat(x[1]), 0));
  } catch (e) {}
  return { title, duration, master: m3u8, qualities };
}

function safeName(s) { return String(s).replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'absi-stream'; }

function clip(e, o) {
  return new Promise((resolve, reject) => {
    const ffmpegPath = getFfmpeg();
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) return reject(new Error('ffmpeg غير موجود. شغّل npm install ثم أعد المحاولة.'));
    if (current) return reject(new Error('يوجد تحويل شغال حالياً'));
    const start = Math.max(0, +o.start || 0), len = Math.max(1, +o.length || 60); // بدون حد أقصى
    const file = path.join(outDir(), safeName(o.title) + ' [' + Math.floor(start) + 's-' + Math.floor(start + len) + 's] ' + Date.now() + '.mp4');
    const net = /^https?:/i.test(o.url) ? ['-user_agent', UA, '-headers', 'Referer: https://kick.com/\r\n',
      // إعادة اتصال تلقائية: ضروري للبثوث الطويلة (ساعات) لو انقطع النت لحظة
      '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_at_eof', '1', '-reconnect_delay_max', '10', '-rw_timeout', '30000000'] : [];
    const args = ['-hide_banner', '-y', ...net,
      '-ss', String(start), '-i', o.url, '-t', String(len),
      '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', file];
    const p = spawn(ffmpegPath, args, { windowsHide: true });
    current = p; let err = '', cancelled = false;
    const psb = powerSaveBlocker.start('prevent-app-suspension');   // لا ينام الجهاز أثناء التحميل الطويل
    const endPsb = () => { try { powerSaveBlocker.stop(psb); } catch (_) {} };
    p.stderr.on('data', d => {
      const s = d.toString(); err = (err + s).slice(-3000);
      const t = s.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
      if (t) {
        const x = t[t.length - 1].match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/); const sec = +x[1] * 3600 + +x[2] * 60 + parseFloat(x[3]);
        const sz = s.match(/size=\s*(\d+)\s*(?:kB|KiB)/g); let mb = 0;
        if (sz) mb = parseInt(sz[sz.length - 1].match(/(\d+)/)[1], 10) / 1024;
        try { e.sender.send('kick:progress', { pct: Math.min(99, Math.round(sec / len * 100)), sec: Math.min(sec, len), mb }); } catch (_) {}
      }
    });
    p.on('error', er => { current = null; endPsb(); reject(er); });
    p.on('close', code => {
      endPsb();
      const wasCancel = current === null; current = null;
      if (wasCancel || cancelled) { try { fs.unlinkSync(file); } catch (_) {} return reject(new Error('تم الإلغاء')); }
      if (code !== 0 || !fs.existsSync(file) || fs.statSync(file).size < 1000) { try { fs.unlinkSync(file); } catch (_) {} if (/No space left|ENOSPC/i.test(err)) return reject(new Error('مساحة القرص ممتلئة. فضّي مساحة وأعد المحاولة.')); return reject(new Error('فشل التحويل: ' + (err.split('\n').filter(Boolean).slice(-2).join(' ') || 'خطأ غير معروف'))); }
      resolve({ name: path.basename(file), url: 'absifile://clip/' + encodeURIComponent(path.basename(file)) });
    });
  });
}

let mainId = null;
function setMain(wc) {
  mainId = wc.id;
  const ses = wc.session, hostOk = u => /(^|\.)(kick\.com|cloudfront\.net|live-video\.net|ivs\.rocks)(:|\/|$)/i.test(new URL(u).host + '/');
  // معاينة البث داخل التطبيق (hls.js): نضيف هيدرات تسمح بالتحميل من صفحة محلية
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://*/*'] }, (d, cb) => {
    if (d.webContentsId === mainId && hostOk(d.url)) { d.requestHeaders['Referer'] = 'https://kick.com/'; d.requestHeaders['Origin'] = 'https://kick.com'; }
    cb({ requestHeaders: d.requestHeaders });
  });
  ses.webRequest.onHeadersReceived({ urls: ['https://*/*'] }, (d, cb) => {
    const h = d.responseHeaders || {};
    if (d.webContentsId === mainId && hostOk(d.url)) {
      for (const k of Object.keys(h)) if (/^access-control-allow-(origin|headers|methods)$/i.test(k)) delete h[k];
      h['Access-Control-Allow-Origin'] = ['*']; h['Access-Control-Allow-Headers'] = ['*'];
    }
    cb({ responseHeaders: h });
  });
}

function register(ipcMain) {
  app.whenReady().then(() => {
    protocol.handle('absifile', req => {
      const name = path.basename(decodeURIComponent(new URL(req.url).pathname));
      return net.fetch(pathToFileURL(path.join(outDir(), name)).toString(), { headers: req.headers });
    });
  });
  ipcMain.handle('kick:info', async (_e, url) => { try { return { ok: true, ...(await info(url)) }; } catch (er) { return { ok: false, error: er.message }; } });
  ipcMain.handle('kick:clip', async (e, o) => { try { return { ok: true, ...(await clip(e, o)) }; } catch (er) { return { ok: false, error: er.message }; } });
  ipcMain.handle('kick:cancel', () => { if (current) { const p = current; current = null; try { p.kill('SIGKILL'); } catch (_) {} } return true; });
  ipcMain.handle('kick:openFolder', () => { shell.openPath(outDir()); return true; });
}
module.exports = { register, setMain };
