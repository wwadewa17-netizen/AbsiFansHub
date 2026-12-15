# README_FOR_CLAUDE — اقرأ هذا الملف أولًا

مشروع **Absi Fans Hub**: برنامج سطح مكتب Electron (محرر فيديو + تحميل بثوث كيك). المالك يرسل ZIP ويطلب تعديلًا.

## نظام التحديث (نوع واحد فقط) — منقول كما هو من AxForge
- كل تعديل — كود، تصميم، نصوص، ملفات — هو **إصدار جديد (فيرجن)**.
- عند المستخدم: `app/main/updater.js` يقرأ `app/package.json` من GitHub (فرع `main`) ويقارن `version`. التثبيت تلقائي: المشغّل (`AbsiFansHub.exe --update`، من `setup/Setup.cs`) يحمّل الملفات الجديدة إلى مجلد التثبيت ويفتح البرنامج من جديد.
- لا يوجد أي نظام إحصائيات أو تتبّع. **لا تضف أيًّا منهما** إلا بطلب صريح من المالك.

## خطوات كل تعديل
1. اقرأ `version` الحالي في `app/package.json` وارفعه: عادي = **+0.1** (`1.0` → `1.1`)، تغيير ضخم = رقم رئيسي (`2.0`).
2. حدّث في `app/package.json`: `version`، `releaseDate` (تاريخ اليوم `YYYY-MM-DD`)، و`notes` بـ `ar` و`en` (أول سطر «الإصدار X» ثم نقاط قصيرة).
3. أضف قسم الإصدار أعلى `CHANGELOG.md`.
4. شغّل الاختبارات (تحت). إن لم تتوفر أداة، قل ذلك صراحة.
5. سمِّ الملف المسلَّم: **`AbsiFansHub-<version>.zip`** مثال `AbsiFansHub-1.1.zip`.
6. اذكر في ردك: «شغّل `AbsiFansHub.cmd` واختر **2**».

`AbsiFansHub.cmd` ← 2: يقترح الرقم، يكتب التاريخ، يبني `AbsiFansHub-Setup.exe`، ويجهّز `GitHub_Upload` للرفع إلى GitHub.

## هيكل المشروع
- `app/main/` — `main.js` النافذة وIPC · `kick.js` بث عبسي · `settings.js` إعدادات المستخدم · `updater.js` فحص التحديث (GitHub)
- `app/preload/preload.js` — الجسر بين الواجهة والبرنامج
- `app/renderer/index.html` — الواجهة كاملة (+ `assets/` `fonts/` `vendor/hls.min.js` `logo.png`)
- `app/package.json` — الإصدار وملاحظاته (هذا الملف هو اللي يقرأه GitHub للتحديث)
- `setup/` + `tools.ps1` + `AbsiFansHub.cmd` — نظام البناء والنشر (لا تعدّله إلا بطلب صريح)
- أي ملف جديد يحتاجه البرنامج وقت التشغيل لازم يكون داخل `app/`.

## الاختبارات
```
node --check app/main/*.js app/preload/preload.js
```
وسكربت الواجهة داخل `app/renderer/index.html` لازم يمرّ على `node --check` بعد استخراجه.

## قواعد عامة
- ZIP التسليم بنفس البنية (مجلد `AbsiFansHub/` في الجذر) **بدون** `release/` و`downloads/` و`GitHub_Upload*/` و`node_modules/`.
- لا تغيّر اسم المستودع (`Cfg.Repo` في `setup/Setup.cs` و`GH_REPO` في `app/main/updater.js`) إلا بطلب صريح. المربوط الآن: `wwadewa17-netizen/AbsiFansHub`.
- `package.json` يُحفظ UTF-8 **بدون BOM**.
- اختصر الرد: ماذا غيّرت، اسم الملف، وأي أمر يشغّله المالك.
