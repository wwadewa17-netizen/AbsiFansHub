const { app, BrowserWindow, shell, Menu, ipcMain, screen, net } = require('electron');
const path = require('path');
const settings = require('./settings');
const updater = require('./updater');

app.commandLine.appendSwitch('disable-renderer-backgrounding');   // التصدير يستمر حتى لو النافذة بالخلفية
app.commandLine.appendSwitch('enable-gpu-rasterization');
if (!app.requestSingleInstanceLock()) { app.quit(); }

let mainWin = null;
// نظام التحديث (GitHub) من AxForge: update:check · update:run (+ حدث update:progress) — شوف main/updater.js
function handle(ch, fn) { ipcMain.handle(ch, (_e, ...a) => fn(...a)); }
updater.register(handle, () => mainWin);
handle('app:info', () => {
  let pkg = {}; try { pkg = require('../package.json'); } catch (e) {}
  return {
    version: updater.APP_VERSION, date: updater.APP_DATE, notes: pkg.notes || null, settings: settings.get(),
    repo: updater.GH_REPO, repoUrl: 'https://github.com/' + updater.GH_REPO,
    electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
    platform: process.platform, arch: process.arch
  };
});
handle('app:openExternal', (u) => { if (/^https:\/\//i.test(String(u))) { shell.openExternal(String(u)); return true; } return false; });
// بحث الأغاني (معاينات 30 ثانية من Deezer ثم iTunes) وتحميل المقطع للمحرر
const nfetch = (u, o) => (typeof net.fetch === 'function' ? net.fetch(u, o) : fetch(u, o));
const jget = async (u) => { const r = await nfetch(u, { headers: { 'User-Agent': 'AbsiFansHub' } }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); };
handle('songs:search', async (q) => {
  q = String(q || '').trim().slice(0, 120); if (!q) return [];
  let out = [];
  try {
    const j = await jget('https://api.deezer.com/search?limit=30&q=' + encodeURIComponent(q));
    out = (j.data || []).filter(t => t.preview).map(t => ({ id: 'dz' + t.id, title: t.title_short || t.title, artist: (t.artist || {}).name || '', cover: (t.album || {}).cover_small || '', preview: t.preview, dur: 30, lic: '', src: 'dz' }));
  } catch (e) {}
  if (!out.length) {
    try {
      const j = await jget('https://itunes.apple.com/search?media=music&entity=song&limit=30&term=' + encodeURIComponent(q));
      out = (j.results || []).filter(t => t.previewUrl).map(t => ({ id: 'it' + t.trackId, title: t.trackName, artist: t.artistName || '', cover: t.artworkUrl60 || '', preview: t.previewUrl, dur: 30, lic: '', src: 'it' }));
    } catch (e) {}
  }
  return out;
});
handle('songs:fetch', async (url) => {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' || !/(^|\.)(dzcdn\.net|deezer\.com|mzstatic\.com|apple\.com|freesound\.org|jamendo\.com)$/i.test(u.hostname)) throw new Error('blocked');
  const r = await nfetch(u.href); if (!r.ok) throw new Error('http ' + r.status);
  const bytes = Buffer.from(await r.arrayBuffer()); if (bytes.length > 40e6) throw new Error('big');
  return { bytes, type: r.headers.get('content-type') || 'audio/mpeg' };
});
// أغاني كاملة من Jamendo (API رسمي) + بحث يوتيوب (YouTube Data API) — المفاتيح من المستخدم
handle('jm:search', async (q, tag) => {
  q = String(q || '').trim().slice(0, 80); tag = String(tag || '').trim().slice(0, 30);
  const key = String(settings.get().jamendoKey || '').trim(); if (!key) return { error: 'nokey' };
  try {
    let u = 'https://api.jamendo.com/v3.0/tracks/?format=json&limit=30&imagesize=100&audioformat=mp32&client_id=' + encodeURIComponent(key);
    if (q) u += '&search=' + encodeURIComponent(q); else u += '&order=popularity_week';
    if (tag && tag !== 'popular') u += '&tags=' + encodeURIComponent(tag);
    const j = await jget(u);
    if (j.headers && j.headers.status === 'failed') return { error: 'fail' };
    return { items: (j.results || []).filter(t => t.audio).map(t => ({ id: 'jm' + t.id, title: t.name, artist: t.artist_name || '', cover: t.image || t.album_image || '', preview: t.audio, dur: t.duration || 0, lic: t.license_ccurl || '', src: 'jm' })) };
  } catch (e) { return { error: 'fail' }; }
});
handle('yt:search', async (q) => {
  q = String(q || '').trim().slice(0, 100);
  const key = String(settings.get().youtubeKey || '').trim(); if (!key || !q) return { error: 'nokey' };
  try {
    const j = await jget('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=15&q=' + encodeURIComponent(q) + '&key=' + encodeURIComponent(key));
    if (j.error) return { error: 'fail' };
    return { items: (j.items || []).filter(i => i.id && i.id.videoId).map(i => ({ id: i.id.videoId, title: i.snippet.title, author: i.snippet.channelTitle, thumb: (i.snippet.thumbnails.medium || i.snippet.thumbnails.default || {}).url || '' })) };
  } catch (e) { return { error: 'fail' }; }
});
// إيفكتات Freesound (API رسمي، فقط ترخيص CC0، مدة قصيرة)
handle('fx:search', async (q) => {
  q = String(q || '').trim().slice(0, 80); if (!q) return { items: [] };
  const key = String(settings.get().freesoundKey || '').trim(); if (!key) return { error: 'nokey' };
  try {
    const u = 'https://freesound.org/apiv2/search/text/?page_size=30&fields=id,name,duration,previews,username&sort=score'
      + '&filter=' + encodeURIComponent('duration:[0.1 TO 20] license:"Creative Commons 0"')
      + '&query=' + encodeURIComponent(q) + '&token=' + encodeURIComponent(key);
    const j = await jget(u);
    return { items: (j.results || []).filter(r => r.previews && r.previews['preview-hq-mp3']).map(r => ({ id: r.id, name: r.name, user: r.username, dur: Math.round(r.duration * 10) / 10, preview: r.previews['preview-hq-mp3'] })) };
  } catch (e) { return { error: 'fail' }; }
});
// معلومات مقطع يوتيوب من الرابط (oEmbed الرسمي، بدون استخراج صوت)
handle('yt:info', async (link) => {
  const mm = String(link || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i);
  if (!mm) return null;
  const url = 'https://www.youtube.com/watch?v=' + mm[1];
  const j = await jget('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
  return { id: mm[1], url, title: j.title || '', author: j.author_name || '', thumb: 'https://i.ytimg.com/vi/' + mm[1] + '/hqdefault.jpg' };
});
ipcMain.handle('app:setSettings', (_e, p) => { const s = settings.setUser(p); if (p && 'zoom' in p) fitZoom(mainWin); return s; });
ipcMain.handle('app:resetSettings', () => { const s = settings.resetUser(); fitZoom(mainWin); return s; });

// حجم الواجهة يتكيّف مع حجم النافذة بشكل ناعم (بدل قفزات media queries)
const REF_W = 1440, REF_H = 820;
function fitZoom(w) {
  if (!w || w.isDestroyed()) return;
  const [cw, ch] = w.getContentSize();
  if (!cw || !ch) return;
  const auto = Math.min(1.7, Math.max(0.85, Math.min(cw / REF_W, ch / REF_H)));
  const f = Math.min(2.2, Math.max(0.6, auto * (Number(settings.get().zoom) || 1)));   // التكيّف التلقائي × تفضيل المستخدم
  const z = Math.round(f * 100) / 100;
  if (Math.abs(w.webContents.getZoomFactor() - z) > 0.004) w.webContents.setZoomFactor(z);
}

function create() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const w = new BrowserWindow({
    width: wa.width, height: wa.height, minWidth: 980, minHeight: 620,
    show: false,                       // ما نعرض النافذة إلا وهي جاهزة وبالحجم النهائي (بدون وميض/انتقال)
    title: 'Absi Fans Hub', backgroundColor: '#09080a',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'), autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
      v8CacheOptions: 'bypassHeatCheck'  // كاش للكود = فتح أسرع
    }
  });
  Menu.setApplicationMenu(null);
  mainWin = w;
  w.maximize();

  let t = null;
  const queue = () => { clearTimeout(t); t = setTimeout(() => fitZoom(w), 16); };
  w.on('resize', queue);
  w.webContents.on('dom-ready', () => { w.webContents.setVisualZoomLevelLimits(1, 1); fitZoom(w); });

  let shown = false;
  const show = () => { if (shown || w.isDestroyed()) return; shown = true; fitZoom(w); w.show(); w.focus(); };
  w.once('ready-to-show', show);
  setTimeout(show, 4000);              // احتياط

  w.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  w.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  app.on('second-instance', () => { if (w.isMinimized()) w.restore(); w.focus(); });
}
app.whenReady().then(() => { settings.trackVersion(updater.APP_VERSION); create(); });
app.on('before-quit', () => updater.stop());
app.on('window-all-closed', () => app.quit());
