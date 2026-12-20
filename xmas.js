/* Temporary Christmas theme for Hydrotech apps.
   Active 2026-12-21 00:00 through 2026-12-28 23:59 Malaysia time (UTC+8).
   ?xmas=1 forces on, ?xmas=0 forces off. No network calls. */
(function () {
  'use strict';

  var BANNER_KEY = 'iht_xmas_banner_dismissed';
  var THEME_COLOR_ON = '#B3202A';
  var THEME_COLOR_OFF = '#0f4c81';
  var FLAKE_COUNT = 18;

  function malaysiaNow(nowMs) {
    /* Shift the instant by +8h, then read UTC fields so the device zone is ignored. */
    return new Date((nowMs == null ? Date.now() : nowMs) + 8 * 60 * 60 * 1000);
  }

  function malaysiaYmd(nowMs) {
    var d = malaysiaNow(nowMs);
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return d.getUTCFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  function inChristmasWindow(nowMs) {
    var d = malaysiaNow(nowMs);
    if (d.getUTCFullYear() !== 2026 || d.getUTCMonth() !== 11) return false;
    var day = d.getUTCDate();
    /* 21 00:00 through 28 23:59 MYT is the whole of 21–28 December. */
    return day >= 21 && day <= 28;
  }

  function queryOverride() {
    try {
      var v = new URLSearchParams(location.search).get('xmas');
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (e) {}
    return null;
  }

  function themeEnabled() {
    var forced = queryOverride();
    if (forced !== null) return forced;
    return inChristmasWindow();
  }

  function setThemeColor(on) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', on ? THEME_COLOR_ON : THEME_COLOR_OFF);
  }

  function bannerDismissedToday() {
    try {
      return localStorage.getItem(BANNER_KEY) === malaysiaYmd();
    } catch (e) {
      return false;
    }
  }

  function dismissBanner() {
    try {
      localStorage.setItem(BANNER_KEY, malaysiaYmd());
    } catch (e) {}
    var banner = document.getElementById('xmas-banner');
    if (banner) banner.classList.remove('on');
  }

  function ensureBanner() {
    var banner = document.getElementById('xmas-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'xmas-banner';
      banner.setAttribute('role', 'status');
      banner.innerHTML = '<span>🎄 Merry Christmas from Ipoh Hydrotech</span>' +
        '<button type="button" aria-label="Dismiss Christmas banner">×</button>';
      banner.querySelector('button').addEventListener('click', dismissBanner);
      var header = document.querySelector('header');
      if (header && header.parentNode) header.parentNode.insertBefore(banner, header.nextSibling);
      else document.body.insertBefore(banner, document.body.firstChild);
    }
    if (bannerDismissedToday()) banner.classList.remove('on');
    else banner.classList.add('on');
  }

  function prefersReducedMotion() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      return false;
    }
  }

  function ensureSnow() {
    var layer = document.getElementById('xmas-snow');
    if (prefersReducedMotion()) {
      if (layer) {
        layer.classList.remove('on');
        layer.innerHTML = '';
      }
      return;
    }
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'xmas-snow';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    if (!layer.childNodes.length) {
      for (var i = 0; i < FLAKE_COUNT; i++) {
        var flake = document.createElement('span');
        flake.className = 'xmas-flake';
        flake.textContent = '❄';
        flake.style.left = (Math.random() * 100) + '%';
        flake.style.fontSize = (10 + Math.random() * 10) + 'px';
        flake.style.opacity = String(0.35 + Math.random() * 0.45);
        flake.style.animationDuration = (8 + Math.random() * 10) + 's';
        flake.style.animationDelay = (-Math.random() * 12) + 's';
        flake.style.setProperty('--drift', ((Math.random() * 40) - 20) + 'px');
        layer.appendChild(flake);
      }
    }
    layer.classList.add('on');
  }

  function applyTheme() {
    var on = themeEnabled();
    document.documentElement.classList.toggle('xmas', on);
    setThemeColor(on);
    if (!on) {
      var banner = document.getElementById('xmas-banner');
      var snow = document.getElementById('xmas-snow');
      if (banner) banner.classList.remove('on');
      if (snow) snow.classList.remove('on');
      return;
    }
    ensureBanner();
    ensureSnow();
  }

  /* Apply the class as soon as this file runs so the header does not flash. */
  if (themeEnabled()) document.documentElement.classList.add('xmas');

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyTheme);
  } else {
    applyTheme();
  }
})();
