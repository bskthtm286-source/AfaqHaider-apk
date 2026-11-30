/**
 * update-checker.js
 * فحص التحديثات الذاتي لتطبيق Capacitor (HTML/CSS/JS خام)
 * - بدون مكتبات خارجية
 * - يفشل بصمت عند أي مشكلة شبكة أو بيانات غير صالحة
 */
(function () {
  'use strict';

  /* ========================= الإعدادات ========================= */
  var CONFIG = {
    // يجب أن يطابق versionCode في android/app/build.gradle لكل إصدار.
    // يُستخدم كقيمة احتياطية إذا لم تتوفر إضافة @capacitor/app.
    CURRENT_VERSION_CODE: 999999,

        VERSION_URL: 'https://raw.githubusercontent.com/bskthtm286-source/AfaqHaider-apk/main/version.json',
    ALLOWED_APK_PREFIX: 'https://github.com/bskthtm286-source/AfaqHaider-apk/releases/download/',

    // لا يُقبل أي رابط تحميل خارج هذا المسار (حماية من التلاعب)

    REQUEST_TIMEOUT_MS: 10000,          // مهلة الاتصال
    START_DELAY_MS: 2000,               // تأخير الفحص بعد تحميل الصفحة
    SNOOZE_HOURS: 12,                   // مدة إخفاء النافذة بعد الضغط على "لاحقاً"
    RECHECK_MIN_INTERVAL_MS: 30 * 60 * 1000, // أقل فاصل بين فحصين عند العودة للتطبيق
    STORAGE_KEY: 'uc_snooze_v1',
    MODAL_ID: 'uc-update-modal',
    STYLE_ID: 'uc-update-style',
    DEBUG: false                        // فعّلها أثناء التطوير فقط
  };

  var isChecking = false;
  var lastCheckAt = 0;

  /* ========================= أدوات مساعدة ========================= */
  function log() {
    if (!CONFIG.DEBUG || !window.console) return;
    var args = Array.prototype.slice.call(arguments);
    args.unshift('[UpdateChecker]');
    console.log.apply(console, args);
  }

  function getPlugin(name) {
    try {
      var cap = window.Capacitor;
      return (cap && cap.Plugins && cap.Plugins[name]) || null;
    } catch (e) {
      return null;
    }
  }

  /** يقرأ versionCode الحقيقي من النظام إن أمكن، وإلا يستخدم القيمة الثابتة */
  function getCurrentVersionCode() {
    var appPlugin = getPlugin('App');
    if (appPlugin && typeof appPlugin.getInfo === 'function') {
      return appPlugin.getInfo().then(function (info) {
        var rawCode = (info && info.versionCode !== undefined)
          ? info.versionCode
          : (info && info.build);
        var code = parseInt(rawCode, 10);
        return isFinite(code) && code > 0 ? code : CONFIG.CURRENT_VERSION_CODE;
      }).catch(function () {
        return CONFIG.CURRENT_VERSION_CODE;
      });
    }
    return Promise.resolve(CONFIG.CURRENT_VERSION_CODE);
  }

  /* ========================= التحقق من البيانات ========================= */
  function isSafeApkUrl(url) {
    try {
      var u = new URL(url);
      return u.protocol === 'https:' && url.indexOf(CONFIG.ALLOWED_APK_PREFIX) === 0;
    } catch (e) {
      return false;
    }
  }

  function normalizeChangelog(value) {
    var items = [];
    if (typeof value === 'string') {
      items = value.split(/\r?\n/);
    } else if (Array.isArray(value)) {
      items = value;
    }
    return items
      .filter(function (x) { return typeof x === 'string' && x.trim() !== ''; })
      .map(function (x) { return x.trim().slice(0, 200); })
      .slice(0, 15);
  }

  /** يرجع كائناً نظيفاً أو null إذا كانت البيانات غير صالحة */
  function parseRemoteInfo(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    var code = raw.version_code;
    if (typeof code !== 'number' || !isFinite(code) || Math.floor(code) !== code || code < 1) return null;

    var name = typeof raw.version_name === 'string' ? raw.version_name.trim() : '';
    if (!name || name.length > 40) return null;

    var apkUrl = typeof raw.apk_url === 'string' ? raw.apk_url.trim() : '';
    if (!isSafeApkUrl(apkUrl)) return null;

    var force = false;
    if (raw.force_update !== undefined) {
      if (typeof raw.force_update !== 'boolean') return null;
      force = raw.force_update;
    }

    return {
      versionCode: code,
      versionName: name,
      apkUrl: apkUrl,
      forceUpdate: force,
      changelog: normalizeChangelog(raw.changelog)
    };
  }

  /* ========================= جلب version.json ========================= */
  function fetchRemoteInfo() {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, CONFIG.REQUEST_TIMEOUT_MS);

    // معامل زمني لكسر كاش CDN + cache:'no-store' لكسر كاش المتصفح.
    // لا نضيف أي Headers مخصصة حتى لا يحدث طلب Preflight (CORS).
    var url = CONFIG.VERSION_URL + '?t=' + Date.now();
    var options = { method: 'GET', cache: 'no-store' };
    if (controller) options.signal = controller.signal;

    return fetch(url, options)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        clearTimeout(timer);
        return parseRemoteInfo(json);
      })
      .catch(function (err) {
        clearTimeout(timer);
        log('fetch failed:', err);
        return null;
      });
  }

  /* ========================= تأجيل "لاحقاً" ========================= */
  function isSnoozed(versionCode) {
    try {
      var saved = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEY) || 'null');
      if (!saved || saved.code !== versionCode) return false;
      return Date.now() < saved.until;
    } catch (e) {
      return false;
    }
  }

  function snooze(versionCode) {
    try {
      localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify({
        code: versionCode,
        until: Date.now() + CONFIG.SNOOZE_HOURS * 3600 * 1000
      }));
    } catch (e) { /* تجاهل */ }
  }

  /* ========================= التنسيقات ========================= */
  function injectStyles() {
    if (document.getElementById(CONFIG.STYLE_ID)) return;

    var css = [
      '#uc-update-modal{--uc-bg:#ffffff;--uc-text:#1f2937;--uc-muted:#6b7280;--uc-border:#e5e7eb;--uc-primary:#2563eb;--uc-primary-text:#ffffff;--uc-secondary-bg:#f3f4f6;--uc-overlay:rgba(0,0,0,.55);}',
      '@media (prefers-color-scheme: dark){#uc-update-modal{--uc-bg:#1f2937;--uc-text:#f9fafb;--uc-muted:#9ca3af;--uc-border:#374151;--uc-primary:#3b82f6;--uc-secondary-bg:#374151;--uc-overlay:rgba(0,0,0,.7);}}',
      'html.dark #uc-update-modal,body.dark #uc-update-modal,[data-theme="dark"] #uc-update-modal{--uc-bg:#1f2937;--uc-text:#f9fafb;--uc-muted:#9ca3af;--uc-border:#374151;--uc-primary:#3b82f6;--uc-secondary-bg:#374151;--uc-overlay:rgba(0,0,0,.7);}',
      '#uc-update-modal{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--uc-overlay);direction:rtl;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;}',
      '#uc-update-modal *{box-sizing:border-box;}',
      '#uc-update-modal .uc-card{width:100%;max-width:420px;max-height:85vh;display:flex;flex-direction:column;background:var(--uc-bg);color:var(--uc-text);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.35);overflow:hidden;text-align:right;}',
      '#uc-update-modal .uc-head{padding:20px 20px 12px;border-bottom:1px solid var(--uc-border);}',
      '#uc-update-modal .uc-title{margin:0 0 6px;font-size:18px;font-weight:700;}',
      '#uc-update-modal .uc-version{margin:0;font-size:14px;color:var(--uc-muted);}',
      '#uc-update-modal .uc-body{padding:14px 20px;overflow-y:auto;-webkit-overflow-scrolling:touch;}',
      '#uc-update-modal .uc-sub{margin:0 0 8px;font-size:14px;font-weight:600;}',
      '#uc-update-modal .uc-list{margin:0;padding:0 18px 0 0;font-size:14px;line-height:1.8;}',
      '#uc-update-modal .uc-force{margin:12px 0 0;font-size:13px;color:#dc2626;font-weight:600;}',
      '#uc-update-modal .uc-actions{display:flex;gap:10px;padding:14px 20px 18px;border-top:1px solid var(--uc-border);}',
      '#uc-update-modal .uc-btn{flex:1;min-height:44px;border:0;border-radius:10px;font-size:15px;font-weight:600;font-family:inherit;cursor:pointer;}',
      '#uc-update-modal .uc-btn:disabled{opacity:.6;cursor:default;}',
      '#uc-update-modal .uc-btn-primary{background:var(--uc-primary);color:var(--uc-primary-text);}',
      '#uc-update-modal .uc-btn-secondary{background:var(--uc-secondary-bg);color:var(--uc-text);}'
    ].join('\n');

    var style = document.createElement('style');
    style.id = CONFIG.STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ========================= فتح رابط التحميل ========================= */
  function openDownload(url) {
    if (!isSafeApkUrl(url)) return;

    // 1) @capacitor/browser
    var browser = getPlugin('Browser');
    if (browser && typeof browser.open === 'function') {
      try {
        Promise.resolve(browser.open({ url: url })).catch(function () { fallbackOpen(url); });
        return;
      } catch (e) { /* ننتقل للبديل */ }
    }

    // 2) @capacitor/app-launcher
    var launcher = getPlugin('AppLauncher');
    if (launcher && typeof launcher.openUrl === 'function') {
      try {
        Promise.resolve(launcher.openUrl({ url: url })).catch(function () { fallbackOpen(url); });
        return;
      } catch (e) { /* ننتقل للبديل */ }
    }

    fallbackOpen(url);
  }

  function fallbackOpen(url) {
    try {
      var w = window.open(url, '_system');
      if (!w) window.location.href = url;
    } catch (e) {
      window.location.href = url;
    }
  }

  /* ========================= النافذة المنبثقة ========================= */
  function closeModal() {
    var el = document.getElementById(CONFIG.MODAL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    document.removeEventListener('keydown', onKeyDown, true);
  }

  function onKeyDown(e) {
    // منع إغلاق النافذة الإجبارية بزر Escape
    var modal = document.getElementById(CONFIG.MODAL_ID);
    if (modal && modal.getAttribute('data-force') === '1' && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text; // textContent فقط: حماية من XSS
    return node;
  }

  function showUpdateModal(info) {
    // منع تكرار النوافذ
    if (document.getElementById(CONFIG.MODAL_ID)) return;

    injectStyles();

    var overlay = el('div');
    overlay.id = CONFIG.MODAL_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'uc-title');
    overlay.setAttribute('data-force', info.forceUpdate ? '1' : '0');

    var card = el('div', 'uc-card');

    var head = el('div', 'uc-head');
    var title = el('h2', 'uc-title', 'يتوفر تحديث جديد');
    title.id = 'uc-title';
    head.appendChild(title);
    head.appendChild(el('p', 'uc-version', 'الإصدار الجديد: ' + info.versionName));

    var body = el('div', 'uc-body');
    if (info.changelog.length > 0) {
      body.appendChild(el('p', 'uc-sub', 'ما الجديد:'));
      var list = el('ul', 'uc-list');
      info.changelog.forEach(function (line) {
        list.appendChild(el('li', '', line));
      });
      body.appendChild(list);
    } else {
      body.appendChild(el('p', 'uc-sub', 'يتوفر إصدار جديد يحتوي على تحسينات وإصلاحات.'));
    }
    if (info.forceUpdate) {
      body.appendChild(el('p', 'uc-force', 'هذا التحديث إلزامي للاستمرار في استخدام التطبيق.'));
    }

    var actions = el('div', 'uc-actions');
    var updateBtn = el('button', 'uc-btn uc-btn-primary', 'تحديث الآن');
    updateBtn.type = 'button';
    actions.appendChild(updateBtn);

    updateBtn.addEventListener('click', function () {
      updateBtn.disabled = true;
      openDownload(info.apkUrl);
      setTimeout(function () { updateBtn.disabled = false; }, 2500);
      if (!info.forceUpdate) closeModal();
    });

    if (!info.forceUpdate) {
      var laterBtn = el('button', 'uc-btn uc-btn-secondary', 'لاحقاً');
      laterBtn.type = 'button';
      laterBtn.addEventListener('click', function () {
        snooze(info.versionCode);
        closeModal();
      });
      actions.appendChild(laterBtn);

      // الإغلاق بالنقر على الخلفية (للتحديث الاختياري فقط)
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) {
          snooze(info.versionCode);
          closeModal();
        }
      });
    }

    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    document.addEventListener('keydown', onKeyDown, true);
    updateBtn.focus();
  }

  /* ========================= المنطق الرئيسي ========================= */
  function checkForUpdate() {
    if (isChecking) return Promise.resolve();
    if (document.getElementById(CONFIG.MODAL_ID)) return Promise.resolve();

    isChecking = true;
    lastCheckAt = Date.now();

    return Promise.all([getCurrentVersionCode(), fetchRemoteInfo()])
      .then(function (results) {
        var currentCode = results[0];
        var remote = results[1];

        if (!remote) return;                           // فشل الشبكة أو بيانات غير صالحة: صمت تام
        if (remote.versionCode <= currentCode) return; // لا يوجد تحديث فعلي
        if (!remote.forceUpdate && isSnoozed(remote.versionCode)) return;

        showUpdateModal(remote);
      })
      .catch(function (err) {
        log('unexpected error:', err);
      })
      .then(function () {
        isChecking = false;
      });
  }

  function onVisibilityChange() {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastCheckAt < CONFIG.RECHECK_MIN_INTERVAL_MS) return;
    checkForUpdate();
  }

  function init() {
    setTimeout(checkForUpdate, CONFIG.START_DELAY_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // للاختبار اليدوي من وحدة التحكم: window.UpdateChecker.check()
  window.UpdateChecker = { check: checkForUpdate };
  window.checkForAppUpdate = function (forceManual) {
  if (forceManual) {
    try { localStorage.removeItem(CONFIG.STORAGE_KEY); } catch (e) {}
    lastCheckAt = 0;
  }
  return checkForUpdate();
};
})();
