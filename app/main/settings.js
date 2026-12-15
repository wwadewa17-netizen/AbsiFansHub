'use strict';
// إعدادات التطبيق (تنحفظ في مجلد بيانات المستخدم، وما تنمسح مع التحديث)
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const USER_KEYS = { uiSounds: 'boolean', autoCheck: 'boolean', zoom: 'number', freesoundKey: 'string', jamendoKey: 'string', youtubeKey: 'string' };
const DEFAULTS = {
  uiSounds: true,       // أصوات الواجهة
  autoCheck: true,      // فحص التحديثات تلقائياً
  freesoundKey: '',     // مفتاح API لإيفكتات Freesound
  jamendoKey: '',       // Client ID لأغاني Jamendo الكاملة
  youtubeKey: '',       // مفتاح YouTube Data API (بحث)
  zoom: 1,              // مضاعف حجم الواجهة فوق التكيّف التلقائي
  // ---- بيانات داخلية (تتبّع الإصدارات) ----
  firstRunAt: 0,        // أول تشغيل على هذا الجهاز
  lastSeenVersion: '',  // آخر إصدار شغّلناه
  prevVersion: '',      // الإصدار اللي قبل الحالي
  updatedAt: 0,         // وقت آخر تحديث/تثبيت على هذا الجهاز
  installs: []          // سجل: [{version, at}]
};

let cache = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

function load() {
  let j = {};
  try { j = JSON.parse(fs.readFileSync(file(), 'utf8').replace(/^\uFEFF/, '')); } catch (e) {}
  cache = Object.assign({}, DEFAULTS, j && typeof j === 'object' ? j : {});
  if (!Array.isArray(cache.installs)) cache.installs = [];
  return cache;
}
function save() {
  try {
    const f = file(), tmp = f + '.tmp';
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  } catch (e) { /* ما نوقف التطبيق لو فشل الحفظ */ }
}
function get() { return cache || load(); }

// تغيير من الواجهة: فقط المفاتيح المسموحة وبأنواعها
function setUser(patch) {
  const s = get();
  for (const k of Object.keys(patch || {})) {
    if (!(k in USER_KEYS) || typeof patch[k] !== USER_KEYS[k]) continue;
    s[k] = k === 'zoom' ? Math.min(1.6, Math.max(0.7, patch[k])) : (/Key$/.test(k) ? patch[k].trim().slice(0, 80) : patch[k]);
  }
  save();
  return s;
}
function setInternal(patch) { Object.assign(get(), patch); save(); return cache; }
function resetUser() {
  const s = get();
  for (const k of Object.keys(USER_KEYS)) s[k] = DEFAULTS[k];
  save();
  return s;
}

// نسجّل الإصدار الحالي: لو اختلف عن آخر مرة = تم تحديث
function trackVersion(version) {
  const s = get(), now = Date.now();
  if (!s.firstRunAt) s.firstRunAt = now;
  if (s.lastSeenVersion !== version) {
    if (s.lastSeenVersion) s.prevVersion = s.lastSeenVersion;
    s.updatedAt = now;
    s.lastSeenVersion = version;
    s.installs = [{ version, at: now }].concat(s.installs.filter(x => x.version !== version)).slice(0, 30);
    save();
  }
  return s;
}

module.exports = { get, setUser, setInternal, resetUser, trackVersion, DEFAULTS };
