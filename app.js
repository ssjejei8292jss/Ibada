/* Ибада — мини-приложение Telegram. Версия 1.
   Данные пользователя хранятся в облаке Telegram (CloudStorage), вне Telegram — в localStorage браузера. */
(function () {
  'use strict';

  /* ===== настройки проекта ===== */
  // Ссылка на мини-приложение для кнопки «Поделиться», например 'https://t.me/ibada_bot/app'. Пусто — кнопка скрыта.
  const SHARE_LINK = '';
  const QURAN_API = 'https://api.alquran.cloud/v1';
  const GEO_API = 'https://geocoding-api.open-meteo.com/v1/search';

  const D = window.IBADA_DATA;
  const tg = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData !== undefined ? window.Telegram.WebApp : null;
  const inTelegram = !!(tg && tg.initData);
  const ver = (v) => !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast(v));

  /* ===== утилиты ===== */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const plural = (n, one, few, many) => { const a = Math.abs(n) % 10, b = Math.abs(n) % 100; if (a === 1 && b !== 11) return one; if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few; return many; };
  const times = (n) => n + ' ' + plural(n, 'раз', 'раза', 'раз');
  const pct = (v) => (v === null || v === undefined || isNaN(v) ? '—' : Math.round(v * 100) + '%');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /* Вибрация. В Telegram — HapticFeedback (iPhone и Android). Вне Telegram: Android — navigator.vibrate,
     iPhone (iOS 18+) — щелчок скрытого системного переключателя, который iOS сопровождает тактильным откликом. */
  const tgHaptic = () => !!(tg && tg.HapticFeedback && ver('6.1'));
  const hapticAvailable = () => tgHaptic() || !!navigator.vibrate || /iP(hone|ad|od)/.test(navigator.userAgent);
  let hapticFired = false, iosSwitch = null;
  function iosTick() {
    try {
      if (!iosSwitch) { iosSwitch = document.createElement('label'); iosSwitch.setAttribute('aria-hidden', 'true'); iosSwitch.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none'; const inp = document.createElement('input'); inp.type = 'checkbox'; inp.setAttribute('switch', ''); inp.tabIndex = -1; iosSwitch.appendChild(inp); document.body.appendChild(iosSwitch); }
      iosSwitch.click();
    } catch (e) {}
  }
  const VIB_MS = { light: 8, soft: 8, medium: 14, rigid: 14, heavy: 22, success: [12, 60, 18], warning: [18, 80, 18], error: [25, 60, 25, 60, 25] };
  const haptic = (type, style) => {
    hapticFired = true;
    if (S.set.vib === false) return;
    try {
      if (tgHaptic()) { if (type === 'impact') tg.HapticFeedback.impactOccurred(style || 'light'); else if (type === 'select') tg.HapticFeedback.selectionChanged(); else tg.HapticFeedback.notificationOccurred(style || 'success'); return; }
      if (navigator.vibrate) { navigator.vibrate(VIB_MS[type === 'select' ? 'light' : (style || 'light')] || 10); return; }
      if (/iP(hone|ad|od)/.test(navigator.userAgent)) { iosTick(); if (type === 'notify') setTimeout(iosTick, 90); }
    } catch (e) {}
  };
  // Тасбих: каждое касание — выбранная сила, каждые 33 — двойной сильный толчок, 100 — сигнал успеха.
  function tasbihHaptic(c) {
    const st = S.set.vibT || 'medium';
    if (c > 0 && c % 100 === 0) haptic('notify', 'success');
    else if (c > 0 && c % 33 === 0) { haptic('impact', 'heavy'); setTimeout(() => haptic('impact', 'heavy'), 110); }
    else haptic('impact', st);
  }
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const WD_FULL = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
  const WD_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

  /* ===== состояние ===== */
  const DEFAULT_SET = { level: '', lat: null, lng: null, city: '', tz: '', method: 'MuslimWorldLeague', madhab: 'Shafi', hijriAdj: 0, theme: 'auto', qadaBase: 0, fastBase: 0, detailed: true, qlast: null, qmarks: [],
    syncUrl: '', lastSync: 0, pending: [],
    tadj: {}, iq: {}, vib: true, vibT: 'medium', sky: 'live',
    remind: { before: true, offset: 15, target: 'adhan', unmarked: true, azkar: true, fast: true, summary: true, summaryTime: '21:30' } };
  const S = {
    set: Object.assign({}, DEFAULT_SET),
    days: {},
    learn: { u: {}, xp: 0 },
    tab: 'home', viewKey: null,
    onbLevel: 'ihsan',
    zView: 'azkar', zSel: 0, azTab: null, duaOpen: -1, duaQ: '', run: null, blind: false, hs: null,
    quran: { view: 'surahs', reader: null, meta: null },
    prog: { period: 'week', bar: null, day: null },
    sheet: null, city: { q: '', results: [], loading: false, error: '' },
    heading: null, compassOn: false, qiblaAligned: false,
    toast: '', loaded: false,
    gam: { seen: {}, goal: null, goals: [], qadaMade: 0, qw: {}, init: 0, chron: '' },
    read: null,
    qg: { u: 0, g: [] }, hz: { u: 0, s: {}, rv: null }
  };

  /* ===== даты ===== */
  function tzNowParts(date) {
    const tz = S.set.tz || undefined;
    try {
      const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date || new Date());
      const o = {}; p.forEach((x) => { o[x.type] = x.value; });
      return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24 };
    } catch (e) { const d = date || new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours() }; }
  }
  const keyOf = (y, m, d) => '' + y + pad(m) + pad(d);
  // календарная дата в поясе пользователя
  const calendarKey = () => { const p = tzNowParts(); return keyOf(p.y, p.m, p.d); };
  // день поклонения (v2.4.2): длится до Фаджра. Ночь — Иша, витр, тахаджуд, азкары перед сном — принадлежит дню,
  // после Иши которого она наступила; новый день открывается с Фаджром. Без города — до 4:00.
  const todayKey = () => {
    const k = calendarKey();
    if (S.set.lat == null || typeof adhan === 'undefined') return tzNowParts().h < 4 ? addDays(k, -1) : k;
    const T = prayerTimes(k);
    return T && new Date() < T.fajr ? addDays(k, -1) : k;
  };
  const parseKey = (k) => ({ y: +k.slice(0, 4), m: +k.slice(4, 6), d: +k.slice(6, 8) });
  const dateOfKey = (k) => { const p = parseKey(k); return new Date(p.y, p.m - 1, p.d, 12); };
  const addDays = (k, n) => { const d = dateOfKey(k); d.setDate(d.getDate() + n); return keyOf(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const weekday = (k) => dateOfKey(k).getDay();
  const WD_ACC = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
  const isFriday = (k) => weekday(k) === 5;
  const fmtDate = (k) => { const p = parseKey(k); return p.d + ' ' + MONTHS_GEN[p.m - 1]; };
  const fmtTime = (date) => { if (!date) return '—'; try { return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: S.set.tz || undefined }).format(date); } catch (e) { return pad(date.getHours()) + ':' + pad(date.getMinutes()); } };
  const viewKey = () => S.viewKey || todayKey();

  /* ===== хиджра ===== */
  function hijriTabular(date) {
    const jd = Math.floor(date.getTime() / 864e5 + 2440587.5);
    const l0 = jd - 1948440 + 10632, n = Math.floor((l0 - 1) / 10631), l1 = l0 - 10631 * n + 354;
    const j = Math.floor((10985 - l1) / 5316) * Math.floor((50 * l1) / 17719) + Math.floor(l1 / 5670) * Math.floor((43 * l1) / 15238);
    const l2 = l1 - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
    const m = Math.floor((24 * l2) / 709), d = l2 - Math.floor((709 * m) / 24), y = 30 * n + j - 30;
    return { d, m, y };
  }
  let umalquraOk = null;
  function hijri(k) {
    const date = dateOfKey(k);
    date.setDate(date.getDate() + (S.set.hijriAdj || 0));
    if (umalquraOk !== false) {
      try {
        const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(date);
        const o = {}; parts.forEach((p) => { o[p.type] = p.value; });
        const r = { d: parseInt(o.day, 10), m: parseInt(o.month, 10), y: parseInt(o.year || o.relatedYear, 10) };
        if (r.d && r.m && r.y && r.y > 1300) { umalquraOk = true; return r; }
        umalquraOk = false;
      } catch (e) { umalquraOk = false; }
    }
    return hijriTabular(date);
  }
  const hijriText = (k) => { const h = hijri(k); return h.d + ' ' + D.HIJRI_MONTHS[h.m - 1] + ' ' + h.y; };
  const hijriShort = (k) => { const h = hijri(k); return h.d + ' ' + D.HIJRI_MONTHS[h.m - 1]; };
  function fastingInfo(k) {
    const h = hijri(k), wd = weekday(k);
    if ((h.m === 10 && h.d === 1) || (h.m === 12 && h.d >= 10 && h.d <= 13)) return { kind: 'forbidden', text: 'Ид: пост запрещён' };
    if (h.m === 9) return { kind: 'ramadan', text: 'Рамадан: обязательный пост' };
    if (h.m === 12 && h.d === 9) return { kind: 'rec', text: 'День Арафа' };
    if (h.m === 1 && (h.d === 9 || h.d === 10)) return { kind: 'rec', text: h.d === 10 ? 'Ашура' : 'Тасуа, накануне Ашуры' };
    if (h.d >= 13 && h.d <= 15) return { kind: 'rec', text: 'Белый день' };
    if (wd === 1 || wd === 4) return { kind: 'rec', text: wd === 1 ? 'Понедельник' : 'Четверг' };
    return null;
  }
  function nextFasting(fromKey) {
    for (let i = 1; i <= 40; i++) { const k = addDays(fromKey, i); const f = fastingInfo(k); if (f && f.kind !== 'forbidden') return { key: k, info: f }; }
    return null;
  }

  /* ===== время намазов ===== */
  const PRAYERS = [
    { id: 'fajr', name: 'Фаджр', rak: '2 ракаата' },
    { id: 'dhuhr', name: 'Зухр', rak: '4 ракаата' },
    { id: 'asr', name: 'Аср', rak: '4 ракаата' },
    { id: 'maghrib', name: 'Магриб', rak: '3 ракаата' },
    { id: 'isha', name: 'Иша', rak: '4 ракаата' }
  ];
  const METHODS = [
    ['MuslimWorldLeague', 'Всемирная исламская лига'], ['UmmAlQura', 'Умм аль-Кура, Мекка'], ['Dubai', 'Дубай'], ['Egyptian', 'Египет'],
    ['Karachi', 'Карачи'], ['Turkey', 'Турция (Диянет)'], ['Kuwait', 'Кувейт'], ['Qatar', 'Катар'], ['Singapore', 'Сингапур'],
    ['NorthAmerica', 'Северная Америка (ISNA)'], ['MoonsightingCommittee', 'Moonsighting Committee']
  ];
  const timesCache = {};
  function prayerTimes(k) {
    if (S.set.lat == null || typeof adhan === 'undefined') return null;
    const adj = S.set.tadj || {};
    const ck = k + '|' + S.set.lat + '|' + S.set.lng + '|' + S.set.method + '|' + S.set.madhab + '|' + JSON.stringify(adj);
    if (timesCache[ck]) return timesCache[ck];
    try {
      const coords = new adhan.Coordinates(S.set.lat, S.set.lng);
      const params = (adhan.CalculationMethod[S.set.method] || adhan.CalculationMethod.MuslimWorldLeague)();
      params.madhab = S.set.madhab === 'Hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
      params.adjustments = { fajr: +adj.fajr || 0, sunrise: +adj.sunrise || 0, dhuhr: +adj.dhuhr || 0, asr: +adj.asr || 0, maghrib: +adj.maghrib || 0, isha: +adj.isha || 0 };
      if (Math.abs(S.set.lat) > 48 && adhan.HighLatitudeRule && adhan.HighLatitudeRule.recommended) params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
      const t = new adhan.PrayerTimes(coords, dateOfKey(k), params);
      const r = { fajr: t.fajr, sunrise: t.sunrise, dhuhr: t.dhuhr, asr: t.asr, maghrib: t.maghrib, isha: t.isha };
      timesCache[ck] = r;
      return r;
    } catch (e) { return null; }
  }
  // Икама: число — минут после азана, строка «ЧЧ:ММ» — фиксированное время. Для Зухра в пятницу берётся настройка «juma», если задана.
  function iqamaRule(k, id) { const Q = S.set.iq || {}; if (id === 'dhuhr' && isFriday(k) && Q.juma != null && Q.juma !== '') return Q.juma; return Q[id]; }
  function iqamaTime(k, id, T) {
    const r = iqamaRule(k, id); T = T || prayerTimes(k);
    if (r == null || r === '' || !T || !T[id]) return null;
    if (typeof r === 'number') return new Date(+T[id] + r * 60000);
    if (/^\d{1,2}:\d{2}$/.test(r)) { const d = new Date(localTimeMs(k, r)); return d < T[id] ? T[id] : d; }
    return null;
  }
  function timeLine(k, pr, T) {
    if (!T) return pr.rak;
    const iq = iqamaTime(k, pr.id, T);
    return fmtTime(T[pr.id]) + (iq ? ' · икама ' + fmtTime(iq) : ' · ' + pr.rak);
  }
  const hasIqama = () => Object.keys(S.set.iq || {}).some((x) => S.set.iq[x] != null && S.set.iq[x] !== '');
  function qiblaBearing() { try { return adhan.Qibla(new adhan.Coordinates(S.set.lat, S.set.lng)); } catch (e) { return null; } }
  function untilText(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 1) return 'меньше минуты';
    const h = Math.floor(m / 60), mm = m % 60;
    if (!h) return mm + ' мин';
    return h + ' ч' + (mm ? ' ' + mm + ' мин' : '');
  }
  function skyState() {
    const k = todayKey(), T = prayerTimes(k);
    if (!T) return null;
    const now = new Date();
    let current = null, phase;
    if (now < T.fajr) { current = 'isha'; phase = 'night'; }
    else if (now < T.sunrise) { current = 'fajr'; phase = 'dawn'; }
    else if (now < T.dhuhr) { current = null; phase = 'morning'; }
    else if (now < T.asr) { current = 'dhuhr'; phase = 'day'; }
    else if (now < T.maghrib) { current = 'asr'; phase = 'asr'; }
    else if (now < T.isha) { current = 'maghrib'; phase = 'sunset'; }
    else { current = 'isha'; phase = 'night'; }
    let next = PRAYERS.find((p) => T[p.id] > now), nextTime;
    if (next) nextTime = T[next.id];
    else { next = PRAYERS[0]; const T2 = prayerTimes(addDays(k, 1)); nextTime = T2 ? T2.fajr : null; }
    const span = T.maghrib - T.fajr;
    const frac = (d) => clamp((d - T.fajr) / span, 0, 1);
    return { T, now, current, phase, next, nextTime, sun: frac(now), fr: { fajr: 0, dhuhr: frac(T.dhuhr), asr: frac(T.asr), maghrib: 1 } };
  }
  /* ===== день: модель и кодирование ===== */
  const SUNNA_KEYS = ['fajrSunna', 'fajrAzkar', 'duha', 'dhuhrBefore', 'dhuhrAfter', 'dhuhrAzkar', 'asrAzkar', 'maghribAfter', 'maghribAzkar', 'ishaAfter', 'ishaAzkar', 'witr', 'sadaqa', 'kahf', 'ghusl'];
  const PER_PRAYER = {
    fajr: [['fajrSunna', 'Сунна до · 2'], ['fajrAzkar', 'Азкары']],
    dhuhr: [['dhuhrBefore', 'Сунна до · 4'], ['dhuhrAfter', 'После · 2'], ['dhuhrAzkar', 'Азкары']],
    asr: [['asrAzkar', 'Азкары']],
    maghrib: [['maghribAfter', 'После · 2'], ['maghribAzkar', 'Азкары']],
    isha: [['ishaAfter', 'После · 2'], ['ishaAzkar', 'Азкары']]
  };
  const PER_PRAYER_KEYS = [].concat.apply([], Object.keys(PER_PRAYER).map((p) => PER_PRAYER[p].map((x) => x[0])));
  const F_CODE = { mosque: 'm', jamaat: 'j', juma: 'u', done: 'd', qada: 'q', missed: 'x' };
  const F_DECODE = { m: 'mosque', j: 'jamaat', u: 'juma', d: 'done', q: 'qada', x: 'missed' };
  const P_CODE = { fast: 'f', qada: 'q', missed: 'x' };
  const P_DECODE = { f: 'fast', q: 'qada', x: 'missed' };
  const W = { mosque: 1.5, jamaat: 1.2, juma: 1.5, done: 1, qada: 0.5, missed: 0 };
  const ON_TIME = { mosque: 1, jamaat: 1, juma: 1, done: 1 };
  const LBL = { mosque: 'В мечети', jamaat: 'Джамаатом', juma: 'Джума', done: 'Совершил', qada: 'Каза', missed: 'Пропущен' };

  const blankDay = () => ({ t: 'n', f: {}, s: {}, q: 0, w: 0, am: [], ae: [], z: [], p: '', sl: [], ay: 0 });
  function encodeDay(d) {
    const f = PRAYERS.map((p) => F_CODE[d.f[p.id]] || '-').join('');
    const s = SUNNA_KEYS.map((k) => (d.s[k] ? '1' : '0')).join('');
    const out = [d.t + f + s, d.q || 0, d.w || 0, (d.am || []).join('.'), (d.ae || []).join('.'), (d.z || []).join('.'), P_CODE[d.p] || '', d.u ? Math.round(d.u / 1000).toString(36) : '', (d.sl || []).some(Boolean) ? d.sl.join('.') : ''].join('|').replace(/\|$/, '');
    if (!d.mn && !d.ay) return out;
    const parts = out.split('|'); while (parts.length < 9) parts.push('');
    parts.push(d.mn ? 'm' : ''); // минимальный день (v2.4)
    if (d.ay) parts.push(String(d.ay)); // прочитано аятов за день (v3.2)
    return parts.join('|');
  }
  function decodeDay(str) {
    const d = blankDay();
    try {
      const parts = String(str).split('|');
      const head = parts[0] || '';
      d.t = head[0] || 'n';
      PRAYERS.forEach((p, i) => { const c = head[1 + i]; if (F_DECODE[c]) d.f[p.id] = F_DECODE[c]; });
      SUNNA_KEYS.forEach((k, i) => { if (head[6 + i] === '1') d.s[k] = 1; });
      d.q = +parts[1] || 0; d.w = +parts[2] || 0;
      const nums = (s) => (s ? s.split('.').map((x) => +x || 0) : []);
      d.am = nums(parts[3]); d.ae = nums(parts[4]); d.z = nums(parts[5]);
      d.p = P_DECODE[parts[6]] || '';
      d.u = parts[7] ? (parseInt(parts[7], 36) || 0) * 1000 : 0; // когда день последний раз меняли (для слияния между устройствами)
      d.sl = nums(parts[8]); // азкары перед сном (v14)
      if (parts[9] === 'm') d.mn = 1; // минимальный день (v2.4)
      d.ay = +parts[10] || 0; // прочитано аятов (v3.2)
    } catch (e) {}
    return d;
  }
  const isEmptyDay = (d) => !d || (!d.mn && !Object.keys(d.f).length && !Object.keys(d.s).length && !d.q && !d.w && !(d.am || []).some(Boolean) && !(d.ae || []).some(Boolean) && !(d.z || []).some(Boolean) && !(d.sl || []).some(Boolean) && !d.ay && !d.p && d.t === 'n');
  const halfKey = (k) => 'h_' + k.slice(0, 6) + '_' + (+k.slice(6, 8) <= 15 ? '1' : '2');
  const getDay = (k) => S.days[k] || blankDay();
  const ensureDay = (k) => { if (!S.days[k]) S.days[k] = blankDay(); return S.days[k]; };

  /* ===== план и баллы ===== */
  // что входит в план этого дня (1 — в плане); цель тахаджуда — 2 ракаата, дуа после омовения — 5 раз
  function planFor(k) {
    const p = {}, dp = dayPlan(k);
    SUNNA_KEYS.forEach((x) => { p[x] = dp.inPlan[x] ? 1 : 0; });
    p.qiyam = dp.inPlan.qiyam ? 2 : 0; p.wudu = dp.inPlan.wudu ? 5 : 0;
    return p;
  }
  const azDone = (d, which) => D.AZKAR[which].every((a, i) => ((which === 'morning' ? d.am : d.ae)[i] || 0) >= a.n);
  function scores(k) {
    const d = S.days[k];
    if (!d || isEmptyDay(d)) return null;
    const lvl = S.set.level || 'ihsan';
    const fard = PRAYERS.reduce((a, p) => a + (W[d.f[p.id]] || 0), 0) / 5;
    const plan = planFor(k);
    const keys = Object.keys(plan).filter((x) => plan[x] > 0);
    const val = (x) => (x === 'qiyam' ? d.q : x === 'wudu' ? d.w : (d.s[x] ? 1 : 0));
    const sunna = keys.length ? keys.reduce((a, x) => a + Math.min(val(x) / plan[x], 1), 0) / keys.length : null;
    const azkar = lvl === 'start' ? null : ((azDone(d, 'morning') ? 1 : 0) + (azDone(d, 'evening') ? 1 : 0)) / 2;
    const zikr = lvl === 'start' ? null : D.ZIKRS.slice(0, 8).reduce((a, z, i) => a + Math.min((d.z[i] || 0) / 100, 1), 0) / 8;
    const parts = [[fard, 0.5], [sunna, 0.2], [azkar, 0.15], [zikr, 0.15]].filter((x) => x[0] !== null);
    const ws = parts.reduce((a, x) => a + x[1], 0);
    const plan2 = dayPlan(k);
    // v3.0: итог дня — состояние (не начат, начат, сохранён, по плану); overall — его ступень от 0 до 1 для средних
    return { fard, sunna, azkar, zikr, overall: { none: 0, started: 1 / 3, saved: 2 / 3, plan: 1 }[plan2.state], plan: plan2 };
  }
  const fardDoneCount = (d) => PRAYERS.filter((p) => d.f[p.id] && d.f[p.id] !== 'missed').length;
  // v3.5: «Постоянство» — дни подряд со всеми пятью фардами (дни без намаза пропускаются, не прерывая);
  // «по плану» — дни подряд по плану, до двух передышек в неделю (только для целей, не для фардов)
  let runMemo = null;
  function runs() {
    const t = todayKey(), key = dataVer + '|' + t + '|' + JSON.stringify(excR()) + '|' + JSON.stringify(S.set.plan || '') + '|' + JSON.stringify(S.set.zg || '');
    if (runMemo && runMemo.key === key) return runMemo.v;
    const first = firstMark(); const v = { fard: 0, plan: 0, best: 0, frz: 0, frzUsed: [], todayFard: false, todayPlan: false };
    if (first) {
      const dpT = dayPlan(t); v.todayFard = dpT.saved; v.todayPlan = dpT.complete;
      // пять фардов подряд
      let k = v.todayFard || isExc(t) ? t : addDays(t, -1);
      while (k >= first) { if (isExc(k)) { k = addDays(k, -1); continue; } if (S.days[k] && dayPlan(k).saved) { v.fard++; k = addDays(k, -1); } else break; }
      // по плану, с передышками
      const used = {}; k = v.todayPlan || isExc(t) ? t : addDays(t, -1);
      while (k >= first) {
        if (isExc(k)) { k = addDays(k, -1); continue; }
        const dp = S.days[k] ? dayPlan(k) : null;
        if (dp && dp.complete) { v.plan++; }
        else if (dp && dp.saved && (used[weekStart(k)] || 0) < 2) { used[weekStart(k)] = (used[weekStart(k)] || 0) + 1; v.frzUsed.push(k); }
        else break;
        k = addDays(k, -1);
      }
      v.frz = 2 - (used[weekStart(t)] || 0);
      // лучшая серия фардов
      let run = 0; for (let x = first; x <= t; x = addDays(x, 1)) { if (isExc(x)) continue; if (S.days[x] && dayPlan(x).saved) { run++; v.best = Math.max(v.best, run); } else if (x !== t) run = 0; }
    }
    runMemo = { key, v }; return v;
  }
  const dayWord = (n) => plural(n, 'день', 'дня', 'дней');
  function streak(test) {
    let k = todayKey(), n = 0;
    if (!test(getDay(k), k)) k = addDays(k, -1);
    for (let i = 0; i < 2000; i++) { if (S.days[k] && test(S.days[k], k)) { n++; k = addDays(k, -1); } else break; }
    return n;
  }
  // сунна при намазе для листа статуса (пусто на уровне «Начало» и в простом режиме)
  const APP_VERSION = '3.17.15';
  function prayerSunna(id, k) {
    if (!(S.set.detailed && S.set.level !== 'start')) return [];
    const d = getDay(k), dp = dayPlan(k);
    return (PER_PRAYER[id] || []).filter((x) => PIX[x[0]] && piApplies(PIX[x[0]], k, d)).map((x) => [x[0], x[1], !!(dp.inPlan[x[0]] || dp.inTrial[x[0]])]);
  }
  function qadaDebt() { let n = S.set.qadaBase || 0; Object.keys(S.days).forEach((k) => { const d = S.days[k]; PRAYERS.forEach((p) => { if (d.f[p.id] === 'missed') n++; }); }); return Math.max(0, n); }
  function fastDebt() { let n = S.set.fastBase || 0; Object.keys(S.days).forEach((k) => { const p = S.days[k].p; if (p === 'missed') n++; if (p === 'qada') n--; }); return Math.max(0, n); }

  /* ===== основа, привычки и нафиль (v3.0) =====
     Основа — пять фардов, она есть всегда. Привычки — то, что человек делает постоянно; они всегда перед глазами.
     Нафиль — любое другое доброе дело, его можно отметить из полного списка. Процентов нет: у дня есть состояние
     (не начат → начат → сохранён → по плану). Тексты хадисов до публичного запуска проверяет знающий человек (см. PLAN_HADITH.md). */
  const JM = { mosque: 1, jamaat: 1, juma: 1 };
  const PG = [ // группы редактора плана
    ['jm', 'Намаз в мечети или джамаатом', '«Намаз в джамаате превосходит намаз в одиночку на двадцать семь степеней»', 'аль-Бухари 645, Муслим 650'],
    ['ratib', 'Сунна-намазы (ратибат)', '«Кто совершает двенадцать ракаатов в течение дня и ночи, тому будет построен дом в Раю»', 'Муслим 728'],
    ['after', 'Азкары после намаза', '«Кто после каждого намаза скажет „Субханаллах“ 33 раза, „Альхамдулиллях“ 33 раза, „Аллаху акбар“ 33 раза и завершит сотню словами единобожия, тому простятся грехи, даже если их как пены морской»', 'Муслим 597'],
    ['azkar', 'Утро, вечер и сон', '', ''],
    ['night', 'Ночь', '', ''],
    ['day', 'В течение дня', '', ''],
    ['fri', 'Пятница', '', ''],
    ['fast', 'Желательный пост', '', '']
  ];
  const zTotal = (d) => (d.z || []).reduce((a, b) => a + (b || 0), 0);
  const readOn = (k) => !!(S.read && S.read.log && S.read.log[k] > 0);
  // b — коротко, для строки на главной; h и src — хадис для редактора плана
  const PI = [
    { id: 'jm_fajr', g: 'jm', t: 'Фаджр в мечети или джамаатом', pr: 'fajr', ok: (d) => !!JM[d.f.fajr], b: 'Словно простоял всю ночь · Муслим', h: '«Кто совершил Ишу в джамаате, тот словно простоял половину ночи, а кто совершил и Фаджр в джамаате, тот словно простоял всю ночь»', src: 'Муслим 656' },
    { id: 'jm_dhuhr', g: 'jm', t: 'Зухр в мечети или джамаатом', pr: 'dhuhr', ok: (d) => !!JM[d.f.dhuhr], b: 'Лучше в 27 раз · аль-Бухари, Муслим' },
    { id: 'jm_asr', g: 'jm', t: 'Аср в мечети или джамаатом', pr: 'asr', ok: (d) => !!JM[d.f.asr], b: 'Лучше в 27 раз · аль-Бухари, Муслим' },
    { id: 'jm_maghrib', g: 'jm', t: 'Магриб в мечети или джамаатом', pr: 'maghrib', ok: (d) => !!JM[d.f.maghrib], b: 'Лучше в 27 раз · аль-Бухари, Муслим' },
    { id: 'jm_isha', g: 'jm', t: 'Иша в мечети или джамаатом', pr: 'isha', ok: (d) => !!JM[d.f.isha], b: 'Словно простоял полночи · Муслим', h: '«Кто совершил Ишу в джамаате, тот словно простоял половину ночи»', src: 'Муслим 656' },
    { id: 'fajrSunna', g: 'ratib', t: 'Сунна Фаджра', m: '2 ракаата до фарда', pr: 'fajr', b: 'Лучше этого мира · Муслим', h: '«Два ракаата перед Фаджром лучше этого мира и всего, что в нём»', src: 'Муслим 725' },
    { id: 'dhuhrBefore', g: 'ratib', t: 'Сунна до Зухра', m: '4 ракаата', pr: 'dhuhr', notTravel: 1, b: 'Запретит для Огня · Абу Дауд', h: '«Кто постоянно совершает четыре ракаата до Зухра и четыре после него, того Аллах сделает запретным для Огня»', src: 'Абу Дауд 1269, ат-Тирмизи 428' },
    { id: 'dhuhrAfter', g: 'ratib', t: 'Сунна после Зухра', m: '2 ракаата', pr: 'dhuhr', notTravel: 1, b: 'Часть 12 ракаатов · Муслим' },
    { id: 'maghribAfter', g: 'ratib', t: 'Сунна после Магриба', m: '2 ракаата', pr: 'maghrib', notTravel: 1, b: 'Часть 12 ракаатов · Муслим' },
    { id: 'ishaAfter', g: 'ratib', t: 'Сунна после Иши', m: '2 ракаата', pr: 'isha', notTravel: 1, b: 'Часть 12 ракаатов · Муслим' },
    { id: 'fajrAzkar', g: 'after', t: 'Азкары после Фаджра', pr: 'fajr', b: 'Прощение грехов · Муслим' },
    { id: 'dhuhrAzkar', g: 'after', t: 'Азкары после Зухра', pr: 'dhuhr', b: 'Прощение грехов · Муслим' },
    { id: 'asrAzkar', g: 'after', t: 'Азкары после Асра', pr: 'asr', b: 'Прощение грехов · Муслим' },
    { id: 'maghribAzkar', g: 'after', t: 'Азкары после Магриба', pr: 'maghrib', b: 'Прощение грехов · Муслим' },
    { id: 'ishaAzkar', g: 'after', t: 'Азкары после Иши', pr: 'isha', b: 'Прощение грехов · Муслим' },
    { id: 'am', g: 'azkar', t: 'Утренние азкары', m: 'После Фаджра', ok: (d) => azDone(d, 'morning'), b: 'Сайид аль-истигфар · аль-Бухари', h: '«Кто скажет его днём, будучи убеждён в нём, и умрёт в тот же день до вечера, тот — из обитателей Рая»', src: 'аль-Бухари 6306' },
    { id: 'ae', g: 'azkar', t: 'Вечерние азкары', m: 'После Асра, до Магриба', ok: (d) => azDone(d, 'evening'), b: 'Сайид аль-истигфар · аль-Бухари', h: '«А кто скажет его ночью, будучи убеждён в нём, и умрёт до утра, тот — из обитателей Рая»', src: 'аль-Бухари 6306' },
    { id: 'sl', g: 'azkar', t: 'Азкары перед сном', m: 'Аят аль-Курси, три суры, 33 · 33 · 34', ok: (d) => slProgress(d).all, b: 'Хранитель до утра · аль-Бухари', h: 'Об аяте аль-Курси перед сном: «С тобой будет хранитель от Аллаха, и шайтан не приблизится к тебе до утра»', src: 'аль-Бухари 2311' },
    { id: 'witr', g: 'night', t: 'Витр', m: 'После Иши, до рассвета', b: 'Последний намаз ночи · аль-Бухари', h: '«Сделайте витр последним вашим намазом ночью»', src: 'аль-Бухари 998, Муслим 751' },
    { id: 'qiyam', g: 'night', t: 'Тахаджуд', m: 'Ночной намаз, по два ракаата', notTravel: 1, ok: (d) => (d.q || 0) >= goalOf('qiyam'), b: 'Лучший после обязательного · Муслим', h: '«Лучший намаз после обязательного — ночной намаз»', src: 'Муслим 1163' },
    { id: 'duha', g: 'day', t: 'Духа', m: 'После восхода, до Зухра', notTravel: 1, b: 'Садака за каждый сустав · Муслим', h: '«Каждое утро за каждый сустав любого из вас полагается садака… и всё это восполняют два ракаата духа»', src: 'Муслим 720' },
    { id: 'sadaqa', g: 'day', t: 'Садака', m: 'Любое пожертвование или доброе дело', b: 'Не уменьшает имущества · Муслим', h: '«Садака не уменьшает имущества»', src: 'Муслим 2588' },
    { id: 'quran', g: 'day', t: 'Чтение Корана', m: 'Аяты за день — считаются по ходу чтения', ok: (d) => (d.ay || 0) >= goalOf('quran'), b: 'Заступник в Судный день · Муслим', h: '«Читайте Коран: в День воскресения он придёт заступником за своих людей»', src: 'Муслим 804' },
    { id: 'zikr', g: 'day', t: 'Зикры', m: 'Какие зикры и сколько раз — выбираете сами', ok: (d) => zikrOk(d), b: 'Как пена морская · аль-Бухари', h: '«Кто скажет „Субханаллахи ва бихамдихи“ сто раз за день, с того снимутся грехи, даже если их как пены морской»', src: 'аль-Бухари 6405, Муслим 2691' },
    { id: 'wudu', g: 'day', t: 'Дуа после омовения', m: 'После каждого омовения, до 5 раз в день', ok: (d) => (d.w || 0) >= goalOf('wudu'), b: 'Восемь врат Рая · Муслим', h: '«Кто совершит омовение и скажет: „Ашхаду ал-ля иляха илляллах…“, для того откроются восемь врат Рая»', src: 'Муслим 234' },
    { id: 'kahf', g: 'fri', t: 'Сура аль-Кахф', fri: 1, b: 'Свет до следующей пятницы', h: '«Кто прочтёт суру „Пещера“ в пятницу, для того свет будет сиять между двумя пятницами»', src: 'аль-Хаким, аль-Байхаки' },
    { id: 'ghusl', g: 'fri', t: 'Гусль', m: 'Перед пятничным намазом', fri: 1, notTravel: 1, b: 'Сунна пятницы · аль-Бухари', h: '«Когда кто-нибудь из вас идёт на джума, пусть совершит гусль»', src: 'аль-Бухари 877, Муслим 844' },
    { id: 'fast', g: 'fast', t: 'Желательный пост', m: 'Понедельник, четверг, белые дни, Арафа, Ашура', when: (k) => { const fi = fastingInfo(k); return !!fi && fi.kind === 'rec'; }, ok: (d) => d.p === 'fast', b: 'Дела представляются Аллаху · ат-Тирмизи', h: '«Дела представляются Аллаху в понедельник и четверг, и я люблю, чтобы моё дело было представлено, когда я пощусь»', src: 'ат-Тирмизи 747' }
  ];
  PI.forEach((x, i) => { x.i = i; if (!x.ok) x.ok = (d) => !!(d.s || {})[x.id]; });
  const PIX = {}; PI.forEach((x) => { PIX[x.id] = x; });
  // Полные тексты хадисов (смысловой перевод) — открываются кнопкой с книгой у каждого дела. Проверяет знающий человек.
  // v3.0.3: цели на день задаёт сам человек; по умолчанию — посильный минимум
  const DGOAL = {
    qiyam: { def: 2, opts: [2, 4, 6, 8], step: 2, cap: 20, u: ['ракаат', 'ракаата', 'ракаатов'], g: ['ракаата', 'ракаатов'] },
    quran: { def: 10, opts: [5, 10, 20, 50, 100], step: 1, cap: 6236, u: ['аят', 'аята', 'аятов'], g: ['аята', 'аятов'] },
    wudu: { def: 5, opts: [5], step: 1, cap: 5, u: ['раз', 'раза', 'раз'], g: ['раза', 'раз'] },
    zikr: { def: 100, opts: [33, 100, 300, 500, 1000], u: ['зикр', 'зикра', 'зикров'], g: ['зикра', 'зикров'] }
  };
  // «из 2 ракаатов», «из 21 ракаата», «из 5 раз»: после «из» — родительный падеж
  const ofN = (n, one, many) => (n % 10 === 1 && n % 100 !== 11 ? one : many);
  const goalOf = (id) => { if (id === 'wudu') return 5; const g = S.set.goals && S.set.goals[id], o = DGOAL[id].opts; return g > 0 ? Math.min(g, o[o.length - 1]) : DGOAL[id].def; };
  // v3.2: зикры — каждый со своим количеством (v3.4: план задаёт сам человек, готовых наборов нет)
  const ZG_OPTS = [10, 33, 100, 300];
  // v3.4: план зикров задаёт сам человек; без плана у каждого зикра счёт до 100, а цель «Зикры» — 100 любых за день
  const zgOf = () => S.set.zg || {};
  const zgMax = 10000;
  const zT = (i) => zgOf()[D.ZIKRS[i].id] || 100;
  const zikrList = () => D.ZIKRS.map((z, i) => ({ z, i, n: zgOf()[z.id] })).filter((x) => x.n > 0);
  const zikrOk = (d) => { const L = zikrList(); return L.length ? L.every((x) => ((d.z || [])[x.i] || 0) >= x.n) : zTotal(d) >= 100; };
  // Коран: глобальный номер аята — чтобы считать прочитанное по ходу чтения
  const AY0 = []; { let acc = 0; D.SURAH_AYAHS.forEach((n) => { AY0.push(acc); acc += n; }); }
  // v3.0.2: в пятницу сунна Зухра — это сунна до и после джумы (те же отметки дня)
  const FRI_SUNNA = { dhuhrBefore: ['Сунна до джумы', 'Сколько сможете, до выхода имама', 'jumaB'], dhuhrAfter: ['Сунна после джумы', '4 ракаата в мечети или 2 дома', 'jumaA'] };
  const friS = (id, k) => (FRI_SUNNA[id] && isFriday(k) ? FRI_SUNNA[id] : null);
  const HD = {
    jumaA: { t: 'Сунна после джумы', n: 'Абу Хурайры и Ибн Умара', x: 'Посланник Аллаха ﷺ сказал: «Если кто-нибудь из вас совершил пятничный намаз, пусть совершит после него четыре ракаата». А Ибн Умар передал, что Пророк ﷺ после джумы не молился, пока не уходил, а затем совершал два ракаата у себя дома.', s: 'Муслим 881; аль-Бухари 937, Муслим 882' },
    jumaB: { t: 'Намаз до джумы', n: 'Сальмана аль-Фариси', x: 'Посланник Аллаха ﷺ сказал: «Если человек в пятницу совершит полное омовение, очистится, насколько сможет, умастит волосы или нанесёт благовоние из того, что есть у него дома, затем выйдет и не станет разъединять двоих, затем совершит намаз, сколько ему предписано, а потом будет молчать, когда имам говорит, — ему непременно простится то, что между этой пятницей и предыдущей».', s: 'аль-Бухари 883' },
    fard: { t: 'Фард — главное', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Поистине, Аллах Всевышний сказал: „Тому, кто проявит враждебность к Моему приближённому, Я объявлю войну. Раб Мой не приближается ко Мне ничем более любимым Мною, чем то, что Я вменил ему в обязанность. И раб Мой будет приближаться ко Мне дополнительными делами, пока Я не полюблю его. А когда Я полюблю его, Я стану его слухом, которым он слышит, его зрением, которым он видит, его рукой, которой он берёт, и его ногой, которой он ходит. И если он попросит Меня, Я непременно дам ему, а если обратится ко Мне за защитой, Я непременно защищу его“».', s: 'аль-Бухари 6502', g: 'хадис кудси' },
    jm27: { t: 'Намаз в джамаате', n: 'Ибн Умара', x: 'Посланник Аллаха ﷺ сказал: «Намаз, совершённый в джамаате, превосходит намаз, совершённый в одиночку, на двадцать семь степеней».', s: 'аль-Бухари 645, Муслим 650' },
    jmNight: { t: 'Иша и Фаджр в джамаате', n: 'Усмана ибн Аффана', x: 'Я слышал, как Посланник Аллаха ﷺ сказал: «Кто совершил ночной намаз (Иша) в джамаате, тот словно простоял в молитве половину ночи, а кто совершил и утренний намаз (Фаджр) в джамаате, тот словно простоял в молитве всю ночь».', s: 'Муслим 656', more: ['jm27'] },
    rat12: { t: 'Двенадцать ракаатов сунны', n: 'Умм Хабибы', x: 'Я слышала, как Посланник Аллаха ﷺ сказал: «Нет такого раба-мусульманина, который каждый день совершал бы ради Аллаха двенадцать ракаатов добровольного намаза помимо обязательного, чтобы Аллах не построил ему дом в Раю».', s: 'Муслим 728', more: ['rat12t'] },
    rat12t: { t: 'Какие это ракааты', n: 'Умм Хабибы', x: 'Посланник Аллаха ﷺ сказал: «Тому, кто в течение дня и ночи совершит двенадцать ракаатов, будет построен дом в Раю: четыре ракаата до Зухра и два после него, два ракаата после Магриба, два ракаата после Иши и два ракаата перед Фаджром».', s: 'ат-Тирмизи 415', g: 'хасан сахих' },
    fajrS: { t: 'Сунна Фаджра', n: 'Аиши', x: 'Пророк ﷺ сказал: «Два ракаата (перед) утренним намазом лучше этого мира и всего, что в нём».', s: 'Муслим 725', more: ['rat12'] },
    dhuhr4: { t: 'Сунна Зухра', n: 'Умм Хабибы', x: 'Я слышала, как Посланник Аллаха ﷺ сказал: «Того, кто постоянно совершает четыре ракаата до полуденного намаза и четыре после него, Аллах сделает запретным для Огня».', s: 'Абу Дауд 1269, ат-Тирмизи 428', g: 'достоверный', more: ['rat12'] },
    tasbih: { t: 'Азкары после намаза', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Тому, кто после каждого намаза тридцать три раза скажет „Субхана-Ллах“, тридцать три раза — „Аль-хамду ли-Ллях“ и тридцать три раза — „Аллаху акбар“, что составит девяносто девять, а для ровного счёта скажет: „Ля иляха илля-Ллаху вахдаху ля шарика лях, ляху-ль-мульку ва ляху-ль-хамду ва хуа ‘аля кулли шай’ин кадир“, — простятся его прегрешения, даже если будет их столько, сколько пены в море».', s: 'Муслим 597' },
    sayyid: { t: 'Сайид аль-истигфар', n: 'Шаддада ибн Ауса', x: 'Пророк ﷺ сказал: «Лучшая из мольб о прощении — сказать: „Аллахумма, Анта Рабби, ля иляха илля Анта, халяк‘тани ва ана ‘абдук, ва ана ‘аля ‘ахдика ва ва‘дика ма-стата‘ту. А‘узу бика мин шарри ма сана‘ту, абу’у ляка би-ни‘матика ‘аляййа, ва абу’у би-занби, фа-гфир ли, фа-иннаху ля йагфиру-з-зунуба илля Анта“ (О Аллах, Ты — мой Господь, нет бога, кроме Тебя. Ты сотворил меня, а я — Твой раб, и я буду хранить верность Тебе, пока у меня хватит сил. Прибегаю к Тебе от зла того, что я сделал, признаю милость Твою ко мне и признаю свой грех. Прости же меня, ведь никто не прощает грехи, кроме Тебя). Кто произнесёт эти слова днём, будучи убеждённым в них, и умрёт в тот же день до наступления вечера, тот окажется среди обитателей Рая. И кто произнесёт их ночью, будучи убеждённым в них, и умрёт до наступления утра, тот окажется среди обитателей Рая».', s: 'аль-Бухари 6306' },
    kursi: { t: 'Аят аль-Курси перед сном', n: 'Абу Хурайры', x: 'Абу Хурайра охранял закят Рамадана, и к нему трижды приходил некто и брал из еды. На третий раз тот сказал: «Когда ляжешь в постель, прочитай аят аль-Курси, и тогда с тобой всё время будет хранитель от Аллаха, а шайтан не сможет приблизиться к тебе до самого утра». Пророк ﷺ сказал: «Он сказал тебе правду, хотя он и большой лжец. Это был шайтан».', s: 'аль-Бухари 2311, 5010' },
    witr: { t: 'Витр', n: 'Ибн Умара', x: 'Пророк ﷺ сказал: «Сделайте витр последним вашим намазом ночью».', s: 'аль-Бухари 998, Муслим 751' },
    qiyam: { t: 'Ночной намаз', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Лучший пост после Рамадана — пост в месяц Аллаха мухаррам, а лучший намаз после обязательного — ночной намаз».', s: 'Муслим 1163' },
    duha: { t: 'Духа', n: 'Абу Зарра', x: 'Пророк ﷺ сказал: «Каждое утро каждому из вас следует подавать садаку за каждый свой сустав. Каждое „Субхана-Ллах“ — садака, каждое „Аль-хамду ли-Ллях“ — садака, каждое „Ля иляха илля-Ллах“ — садака, каждое „Аллаху акбар“ — садака, побуждение к одобряемому — садака, удержание от порицаемого — садака. А заменить всё это могут два ракаата, совершённые в первой половине дня (духа)».', s: 'Муслим 720' },
    sadaqa: { t: 'Садака', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Садака не уменьшает имущества. Аллах непременно возвышает раба, который прощает, и никто не проявит смирения ради Аллаха без того, чтобы Аллах не возвысил его».', s: 'Муслим 2588' },
    quran: { t: 'Чтение Корана', n: 'Абу Умамы', x: 'Я слышал, как Посланник Аллаха ﷺ сказал: «Читайте Коран, ибо, поистине, в День воскресения он явится заступником за своих людей».', s: 'Муслим 804' },
    zIst: { t: 'Истигфар', n: 'аль-Агарра аль-Музани', x: 'Посланник Аллаха ﷺ сказал: «О люди, обращайтесь к Аллаху с покаянием, ведь я обращаюсь к Нему с покаянием сто раз в день».', s: 'Муслим 2702' },
    zSal: { t: 'Салават', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Кто благословит меня один раз, того Аллах благословит десять раз».', s: 'Муслим 408' },
    zHaw: { t: 'Сокровище Рая', n: 'Абу Мусы аль-Аш‘ари', x: 'Посланник Аллаха ﷺ сказал мне: «Не указать ли тебе на одно из сокровищ Рая?» Я сказал: «Конечно!» Он сказал: «Ля хауля ва ля куввата илля би-Ллях».', s: 'аль-Бухари 6384, Муслим 2704' },
    zAfter: { t: 'Тасбих после намаза', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Кто после каждого намаза скажет „Субхана-Ллах“ тридцать три раза, „Аль-хамду ли-Ллях“ тридцать три раза и „Аллаху акбар“ тридцать три раза — это девяносто девять, — а сотым скажет: „Ля иляха илля-Ллаху вахдаху ля шарика лях, ляху-ль-мульку ва ляху-ль-хамду ва хува ‘аля кулли шай’ин кадир“, тому простятся его прегрешения, даже если их столько, сколько пены в море».', s: 'Муслим 597', more: ['zFour'] },
    zTah10: { t: 'Десять раз', n: 'Абу Айюба', x: 'Пророк ﷺ сказал: «Кто скажет это десять раз, будет подобен тому, кто освободил одного из потомков Исмаила».', s: 'аль-Бухари 6404' },
    zTah100: { t: 'Сто раз в день', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Кто скажет сто раз в день: „Ля иляха илля-Ллаху вахдаху ля шарика лях, ляху-ль-мульку ва ляху-ль-хамду ва хува ‘аля кулли шай’ин кадир“, — тому будет награда, как за освобождение десяти рабов, ему запишут сто добрых дел и сотрут сто плохих, и это будет ему защитой от шайтана в тот день до вечера. И никто не придёт с чем-то лучшим, кроме того, кто сделал больше».', s: 'аль-Бухари 6403', more: ['zTah10'] },
    zFour: { t: 'Самые любимые слова', n: 'Самуры ибн Джундуба', x: 'Посланник Аллаха ﷺ сказал: «Самые любимые Аллахом слова — четыре: „Субхана-Ллах“, „Аль-хамду ли-Ллях“, „Ля иляха илля-Ллах“ и „Аллаху акбар“. Неважно, с какого из них ты начнёшь».', s: 'Муслим 2137' },
    zHam: { t: 'Наполняет весы', n: 'Абу Малика аль-Аш‘ари', x: 'Посланник Аллаха ﷺ сказал: «Чистота — половина веры. „Аль-хамду ли-Ллях“ наполняет весы, а „Субхана-Ллах“ и „Аль-хамду ли-Ллях“ наполняют то, что между небесами и землёй».', s: 'Муслим 223', more: ['zAfter'] },
    zTah: { t: 'Лучший зикр', n: 'Джабира ибн Абдуллаха', x: 'Посланник Аллаха ﷺ сказал: «Лучший зикр — „Ля иляха илля-Ллах“, а лучшая мольба — „Аль-хамду ли-Ллях“».', s: 'ат-Тирмизи 3383, Ибн Маджа 3800 · аль-Альбани: хасан', more: ['zFour'] },
    zKal: { t: 'Тяжелы на весах', n: 'Абу Хурайры', x: 'Пророк ﷺ сказал: «Два слова, лёгкие для языка, тяжёлые на весах, любимые Милостивым: „Субхана-Ллахи ва би-хамдихи, субхана-Ллахи-ль-‘Азым“».', s: 'аль-Бухари 6406, 7563 · Муслим 2694' },
    zAzim: { t: 'Пальма в раю', n: 'Джабира ибн Абдуллаха', x: 'Пророк ﷺ сказал: «Кто скажет: „Субхана-Ллахи-ль-‘Азыми ва би-хамдихи“ (Пречист Аллах Великий, и хвала Ему), тому посадят пальму в раю».', s: 'ат-Тирмизи 3464 · аль-Альбани: достоверный' },
    zikr: { t: 'Субханаллахи ва бихамдихи', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Тому, кто сто раз за день скажет: „Субхана-Ллахи ва би-хамдихи“ (Пречист Аллах и хвала Ему), простятся его прегрешения, даже если будет их столько, сколько пены в море».', s: 'аль-Бухари 6405, Муслим 2691' },
    wudu: { t: 'Дуа после омовения', n: 'Умара ибн аль-Хаттаба', x: 'Посланник Аллаха ﷺ сказал: «Если кто-нибудь из вас совершит омовение, тщательно его выполнив, а потом скажет: „Ашхаду ал-ля иляха илля-Ллаху вахдаху ля шарика лях, ва ашхаду анна Мухаммадан ‘абдуху ва расулюх“ (Свидетельствую, что нет бога, кроме Аллаха, Единственного, у Которого нет сотоварища, и свидетельствую, что Мухаммад — Его раб и Посланник), то для него непременно откроются восемь врат Рая, и он войдёт через любые из них, какие пожелает».', s: 'Муслим 234' },
    kahf: { t: 'Сура аль-Кахф в пятницу', n: 'Абу Саида аль-Худри', x: 'Пророк ﷺ сказал: «Для того, кто прочтёт суру „Пещера“ в пятницу, свет будет сиять между двумя пятницами».', s: 'аль-Хаким, аль-Байхаки', g: 'достоверным назвал аль-Альбани' },
    ghusl: { t: 'Гусль в пятницу', n: 'Ибн Умара', x: 'Посланник Аллаха ﷺ сказал: «Когда кто-нибудь из вас идёт на пятничную молитву, пусть совершит полное омовение».', s: 'аль-Бухари 877, Муслим 844' },
    fast: { t: 'Пост в понедельник и четверг', n: 'Абу Хурайры', x: 'Посланник Аллаха ﷺ сказал: «Дела представляются Аллаху в понедельник и четверг, и я люблю, чтобы моё дело было представлено, когда я пощусь».', s: 'ат-Тирмизи 747', g: 'хасан' },
    steady: { t: 'Постоянство', n: 'Аиши', x: 'Посланник Аллаха ﷺ сказал: «Самые любимые Аллахом дела — те, что совершаются постоянно, даже если они незначительны».', s: 'аль-Бухари 6464, Муслим 783' }
  };
  // какой хадис открывается у дела
  const HD_OF = { jm_fajr: 'jmNight', jm_isha: 'jmNight', jm_dhuhr: 'jm27', jm_asr: 'jm27', jm_maghrib: 'jm27', fajrSunna: 'fajrS', dhuhrBefore: 'dhuhr4', dhuhrAfter: 'rat12', maghribAfter: 'rat12', ishaAfter: 'rat12', fajrAzkar: 'tasbih', dhuhrAzkar: 'tasbih', asrAzkar: 'tasbih', maghribAzkar: 'tasbih', ishaAzkar: 'tasbih', am: 'sayyid', ae: 'sayyid', sl: 'kursi', witr: 'witr', qiyam: 'qiyam', duha: 'duha', sadaqa: 'sadaqa', quran: 'quran', zikr: 'zikr', wudu: 'wudu', kahf: 'kahf', ghusl: 'ghusl', fast: 'fast' };
  // значок дела: по нему видно, что это за дело; касание открывает хадис
  const DI = (p) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  const DICON = {
    jm: DI('<path d="M4 20h16M6 20v-6a6 6 0 0 1 12 0v6M12 8V5M10.5 6.5h3M9.5 20v-3a2.5 2.5 0 0 1 5 0v3"/>'),
    ratib: DI('<path d="M6 21V11a6 6 0 0 1 12 0v10M4 21h16M10 21v-5a2 2 0 0 1 4 0v5"/>'),
    after: DI('<circle cx="12" cy="5" r="1.8"/><circle cx="17.2" cy="8.6" r="1.8"/><circle cx="15.6" cy="14.6" r="1.8"/><circle cx="8.4" cy="14.6" r="1.8"/><circle cx="6.8" cy="8.6" r="1.8"/><path d="M12 16.5V21"/>'),
    am: DI('<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 4v3M5.6 9.6l1.4 1.4M18.4 9.6 17 11"/>'),
    ae: DI('<path d="M3 19h18M7 19a5 5 0 0 1 10 0M12 7v4M10 9.5l2 2 2-2"/>'),
    sl: DI('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
    witr: DI('<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/><path d="M17 4l.6 1.4L19 6l-1.4.6L17 8l-.6-1.4L15 6l1.4-.6z"/>'),
    qiyam: DI('<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/><path d="M5 4.5h.01M8 2.5h.01"/>'),
    duha: DI('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'),
    sadaqa: DI('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    quran: DI('<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/>'),
    zikr: DI('<circle cx="12" cy="5" r="1.8"/><circle cx="17.2" cy="8.6" r="1.8"/><circle cx="15.6" cy="14.6" r="1.8"/><circle cx="8.4" cy="14.6" r="1.8"/><circle cx="6.8" cy="8.6" r="1.8"/><path d="M12 16.5V21"/>'),
    wudu: DI('<path d="M12 3.5s-6 6.6-6 10.7a6 6 0 0 0 12 0c0-4.1-6-10.7-6-10.7z"/>'),
    fri: DI('<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
    fast: DI('<path d="M4 15h16a8 8 0 0 1-16 0zM15.5 4.5A4.5 4.5 0 1 0 19 11a3.6 3.6 0 1 1-3.5-6.5z"/>')
  };
  const dIcon = (id) => (PIX[id] && (DICON[PIX[id].hb] || DICON[PIX[id].g])) || DICON[id] || I.book;
  const hdBtn = (hid, title, icon) => HD[hid] ? '<button class="hx-i" data-a="hdOpen" data-v="' + hid + '" aria-label="Хадис: ' + esc(title || HD[hid].t) + '">' + (icon || I.book) + '</button>' : '';
  // кольцо прогресса — одно для всех дел: «2/5», «40», «0/2»
  const rg = (txt, frac) => { const c = 2 * Math.PI * 13, f = clamp(frac || 0, 0, 1); return '<span class="rg" aria-hidden="true"><svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="13" class="rg-t"/>' + (f > 0 ? '<circle cx="16" cy="16" r="13" class="rg-v" stroke-dasharray="' + (c * f).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 16 16)"/>' : '') + '</svg><b class="num">' + txt + '</b></span>'; };
  // строку дела (кнопку или блок) дополняем слева кнопкой «хадис»
  function withHd(html, id, title, icon) {
    const hid = HD_OF[id] || (HD[id] ? id : ''); if (!hid) return html;
    icon = icon || dIcon(id);
    const m = /^<button class="li( [^"]*)?"/.exec(html);
    if (m) return '<div class="li hx">' + hdBtn(hid, title, icon) + '<button class="hx-main' + (m[1] || '') + '"' + html.slice(m[0].length) + '</div>';
    const md = /^<div class="li( [^"]*)?">/.exec(html);
    if (md) return '<div class="li hx' + (md[1] || '') + '">' + hdBtn(hid, title, icon) + '<div class="hx-main">' + html.slice(md[0].length) + '</div>';
    return html;
  }
  const FARD_HADITH = ['«Любимейшее из того, чем раб приближается ко Мне, — то, что Я вменил ему в обязанность»', 'хадис кудси, аль-Бухари 6502'];
  const STEADY_HADITH = ['«Самые любимые Аллахом дела — постоянные, даже если они малы»', 'аль-Бухари 6464, Муслим 783'];
  const PRESET = {
    start: [],
    effort: ['fajrSunna', 'dhuhrBefore', 'dhuhrAfter', 'maghribAfter', 'ishaAfter', 'fajrAzkar', 'dhuhrAzkar', 'asrAzkar', 'maghribAzkar', 'ishaAzkar', 'am', 'ae']
  };
  PRESET.ihsan = PRESET.effort.concat(['witr', 'duha', 'sadaqa', 'qiyam', 'sl', 'zikr', 'kahf', 'ghusl']);
  // план хранится в настройках компактно: набор пунктов — строка из номеров PI в base36; история — с какого дня действовал набор
  const packItems = (ids) => PI.filter((x) => ids.indexOf(x.id) >= 0).map((x) => x.i.toString(36)).join('');
  const unpackItems = (s) => String(s || '').split('').map((c) => PI[parseInt(c, 36)]).filter(Boolean).map((x) => x.id);
  function planSt() {
    const P = S.set.plan;
    if (P && P.h && P.h.length) return P;
    return { h: [['20000101', packItems(PRESET[S.set.level] || [])]] };
  }
  function planItemsAt(k) { const H = planSt().h; let s = H[0][1]; H.forEach((x) => { if (x[0] <= k) s = x[1]; }); return unpackItems(s); }
  const planNow = () => planItemsAt(todayKey());
  function piApplies(x, k, d) {
    if (x.fri && !isFriday(k)) return false;
    if (x.notFri && isFriday(k)) return false;
    if (x.when && !x.when(k)) return false;
    if (d.t === 't' && x.notTravel) return false;
    return true;
  }

  /* ===== привычки (v3.0) =====
     День складывается из трёх слоёв: основа — пять фардов; мои привычки — то, что человек делает постоянно (обычно 1–5);
     «пробую» — одно новое дело на две недели, без давления. Всё прочее доброе отмечается в «Все нафиль».
     Состояния дня вместо процентов: начат → сохранён (все фарды) → по плану (фарды и все привычки).
     Привычка — группа дел каталога PI; в плане хранятся выбранные дела, привычка активна, если выбрано хоть одно. */
  const HB = [
    { id: 'jm', t: 'Намаз в мечети или джамаатом', parts: ['jm_fajr', 'jm_dhuhr', 'jm_asr', 'jm_maghrib', 'jm_isha'], hd: 'jm27' },
    { id: 'ratib', t: 'Сунна-ратибат', parts: ['fajrSunna', 'dhuhrBefore', 'dhuhrAfter', 'maghribAfter', 'ishaAfter'], hd: 'rat12' },
    { id: 'after', t: 'Азкары после намаза', parts: ['fajrAzkar', 'dhuhrAzkar', 'asrAzkar', 'maghribAzkar', 'ishaAzkar'], hd: 'tasbih' },
    { id: 'am', t: 'Утренние азкары', parts: ['am'] }, { id: 'ae', t: 'Вечерние азкары', parts: ['ae'] }, { id: 'sl', t: 'Азкары перед сном', parts: ['sl'] },
    { id: 'witr', t: 'Витр', parts: ['witr'] }, { id: 'qiyam', t: 'Тахаджуд', parts: ['qiyam'] }, { id: 'duha', t: 'Духа', parts: ['duha'] },
    { id: 'sadaqa', t: 'Садака', parts: ['sadaqa'] }, { id: 'quran', t: 'Чтение Корана', parts: ['quran'] }, { id: 'zikr', t: 'Зикры', parts: ['zikr'] },
    { id: 'wudu', t: 'Дуа после омовения', parts: ['wudu'] },
    { id: 'fri', t: 'Пятница: аль-Кахф и гусль', parts: ['kahf', 'ghusl'], hd: 'kahf' },
    { id: 'fast', t: 'Желательный пост', parts: ['fast'] }
  ];
  const HBX = {}; HB.forEach((h) => { HBX[h.id] = h; h.parts.forEach((p) => { PIX[p].hb = h.id; }); });
  // следующий шаг по лестнице миссии (джамаат не предлагаем сами: для женщин лучше намаз дома)
  const LADDER = [['after', ['fajrAzkar', 'dhuhrAzkar', 'asrAzkar', 'maghribAzkar', 'ishaAzkar']], ['ratib', ['fajrSunna']], ['am', ['am']], ['ae', ['ae']], ['quran', ['quran']], ['ratib', ['fajrSunna', 'dhuhrBefore', 'dhuhrAfter', 'maghribAfter', 'ishaAfter']], ['witr', ['witr']], ['sl', ['sl']], ['duha', ['duha']], ['qiyam', ['qiyam']], ['sadaqa', ['sadaqa']]];
  const TRIAL_DAYS = 14;
  function setPlanItems(ids) {
    const P = S.set.plan = JSON.parse(JSON.stringify(planSt())), t = todayKey(), s = packItems(ids), last = P.h[P.h.length - 1];
    if (last[0] === t || last[1] === s) last[1] = s; else P.h.push([t, s]);
    while (P.h.length > 30) { P.h[1][0] = P.h[0][0]; P.h.shift(); }
    if (P.tr) { const tr = unpackItems(P.tr.i).filter((id) => ids.indexOf(id) < 0); if (!tr.length) delete P.tr; else P.tr.i = packItems(tr); }
    saveSettings(); dataVer++; botSoon(1500);
  }
  const trialSt = () => { const T = planSt().tr; return T && T.i ? { ids: unpackItems(T.i), from: T.f } : null; };
  function setTrial(ids) { const P = S.set.plan = JSON.parse(JSON.stringify(planSt())); if (ids && ids.length) P.tr = { i: packItems(ids), f: todayKey() }; else delete P.tr; saveSettings(); dataVer++; botSoon(1500); }
  const trialDay = (tr, k) => tr ? Math.max(1, Math.round((dateOfKey(k || todayKey()) - dateOfKey(tr.from)) / 864e5) + 1) : 0;
  // привычки, активные в плане дня k: части, которые выбраны и применимы сегодня
  function habitsOf(ids, k, d) {
    return HB.map((h) => {
      const sel = h.parts.filter((p) => ids.indexOf(p) >= 0);
      if (!sel.length) return null;
      const parts = sel.map((p) => PIX[p]).filter((x) => piApplies(x, k, d));
      if (!parts.length) return null;
      const done = parts.filter((x) => x.ok(d, k)).length;
      return { h, sel, parts, done, total: parts.length, ok: done === parts.length };
    }).filter(Boolean);
  }
  // привычки из списка дел — без привязки к дню (для счётчиков и редактора)
  const myHabits = (ids) => HB.map((h) => ({ h, sel: h.parts.filter((p) => ids.indexOf(p) >= 0) })).filter((x) => x.sel.length);
  const hbName = (x) => (x.sel.length === 1 && x.h.parts.length > 1 ? PIX[x.sel[0]].t : x.h.t);
  // итог дня: состояние, а не процент
  // v3.5: дни без намаза (хайд, нифас) — период «до отмены»; серия постоянства не прерывается, напоминаний о намазах нет
  const excR = () => S.set.exc || [];
  const isExc = (k) => excR().some((r) => k >= r[0] && (!r[1] || k <= r[1]));
  function excSet(k, on) {
    let R = excR().map((r) => r.slice());
    if (on) { if (!isExc(k)) R.push([k, '']); }
    else R = R.map((r) => (k >= r[0] && (!r[1] || k <= r[1])) ? (r[0] >= k ? null : [r[0], addDays(k, -1)]) : r).filter(Boolean);
    S.set.exc = R.sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-60);
  }
  function dayPlan(k) {
    const d = getDay(k), ids = planItemsAt(k), mode = isExc(k) ? 'h' : d.mn ? 'm' : d.t;
    const fd = PRAYERS.filter((p) => d.f[p.id] && d.f[p.id] !== 'missed').length;
    const missed = PRAYERS.some((p) => d.f[p.id] === 'missed');
    const restDay = mode === 'm' || mode === 's' || mode === 'h'; // «только основа», болезнь, дни без намаза: привычки отдыхают
    const habits = restDay ? [] : habitsOf(ids, k, d);
    const tr = trialSt(), trial = tr && k >= tr.from && !restDay ? (habitsOf(tr.ids, k, d)[0] || null) : null;
    const inPlan = {}; habits.forEach((x) => x.parts.forEach((p) => { inPlan[p.id] = 1; }));
    const inTrial = {}; if (trial) trial.parts.forEach((p) => { inTrial[p.id] = 1; });
    const hd = habits.filter((x) => x.ok).length, hn = habits.length;
    const nafl = PI.filter((x) => !inPlan[x.id] && !inTrial[x.id] && piApplies(x, k, d) && x.ok(d, k));
    const saved = fd === 5, complete = saved && hd === hn;
    const marked = fd > 0 || missed || hd > 0 || nafl.length > 0 || (trial && trial.done > 0);
    const state = complete ? 'plan' : saved ? 'saved' : marked ? 'started' : 'none';
    return { fd, missed, saved, habits, hd, hn, trial, inPlan, inTrial, nafl, ex: nafl.length, complete, state, mode, rest: restDay,
      // совместимость со старыми вызовами
      items: [].concat.apply([], habits.map((x) => x.parts)), extras: nafl };
  }
  const STATE_NAME = { none: 'Не начат', started: 'Начат', saved: 'Сохранён', plan: 'По плану' };
  // возвращение: два прошлых дня подряд не совершены два и больше фарда
  function lowDay(k) {
    if (isExc(k)) return false;
    const d = S.days[k];
    if (!d || isEmptyDay(d)) return true;
    return PRAYERS.filter((p) => !d.f[p.id] || d.f[p.id] === 'missed').length >= 2;
  }
  function returnDue() {
    const t = todayKey(), first = firstMark();
    if (!first || first > addDays(t, -3) || S.set.retSeen === t || getDay(t).mn) return false;
    return lowDay(addDays(t, -1)) && lowDay(addDays(t, -2)) && !dayPlan(t).saved;
  }
  // проба: прошло 14 дней — итог; иначе — предложение следующего шага (не чаще раза в две недели, если 10 из 14 дней по плану)
  function trialReview() {
    const tr = trialSt(); if (!tr) return null;
    const t = todayKey(), n = trialDay(tr, t); if (n <= TRIAL_DAYS) return null;
    let ok = 0, ap = 0;
    for (let i = 1; i <= TRIAL_DAYS; i++) { const k = addDays(t, -i); if (k < tr.from) break; const d = getDay(k), hs = habitsOf(tr.ids, k, d); if (!hs.length) continue; ap++; if (hs[0].ok) ok++; }
    const hb = HBX[PIX[tr.ids[0]].hb];
    return { tr, hb, ok, ap, good: ap > 0 && ok >= Math.ceil(ap * 12 / 14) };
  }
  function nextStep() {
    const t = todayKey();
    if (trialSt() || (S.set.sugNext && t < S.set.sugNext)) return null;
    const days = []; for (let i = 1; i <= 14; i++) days.push(addDays(t, -i));
    if (days.filter((k) => { const s = S.days[k] ? dayPlan(k) : null; return s && s.complete; }).length < 10) return null;
    const cur = planNow();
    // то, что человек и так часто делает, — первым кандидатом
    let best = null;
    HB.forEach((h) => {
      if (h.id === 'jm' || h.id === 'fri' || h.id === 'fast' || h.parts.some((p) => cur.indexOf(p) >= 0)) return;
      let ok = 0; days.forEach((k) => { const d = getDay(k); if (h.parts.every((p) => !piApplies(PIX[p], k, d) || PIX[p].ok(d, k))) ok++; });
      if (ok >= 7 && (!best || ok > best.ok)) best = { h, ids: h.parts.slice(), ok, often: true };
    });
    if (best) return best;
    const st = LADDER.find((x) => x[1].some((p) => cur.indexOf(p) < 0));
    return st ? { h: HBX[st[0]], ids: st[1].filter((p) => cur.indexOf(p) < 0), ok: 0 } : null;
  }

  /* ===== хранилище ===== */
  const store = {
    cloud: inTelegram && tg.CloudStorage && ver('6.9'),
    get(keys) {
      return new Promise((res) => {
        if (this.cloud) { try { tg.CloudStorage.getItems(keys, (err, vals) => res(err ? null : (vals || {}))); } catch (e) { res(null); } return; }
        const o = {}; keys.forEach((k) => { try { const v = localStorage.getItem('ibada:' + k); if (v != null) o[k] = v; } catch (e) {} }); res(o);
      });
    },
    keys() {
      return new Promise((res) => {
        if (this.cloud) { tg.CloudStorage.getKeys((err, ks) => res(err ? [] : (ks || []))); return; }
        const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('ibada:') === 0) out.push(k.slice(6)); } } catch (e) {} res(out);
      });
    },
    // v3.8: удалить ключи (для «Удалить все данные»)
    del(keys) {
      return new Promise((res) => {
        if (!keys.length) { res(true); return; }
        if (this.cloud) { try { tg.CloudStorage.removeItems(keys, (err) => res(!err)); } catch (e) { res(false); } return; }
        keys.forEach((k) => { try { localStorage.removeItem('ibada:' + k); } catch (e) {} }); res(true);
      });
    },
    set(key, val) {
      return new Promise((res) => {
        if (this.cloud) { try { tg.CloudStorage.setItem(key, val, (err, ok) => res(!err && ok !== false)); } catch (e) { res(false); } return; }
        try { localStorage.setItem('ibada:' + key, val); res(true); } catch (e) { res(false); }
      });
    }
  };
  const dirty = {};
  let saveTimer = null, firstDirty = 0, flushing = null, saveFails = 0;
  function saveLocal(k, slow) { dirty[halfKey(k)] = true; dataVer++; schedule(slow ? 1500 : 350); gamCheckSoon(); }
  function saveGam() { dirty.gam = true; schedule(); }
  const nowSec = () => Math.round(Date.now() / 1000) * 1000;
  function saveDay(k, slow) { const d = S.days[k]; if (d) d.u = nowSec(); saveLocal(k, slow); markPending(k); }
  function saveSettings() { dirty.settings = true; schedule(); }
  function resched() { botSoon(1500); if (!S.set.syncUrl || !inTelegram) return; clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 1500); }
  function timesChanged() { saveSettings(); render(); resched(); }
  // Сохранение не чаще раза в ~1,5 с во время тасбиха, но не реже раза в 5 с, и сразу при сворачивании
  function schedule(ms) {
    if (!firstDirty) firstDirty = Date.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, Math.max(0, Math.min(ms || 350, 5000 - (Date.now() - firstDirty))));
  }
  function halfObj(hk) {
    const prefix = hk.slice(2, 8), half = hk.slice(9), obj = {};
    Object.keys(S.days).forEach((k) => {
      if (k.slice(0, 6) !== prefix) return;
      const dd = +k.slice(6, 8);
      if ((half === '1') !== (dd <= 15)) return;
      if (!isEmptyDay(S.days[k])) obj[k.slice(6, 8)] = encodeDay(S.days[k]);
    });
    return obj;
  }
  /* Слияние с облаком (несколько устройств). У дня есть u — когда его меняли, и b — какую версию из облака мы видели последней.
     Облако не менялось с тех пор (u ≤ b) — оставляем своё. Менялось только в облаке — берём облачное.
     Менялось и там, и здесь — объединяем отметки: статусы и галочки складываются, счётчики (зикры, азкары) берутся большими. */
  function unionDay(a, c) {
    const d = { t: a.t !== 'n' ? a.t : c.t, f: Object.assign({}, c.f, a.f), s: Object.assign({}, c.s, a.s), q: Math.max(a.q || 0, c.q || 0), w: Math.max(a.w || 0, c.w || 0), p: a.p || c.p || '' };
    if (a.mn || c.mn) d.mn = 1;
    ['am', 'ae', 'z', 'sl'].forEach((f) => { const x = a[f] || [], y = c[f] || []; d[f] = Array.from({ length: Math.max(x.length, y.length) }, (_, i) => Math.max(x[i] || 0, y[i] || 0)); });
    d.u = Math.max(a.u || 0, c.u || 0); d.b = c.u || 0;
    return d;
  }
  function adoptNewer(hk, raw) {
    let obj = {}, changed = false;
    try { obj = raw ? JSON.parse(raw) || {} : {}; } catch (e) { return false; }
    const prefix = hk.slice(2, 8);
    Object.keys(obj).forEach((dd) => {
      const k = prefix + dd, cd = decodeDay(obj[dd]), ld = S.days[k];
      cd.b = cd.u || 0;
      if (!ld) { S.days[k] = cd; changed = true; return; }
      if ((cd.u || 0) <= (ld.b || 0)) return;                       // в облаке ничего нового
      if ((ld.u || 0) <= (ld.b || 0)) { S.days[k] = cd; changed = true; return; } // здесь ничего не меняли
      S.days[k] = unionDay(ld, cd); changed = true;                  // меняли в обоих местах
    });
    return changed;
  }
  async function flush(fast) {
    if (S.wiping) return;
    clearTimeout(saveTimer); firstDirty = 0;
    if (flushing) { try { await flushing; } catch (e) {} }
    const keys = Object.keys(dirty);
    if (!keys.length) return;
    keys.forEach((hk) => { delete dirty[hk]; });
    let adopted = false, failed = false;
    flushing = (async () => {
      for (const hk of keys) {
        let ok;
        if (hk === 'settings') ok = await store.set('settings', JSON.stringify(S.set));
        else if (hk === 'gam') ok = await store.set('gam', JSON.stringify(S.gam));
        else if (hk === 'learn') ok = await store.set('learn', JSON.stringify(S.learn));
        else if (hk === 'read') ok = await store.set('read', S.read ? JSON.stringify(S.read) : '');
        else if (hk === 'qg' || hk === 'hz') ok = await store.set(hk, JSON.stringify(S[hk]));
        else {
          if (!fast) {
            const cur = await store.get([hk]);
            if (cur === null) { dirty[hk] = true; failed = true; continue; } // облако не ответило — не пишем вслепую
            if (adoptNewer(hk, cur[hk])) adopted = true;
          }
          const ho = halfObj(hk);
          ok = await store.set(hk, JSON.stringify(ho));
          if (ok) Object.keys(ho).forEach((dd) => { const d = S.days[hk.slice(2, 8) + dd]; if (d) d.b = d.u || 0; });
        }
        if (!ok) { dirty[hk] = true; failed = true; }
      }
    })();
    try { await flushing; } finally { flushing = null; }
    if (failed) {
      saveFails++;
      if (saveFails === 3) toast('Облако Telegram не отвечает — сохраню, когда появится связь');
      clearTimeout(saveTimer); saveTimer = setTimeout(flush, Math.min(30000, 1500 * saveFails));
    } else saveFails = 0;
    if (adopted) { dataVer++; render(); }
  }
  // При возвращении в приложение подтягиваем изменения, сделанные на другом устройстве
  async function refreshFromCloud() {
    if (!S.loaded) return;
    const t = todayKey(), recent = [halfKey(t), halfKey(addDays(t, -16)), halfKey(addDays(t, -32))];
    const vals = await store.get(recent.concat(['read', 'settings', 'qg', 'hz']));
    if (!vals) return;
    let changed = false;
    recent.forEach((hk) => { if (vals[hk] && adoptNewer(hk, vals[hk])) changed = true; });
    if (vals.read) { try { const r = JSON.parse(vals.read); if (r && (!S.read || (r.u || 0) > (S.read.u || 0))) { S.read = r; changed = true; } } catch (e) {} }
    [['qg', 'g'], ['hz', 's']].forEach((x) => { if (!vals[x[0]] || dirty[x[0]]) return; try { const v = JSON.parse(vals[x[0]]); if (v && v[x[1]] && (v.u || 0) > (S[x[0]].u || 0)) { S[x[0]] = x[0] === 'hz' ? Object.assign({ rv: null }, v) : v; changed = true; } } catch (e) {} });
    if (vals.settings) { try { const cs = JSON.parse(vals.settings); (cs.pending || []).forEach((k) => { const p = S.set.pending || (S.set.pending = []); if (p.indexOf(k) < 0) p.push(k); }); } catch (e) {} }
    if (changed) { dataVer++; render(); }
  }
  async function loadAll() {
    try {
      let ks = await store.keys();
      if (!ks.length) { await new Promise((r) => setTimeout(r, 600)); ks = await store.keys(); }
      const want = ks.filter((k) => k === 'settings' || k === 'gam' || k === 'learn' || k === 'read' || k === 'qg' || k === 'hz' || k.indexOf('h_') === 0);
      const vals = {};
      for (let i = 0; i < want.length; i += 50) {
        let part = await store.get(want.slice(i, i + 50));
        for (let a = 0; part === null && a < 3; a++) { await new Promise((r) => setTimeout(r, 800 * (a + 1))); part = await store.get(want.slice(i, i + 50)); }
        if (part === null) { S.loadFailed = true; continue; }
        Object.assign(vals, part);
      }
      if (vals.settings) { try { S.set = Object.assign({}, DEFAULT_SET, JSON.parse(vals.settings)); } catch (e) {} }
      if (vals.read) { try { S.read = JSON.parse(vals.read) || null; } catch (e) {} }
      if (vals.qg) { try { const v = JSON.parse(vals.qg); if (v && Array.isArray(v.g)) S.qg = v; } catch (e) {} }
      if (vals.hz) { try { const v = JSON.parse(vals.hz); if (v && v.s) S.hz = Object.assign({ rv: null }, v); } catch (e) {} }
      if (vals.learn) { try { const v = JSON.parse(vals.learn); if (v && v.u) S.learn = Object.assign({ u: {}, xp: 0 }, v); } catch (e) {} }
      if (vals.gam) { try { S.gam = Object.assign({}, S.gam, JSON.parse(vals.gam)); S.gam.seen = S.gam.seen || {}; } catch (e) {} }
      Object.keys(vals).forEach((hk) => {
        if (hk.indexOf('h_') !== 0) return;
        let obj = {}; try { obj = JSON.parse(vals[hk]) || {}; } catch (e) {}
        const prefix = hk.slice(2, 8);
        Object.keys(obj).forEach((dd) => { const d = decodeDay(obj[dd]); d.b = d.u || 0; S.days[prefix + dd] = d; });
      });
    } catch (e) {}
  }

  /* ===== синхронизация с Google-таблицей и ботом =====
     Адрес скрипта хранится только в облаке Telegram пользователя, не в коде.
     Скрипт проверяет подпись Telegram (initData) и пускает только владельца. */
  const SYNC_FIRST = '20261017', SYNC_LAST = '20271231';
  const sync = { busy: false, timer: null, status: '', ver: {} };
  const canSync = () => !!(S.set.syncUrl && inTelegram && tg.initData);
  /* ===== сервер бота (Cloudflare): напоминания и отметки в Telegram для каждого пользователя =====
     Адрес задаётся в bot-config.js при выкладке сервера. Приложение отправляет расписание на 2 недели, настройки
     напоминаний и два последних дня; в ответ получает отметки, сделанные кнопками в боте, о которых ещё не знало. */
  const BOT = String(window.IBADA_BOT || '').replace(/\/$/, '');
  const bot = { busy: false, timer: null, status: '', chat: null };
  const canBot = () => !!(BOT && inTelegram && tg.initData && S.set.lat != null);
  function botSoon(ms) { if (!canBot()) return; clearTimeout(bot.timer); bot.timer = setTimeout(botSync, ms == null ? 3000 : ms); }
  async function botSync() {
    if (!canBot() || bot.busy || S.wiping) return;
    bot.busy = true;
    const t = todayKey(), days = {}, t0 = Date.now();
    [addDays(t, -1), t].forEach((k) => { days[k] = dayPayload(k); });
    try {
      const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(BOT + '/api/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ initData: tg.initData, schedule: buildSchedule(14), remind: S.set.remind, days, seen: S.set.botSeen || 0 }) }).then((x) => x.json()).finally(() => clearTimeout(to));
      if (r && r.ok) {
        let changed = false;
        Object.keys(r.f || {}).forEach((k) => { const d = ensureDay(k); Object.keys(r.f[k]).forEach((p) => { if (PRAYERS.some((x) => x.id === p) && d.f[p] !== r.f[k][p]) { d.f[p] = r.f[k][p]; changed = true; } }); if (changed) saveDay(k); });
        S.set.botSeen = t0; bot.status = 'ok'; bot.chat = r.chat !== false; saveSettings();
        if (changed) render();
      } else bot.status = r && r.error === 'closed' ? 'closed' : 'error';
    } catch (e) { bot.status = 'offline'; }
    bot.busy = false;
  }
  function markPending(k) {
    if (k >= addDays(todayKey(), -1)) botSoon();
    if (!S.set.syncUrl || k < SYNC_FIRST || k > SYNC_LAST) return;
    const p = S.set.pending || (S.set.pending = []);
    if (p.indexOf(k) < 0) { p.push(k); saveSettings(); }
    sync.ver[k] = (sync.ver[k] || 0) + 1;
    clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 2500);
  }
  function tzOffsetMs(date) {
    const tz = S.set.tz; if (!tz) return -date.getTimezoneOffset() * 60000;
    try {
      const o = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date).forEach((x) => { o[x.type] = x.value; });
      return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - Math.floor(date.getTime() / 1000) * 1000;
    } catch (e) { return -date.getTimezoneOffset() * 60000; }
  }
  function localTimeMs(k, hm) { const p = parseKey(k), x = String(hm || '21:30').split(':'); const guess = Date.UTC(p.y, p.m - 1, p.d, +x[0], +x[1]); return guess - tzOffsetMs(new Date(guess)); }
  function buildSchedule(n) {
    if (S.set.lat == null) return null;
    const t = todayKey(), days = [];
    for (let i = -1; i < (n || 7); i++) {
      const k = addDays(t, i), T = prayerTimes(k); if (!T) continue;
      const nf = fastingInfo(addDays(k, 1));
      const iq = {}; PRAYERS.forEach((p) => { const x = iqamaTime(k, p.id, T); if (x) iq[p.id] = +x; });
      days.push({ k, fajr: +T.fajr, sunrise: +T.sunrise, dhuhr: +T.dhuhr, asr: +T.asr, maghrib: +T.maghrib, isha: +T.isha, iq, fri: isFriday(k), ex: isExc(k) ? 1 : 0, summary: localTimeMs(k, (S.set.remind || {}).summaryTime), fastTomorrow: nf && nf.kind === 'rec' ? nf.text : '' });
    }
    return { tz: S.set.tz || (Intl.DateTimeFormat().resolvedOptions().timeZone || ''), days };
  }
  function dayPayload(k) { const d = getDay(k); return { u: d.u || 0, t: d.t, f: d.f, s: d.s, q: d.q || 0, w: d.w || 0, am: azDone(d, 'morning'), ae: azDone(d, 'evening'), sl: slProgress(d).all, pc: planPc(k), z: (d.z || []).slice(0, 16), p: d.p || '' }; }
  // в бота: привычки дня (джамаат сервер проверяет сам по своим отметкам), нафиль без джамаата, «только основа»
  function planPc(k) {
    const dp = dayPlan(k), jmH = dp.habits.find((x) => x.h.id === 'jm');
    return { v: 3, hn: dp.hn, hd: dp.habits.filter((x) => x.h.id !== 'jm' && x.ok).length, ex: dp.nafl.filter((x) => x.g !== 'jm').length, jm: jmH ? jmH.parts.map((x) => x.pr) : [], mn: dp.rest ? 1 : 0 };
  }
  async function postSync(body) {
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(S.set.syncUrl, { method: 'POST', body: JSON.stringify(Object.assign({ initData: tg.initData }, body)), signal: ctrl.signal, redirect: 'follow' });
      return await r.json();
    } finally { clearTimeout(to); }
  }
  function mergeDay(k, sd, union) {
    const d = ensureDay(k), before = encodeDay(Object.assign({}, d, { u: 0 }));
    if (union) {
      if (d.t === 'n' && sd.t !== 'n') d.t = sd.t;
      PRAYERS.forEach((p) => { if (!d.f[p.id] && sd.f[p.id]) d.f[p.id] = sd.f[p.id]; });
      Object.keys(sd.s || {}).forEach((x) => { d.s[x] = 1; });
      d.q = Math.max(d.q || 0, sd.q || 0); d.w = Math.max(d.w || 0, sd.w || 0);
      (sd.z || []).forEach((n, i) => { d.z[i] = Math.max(d.z[i] || 0, n || 0); });
      if (!d.p && sd.p) d.p = sd.p;
    } else {
      d.t = sd.t || 'n';
      PRAYERS.forEach((p) => { if (sd.f[p.id]) d.f[p.id] = sd.f[p.id]; else delete d.f[p.id]; });
      SUNNA_KEYS.forEach((x) => { if ((sd.s || {})[x]) d.s[x] = 1; else delete d.s[x]; });
      d.q = sd.q || 0; d.w = sd.w || 0;
      d.z = (sd.z || []).slice(0, 16); // все зикры (раньше обрезалось до 8 — терялся полный тахлиль)
      d.p = sd.p || '';
    }
    if (sd.am && !azDone(d, 'morning')) d.am = D.AZKAR.morning.map((a) => a.n);
    if (sd.ae && !azDone(d, 'evening')) d.ae = D.AZKAR.evening.map((a) => a.n);
    if (encodeDay(Object.assign({}, d, { u: 0 })) !== before) { d.u = nowSec(); saveLocal(k); }
  }
  async function syncNow(withPull) {
    if (!canSync() || sync.busy) return;
    sync.busy = true;
    const first = !S.set.lastSync;
    const snap = {};
    (S.set.pending || []).forEach((k) => { snap[k] = sync.ver[k] || 0; });
    const days = {};
    Object.keys(snap).forEach((k) => { days[k] = dayPayload(k); });
    const body = { schedule: buildSchedule(), remind: BOT ? Object.assign({}, S.set.remind, { off: true }) : S.set.remind, seen: S.set.lastPull || 0 };
    if (Object.keys(days).length && !first) body.days = days;
    if (withPull || first) { const from = addDays(todayKey(), -60); body.pull = { from: from < SYNC_FIRST ? SYNC_FIRST : from, to: todayKey() }; }
    const t0 = Date.now();
    try {
      const r = await postSync(body);
      if (!r || !r.ok) {
        sync.status = r && r.error === 'auth' ? 'Нет доступа. Проверьте BOT_TOKEN и OWNER_ID в свойствах скрипта.' : 'Ошибка таблицы: ' + ((r && r.error) || 'нет ответа');
      } else {
        const saved = {}; (r.saved || []).forEach((k) => { saved[k] = 1; });
        S.set.pending = (S.set.pending || []).filter((k) => !(saved[k] && (sync.ver[k] || 0) === snap[k]));
        if (r.days) {
          Object.keys(r.days).forEach((k) => {
            if (!first && (S.set.pending || []).indexOf(k) >= 0) return;
            mergeDay(k, r.days[k], first);
          });
        }
        if (first) {
          // первое подключение: объединили данные, теперь отправляем объединённое обратно
          const all = {};
          Object.keys(S.days).forEach((k) => { if (k >= SYNC_FIRST && k <= SYNC_LAST && k <= todayKey() && !isEmptyDay(S.days[k])) all[k] = dayPayload(k); });
          const r2 = Object.keys(all).length ? await postSync({ days: all }) : { ok: true };
          if (!r2 || !r2.ok) throw new Error((r2 && r2.error) || 'push');
          S.set.pending = [];
        }
        S.set.lastSync = Date.now();
        if (body.pull) S.set.lastPull = t0; // всё, что бот отметил до этого момента, приложение уже видело
        sync.status = 'ok';
        if ((S.set.pending || []).length) { clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 3000); }
      }
    } catch (e) {
      sync.status = 'Нет связи с таблицей. Проверьте адрес и интернет.';
    }
    sync.busy = false;
    saveSettings();
    render();
  }

  /* ===== иконки ===== */
  const I = {
    book: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5V19"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    checkSm: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    down: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="opacity:.75"><path d="m7 10 5 5 5-5"/></svg>',
    chev: '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    undo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    dots: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    reset: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.8L3 8"/><path d="M3 3v5h5"/></svg>',
    eyeOff: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 4.5 10 6-.4.6-1.3 1.8-2.6 3M6.4 7.4C4.4 8.7 2.9 10.6 2 12c1 1.5 5 6 10 6 1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    home: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M10 18h4"/><path d="M12 7v6M9 10h6"/></svg>',
    chevL: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
    expand: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    minus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>',
    moon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/></svg>',
    pin: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    bookmark: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    bookmarkOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
    // статусы: у каждого своя форма, не только цвет
    st: {
      none: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke-dasharray="2.2 3.2"/></svg>',
      mosque: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16M6.5 20v-5.5a5.5 5.5 0 0 1 11 0V20M12 9V5.5"/><circle cx="12" cy="4.2" r="1.2" fill="currentColor" stroke="none"/></svg>',
      juma: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16M6.5 20v-5.5a5.5 5.5 0 0 1 11 0V20M12 9V6.5"/><path d="M12 2.2l1.1 1.9-1.1 1.9-1.1-1.9z" fill="currentColor" stroke="none"/></svg>',
      jamaat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 19h16"/><circle cx="6.5" cy="13.5" r="1.9" fill="currentColor" stroke="none"/><circle cx="12" cy="13.5" r="1.9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.5" r="1.9" fill="currentColor" stroke="none"/><path d="M5 8.5c4.5-3 9.5-3 14 0"/></svg>',
      done: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
      qada: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.2h-4.2"/></svg>',
      missed: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/></svg>'
    },
    fin: '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="8" y="8" width="12" height="12" fill="var(--bg)"/><rect x="8" y="8" width="12" height="12" transform="rotate(45 14 14)" fill="var(--bg)"/><rect x="8" y="8" width="12" height="12"/><circle cx="14" cy="14" r="2.2" fill="currentColor" stroke="none"/></svg>',
    finMoon: '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M17.5 5.5a9 9 0 1 0 5 13.6A7.2 7.2 0 1 1 17.5 5.5z" fill="currentColor"/></svg>',
    sprout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 5-3 8-8 7z"/><path d="M12 14c0-3-2.5-5.5-7-5.5 0 4 2.5 6.5 7 5.5z"/></svg>',
    spark: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0l1.4 4.6L12 6 7.4 7.4 6 12 4.6 7.4 0 6l4.6-1.4z" fill="currentColor"/></svg>',
    star8: '<svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="var(--gold)" stroke-width="1.1" aria-hidden="true"><rect x="9" y="9" width="22" height="22"/><rect x="9" y="9" width="22" height="22" transform="rotate(45 20 20)"/></svg>',
    g: {
      fajr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 8V5M5.8 11.2 4.4 9.8M18.2 11.2l1.4-1.4"/></svg>',
      dhuhr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
      asr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M3 19h18M12 4v2M5.6 7.6 7 9M18.4 7.6 17 9"/></svg>',
      maghrib: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 4v5M9.5 7 12 9.5 14.5 7"/></svg>',
      isha: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/></svg>'
    },
    tab: {
      home: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21v-9a6 6 0 0 1 12 0v9M3.5 21h17M12 6V3M10 21v-4a2 2 0 0 1 4 0v4"/></svg>',
      quran: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"/></svg>',
      zikr: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="10.5" r="6.5" stroke-width="3" stroke-dasharray="0.1 3.3"/><path d="M12 17v4" stroke-width="1.7"/></svg>',
      progress: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 20h16M7 16v-4M12 16V8M17 16v-6"/></svg>',
      more: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.6"/></svg>'
    }
  };
  const ring = (v, size, r, sw, color) => {
    const C = 2 * Math.PI * r, dash = (clamp(v || 0, 0, 1) * C).toFixed(1);
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--track)" stroke-width="' + sw + '"/>' + (v > 0.005 ? '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + (color || 'var(--gold)') + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + C.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' : '') + '</svg>';
  };

  // знак дня (v3.0): пять дуг — фарды; в центре — сколько фардов, после основы — привычки, по плану — галочка; ✦ — нафиль
  function dayBadge(dp, size) {
    const c = size / 2, r = c - 4, sw = 4.5, C = 2 * Math.PI * r, seg = C / 5, gap = 5;
    let arcs = '';
    for (let i = 0; i < 5; i++) { const on = i < dp.fd; arcs += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + (on ? 'var(--emerald)' : 'var(--track)') + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + (seg - gap).toFixed(1) + ' ' + (C - seg + gap).toFixed(1) + '" transform="rotate(' + (-90 + i * 72 + (gap / C) * 180) + ' ' + c + ' ' + c + ')"/>'; }
    const mid = dp.complete ? '<span class="db-ok">' + I.st.done + '</span>' : dp.saved ? '<span class="num db-h">' + dp.hd + '/' + dp.hn + '</span>' : '<span class="num">' + dp.fd + '/5</span>';
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' + arcs + '</svg>' + mid + (dp.ex ? '<i class="db-star">✦</i>' : '');
  }

  /* ===== экраны ===== */
  // первый запуск: «что вы уже делаете постоянно» — это и есть привычки
  const ONB = [
    ['fajrSunna', 'Сунна Фаджра', '2 ракаата перед утренним намазом', ['fajrSunna']],
    ['ratib', 'Сунна при всех намазах', '12 ракаатов: до и после Зухра, после Магриба и Иши', ['fajrSunna', 'dhuhrBefore', 'dhuhrAfter', 'maghribAfter', 'ishaAfter']],
    ['after', 'Азкары после намаза', 'Истигфар, 33 · 33 · 34, аят аль-Курси', ['fajrAzkar', 'dhuhrAzkar', 'asrAzkar', 'maghribAzkar', 'ishaAzkar']],
    ['amae', 'Утренние и вечерние азкары', 'После Фаджра и после Асра', ['am', 'ae']],
    ['sl', 'Азкары перед сном', 'Аят аль-Курси, три суры, 33 · 33 · 34', ['sl']],
    ['witr', 'Витр', 'После Иши, до рассвета', ['witr']],
    ['quran', 'Чтение Корана', 'Хотя бы страница в день', ['quran']],
    ['jm', 'Фаджр в мечети или джамаатом', 'Остальные намазы можно добавить потом', ['jm_fajr']],
    ['duha', 'Духа', 'После восхода, до Зухра', ['duha']],
    ['qiyam', 'Тахаджуд', 'Ночной намаз, от двух ракаатов', ['qiyam']],
    ['zikr', 'Зикры', '100 в день — количество можно поменять', ['zikr']],
    ['sadaqa', 'Садака', 'Любое пожертвование или доброе дело', ['sadaqa']]
  ];
  const onbItems = () => { const out = []; ONB.forEach((o) => { if ((S.onbPick || {})[o[0]]) o[3].forEach((id) => { if (out.indexOf(id) < 0) out.push(id); }); }); return out; };
  function vOnboarding() {
    const pick = S.onbPick || {}, n = myHabits(onbItems()).length;
    return '<div class="onb-arch"><svg width="280" height="248" viewBox="0 0 280 248" aria-hidden="true">' +
      '<g fill="#fff"><circle cx="70" cy="70" r="1.2" opacity=".8"/><circle cx="104" cy="42" r=".9" opacity=".6"/><circle cx="206" cy="58" r="1.1" opacity=".7"/><circle cx="230" cy="110" r=".8" opacity=".5"/><circle cx="52" cy="128" r=".9" opacity=".5"/><circle cx="150" cy="30" r=".8" opacity=".6"/></g>' +
      '<g fill="none" stroke="#E6BE6E" stroke-width="1" opacity=".18" transform="translate(140 118)"><rect x="-70" y="-70" width="140" height="140"/><rect x="-70" y="-70" width="140" height="140" transform="rotate(45)"/><circle r="46"/></g>' +
      '<path d="M176 64a26 26 0 1 0 20 42 21 21 0 1 1-20-42z" fill="#F2D38E"/>' +
      '<g fill="#070B16"><path d="M0 248V214h44v34z"/><path d="M58 248v-58h6v-10l4-8 4 8v10h6v58z"/><path d="M86 248v-30c0-26 24-40 54-48 30 8 54 22 54 48v30z"/><path d="M136 170v-14l4-6 4 6v14z"/><path d="M202 248v-58h6v-10l4-8 4 8v10h6v58z"/><path d="M236 248V220h44v28z"/></g></svg></div>' +
      '<div style="text-align:center;display:flex;flex-direction:column;gap:6px;align-items:center"><h1 class="h1" style="font-size:48px">Ибада</h1><p class="sub" style="margin:0;font-size:15px;line-height:1.5;max-width:320px">Время намазов, Коран, азкары и тасбих — и честный учёт вашего поклонения</p></div>' +
      // v3.10: вопрос о поле — женщине сразу включается женский режим («Без намаза» в дни хайда и нифаса)
      '<div class="col" style="gap:8px;margin-top:4px"><div class="eyebrow" style="padding:0">Пол</div><div class="seg onb-who" role="group" aria-label="Пол">' + [['0', 'Мужчина'], ['1', 'Женщина']].map((x) => '<button class="' + (S.onbWho === x[0] ? 'on' : '') + '" data-a="onbWho" data-v="' + x[0] + '" aria-pressed="' + (S.onbWho === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' +
      (S.onbWho === '1' ? '<div class="small sub onb-fem">' + I.check + '<span>Включим женский режим: в дни месячных и после родов отметьте «Без намаза» — счёт дней не прервётся.</span></div>' : '') + '</div>' +
      '<div class="col" style="gap:4px;margin-top:6px"><div class="eyebrow" style="padding:0">Ваши цели на день</div><div class="small sub" style="line-height:1.5">Что вы хотите делать каждый день? Начните с малого — постоянное лучше большого.</div></div>' +
      '<div class="card list onb-list"><div class="li onb-r on" aria-disabled="true"><span class="li-c"><span class="li-t">Пять фардов</span><span class="li-m">Основа — всегда</span></span><span class="radio">' + I.checkSm + '</span></div>' +
      ONB.map((o) => '<button class="li onb-r' + (pick[o[0]] ? ' on' : '') + '" data-a="onbPick" data-v="' + o[0] + '" aria-pressed="' + !!pick[o[0]] + '"><span class="li-c"><span class="li-t">' + o[1] + '</span><span class="li-m">' + o[2] + '</span></span><span class="radio">' + (pick[o[0]] ? I.checkSm : '') + '</span></button>').join('') + '</div>' +
      '<button class="btn gold block" data-a="onbStart" style="min-height:56px;font-size:17px;margin-top:4px">' + (n ? 'Начать · ' + n + ' ' + plural(n, 'цель', 'цели', 'целей') : 'Начать с пяти фардов') + '</button>' +
      '<div class="small sub" style="text-align:center">Цели и количество можно поменять в любой момент: «Мои цели на день → настроить». Без рекламы и регистрации.</div>';
  }


  function dayNote(k) {
    const h = hijri(k);
    if (h.m === 9) return 'Рамадан · ' + h.d + '-й день' + (h.d >= 20 ? ' · последние десять ночей' : '');
    if (h.m === 10 && h.d === 1) return 'Ид аль-Фитр мубарак';
    if (h.m === 12 && h.d === 10) return 'Ид аль-Адха мубарак';
    if (h.m === 12 && h.d >= 11 && h.d <= 13) return 'Дни ташрика';
    if (h.m === 12 && h.d <= 9) return 'Первые десять дней зуль-хиджжа';
    if (isFriday(k)) return 'Джума мубарак';
    const f = fastingInfo(k);
    if (f && f.kind === 'rec' && !/Понедельник|Четверг/.test(f.text)) return f.text + ' · желательный пост';
    return '';
  }
  /* ===== Ибада 2.0: экран «Сегодня» =====
     Три блока: карточка текущего намаза (единственное место, где есть небо), пять намазов с одной отметкой и «Сегодня ещё».
     Подробности намаза (статус и сунна) открываются по нажатию на строку. */
  const NM = (k, id) => (id === 'dhuhr' && isFriday(k) ? 'Джума' : PRAYERS.find((p) => p.id === id).name);
  const NM_ACC = (k, id) => (id === 'dhuhr' && isFriday(k) ? 'Джуму' : NM(k, id)); // «Отметить Джуму»
  const ST_SHORT = { mosque: 'в мечети', jamaat: 'джамаатом', juma: 'в мечети', done: 'совершён', qada: 'восполнен', missed: 'пропущен' };
  const SUNNA_FULL = {
    fajrSunna: ['Сунна до намаза', '2 ракаата'], fajrAzkar: ['Азкары после намаза', ''],
    dhuhrBefore: ['Сунна до намаза', '4 ракаата'], dhuhrAfter: ['Сунна после намаза', '2 ракаата'], dhuhrAzkar: ['Азкары после намаза', ''],
    asrAzkar: ['Азкары после намаза', ''], maghribAfter: ['Сунна после намаза', '2 ракаата'], maghribAzkar: ['Азкары после намаза', ''],
    ishaAfter: ['Сунна после намаза', '2 ракаата'], ishaAzkar: ['Азкары после намаза', '']
  };
  function skyOpts() {
    const h = hijri(todayKey());
    return { lat: S.set.lat != null ? S.set.lat : 40, lng: S.set.lng != null ? S.set.lng : -new Date().getTimezoneOffset() / 4, ten: h.m === 9 && h.d >= 20, fixed: S.set.sky === 'night' || S.set.sky === 'day' ? S.set.sky : '' };
  }
  function heroSky() {
    const st = window.IbadaSky && window.IbadaSky.card ? window.IbadaSky.card(skyOpts()) : null;
    if (!st) return '<span class="hs" aria-hidden="true" style="background:linear-gradient(180deg,#0D1838 0%,#1E2A55 100%)"><span class="hs-veil"></span></span>';
    // v3.0.6: в тёмной теме небо не «горит» на тёмном экране — светлые цвета уводим в глубину (оттенок часа сохраняется),
    // а низ карточки растворяется в тёмной поверхности, как небо в окне вечернего зала
    const dark = !document.documentElement.classList.contains('light');
    const deep = (hx, i) => {
      const n = parseInt(hx.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255], L = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
      const t = clamp((L - 0.1) * 1.25, 0, 0.66) + i * 0.04, avg = (c[0] + c[1] + c[2]) / 3, base = [9, 14, 30];
      return '#' + c.map((v, j) => clamp(Math.round((avg + (v - avg) * 1.2) * (1 - t) + base[j] * t), 0, 255).toString(16).padStart(2, '0')).join('');
    };
    const C = dark ? st.c.map(deep) : st.c;
    // низ уходит не в серый, а в тёмный тон горизонта: у Асра и Магриба остаётся тёплый отсвет
    const horizon = (hx) => { const n = parseInt(hx.slice(1), 16); return 'rgb(' + [n >> 16 & 255, n >> 8 & 255, n & 255].map((v, j) => Math.round(v * 0.5 + [10, 15, 31][j] * 0.5)).join(',') + ')'; };
    if (dark && st.glow) st.glow.op = +(st.glow.op * 0.62).toFixed(2);
    return '<span class="hs' + (dark ? ' hs-deep' : '') + '" aria-hidden="true" style="background:linear-gradient(180deg,' + C[0] + ' 0%,' + C[1] + ' 58%,' + C[2] + ' 100%)">' +
      (st.starsSvg ? '<span class="hs-stars" style="opacity:' + st.stars + '">' + st.starsSvg + '</span>' : '') +
      (st.glow ? '<span class="hs-sun' + (st.glow.low ? ' low' : '') + '" style="left:' + (st.glow.x * 100).toFixed(1) + '%;top:' + (st.glow.y * 100).toFixed(1) + '%;opacity:' + st.glow.op.toFixed(2) + '"></span>' : '') +
      (st.moon ? '<span class="hs-moon">' + st.moon + '</span>' : '') + '<span class="hs-veil"></span>' + (dark ? '<span class="hs-fade" style="--hz:' + horizon(C[2]) + '"></span>' : '') + '</span>';
  }
  // Дуга дня: пять намазов на равных местах, точка — «сейчас» между ними
  function heroArc2(k, sk) {
    const ids = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], T = sk.T, now = sk.now;
    const X0 = 14, X1 = 336, Y = (x) => 60 - 50 * Math.sin(Math.PI * (x - X0) / (X1 - X0)), mx = (i) => 35 + i * 70;
    let nx;
    if (now < T.fajr) nx = X0 + 8;
    else if (now >= T.isha) nx = Math.min(X1 - 4, mx(4) + 12);
    else { let i = 0; while (i < 3 && now >= T[ids[i + 1]]) i++; nx = mx(i) + 70 * clamp((now - T[ids[i]]) / (T[ids[i + 1]] - T[ids[i]]), 0, 1); }
    const path = (a, b) => { let s = 'M' + a.toFixed(1) + ' ' + Y(a).toFixed(1); for (let x = a + 6; x < b; x += 6) s += 'L' + x.toFixed(1) + ' ' + Y(x).toFixed(1); return s + 'L' + b.toFixed(1) + ' ' + Y(b).toFixed(1); };
    const marks = ids.map((id, i) => { const x = mx(i), past = now >= T[id]; return '<circle cx="' + x + '" cy="' + Y(x).toFixed(1) + '" r="4" ' + (past ? 'fill="#fff"' : 'fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.5"') + '/>'; }).join('');
    const night = now < T.fajr || now >= T.maghrib;
    return '<svg class="h-arc" viewBox="0 0 350 66" aria-hidden="true"><path d="' + path(X0, X1) + '" fill="none" stroke="#fff" stroke-opacity=".36" stroke-width="1.5" stroke-dasharray="3 5" stroke-linecap="round"/>' +
      (nx > X0 + 1 ? '<path d="' + path(X0, nx) + '" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' : '') + marks +
      '<circle cx="' + nx.toFixed(1) + '" cy="' + Y(nx).toFixed(1) + '" r="9" fill="' + (night ? 'rgba(233,236,247,.25)' : 'rgba(255,243,207,.35)') + '"/><circle cx="' + nx.toFixed(1) + '" cy="' + Y(nx).toFixed(1) + '" r="6" fill="' + (night ? '#E9ECF7' : '#FFF3CF') + '" stroke="#fff" stroke-width="2"/></svg>' +
      '<div class="h-lbl">' + ids.map((id) => '<span' + (sk.current === id ? ' class="on"' : '') + '>' + NM(k, id) + '<b class="num">' + fmtTime(T[id]) + '</b></span>').join('') + '</div>';
  }
  function vHero2(k, d) {
    const sk = skyState();
    if (!sk) {
      return '<section class="hero2" aria-label="Время намазов">' + heroSky() + '<span class="h-eb">Время намазов</span><span class="h-name">Где вы?</span><span class="h-line">Укажите город — приложение рассчитает время намазов и киблу</span>' +
        '<div class="h-act"><button class="btn white block" data-a="locate">' + I.pin + 'Определить автоматически</button><button class="btn glass block" data-a="sheet" data-v="city">Выбрать город</button></div></section>';
    }
    const lvl = S.set.level, detailed = S.set.detailed && lvl !== 'start';
    const cur = sk.current, curSt = cur ? d.f[cur] : null;
    const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const endOf = (id) => (id === 'fajr' ? sk.T.sunrise : id === 'isha' ? sk.nextTime : sk.T[order[order.indexOf(id) + 1]]);
    const iqLine = (id) => { const q = iqamaTime(k, id, sk.T); return q && q > sk.now ? ' · икама ' + fmtTime(q) : ''; };
    let ram = '';
    const h = hijri(k);
    if (h.m === 9) { const after = sk.now >= sk.T.maghrib, T2 = after ? prayerTimes(addDays(k, 1)) : sk.T; if (T2) ram = '<span class="h-ram num">Сухур до ' + fmtTime(T2.fajr) + ' · ифтар ' + fmtTime(T2.maghrib) + (after ? ' · завтра' : '') + '</span>'; }
    let top, act;
    if (cur && !curSt) {
      const end = endOf(cur);
      top = '<span class="h-eb">Сейчас</span><span class="h-name">' + NM(k, cur) + '</span><span class="h-line num">Осталось ' + untilText(end - sk.now) + ' · до ' + fmtTime(end) + iqLine(cur) + '</span>';
      act = '<button class="btn white block h-main" data-a="' + (detailed ? 'sheet' : 'quick') + '" data-v="' + (detailed ? 'status:' : '') + cur + '">' + I.check + 'Отметить ' + NM_ACC(k, cur) + '</button>';
    } else {
      const nx = sk.next;
      top = '<span class="h-eb">' + (!cur && lvl !== 'start' ? 'Время духа · далее' : 'Далее') + '</span><span class="h-name">' + NM(nx.id === 'fajr' && sk.now > sk.T.isha ? addDays(k, 1) : k, nx.id) + '</span><span class="h-line num">Через ' + untilText(sk.nextTime - sk.now) + ' · в ' + fmtTime(sk.nextTime) + iqLine(nx.id) + '</span>';
      if (cur && curSt) act = '<button class="h-chip" data-a="sheet" data-v="status:' + cur + '" aria-label="' + NM(k, cur) + ': ' + ST_SHORT[curSt] + '. Изменить"><span class="ck2 st-' + curSt + '">' + I.st[curSt] + '</span>' + NM(k, cur) + ' · ' + ST_SHORT[curSt] + '</button>';
      else if (!cur && planFor(k).duha > 0) act = '<button class="h-chip" data-a="sunna" data-v="duha" aria-pressed="' + !!d.s.duha + '"><span class="ck2' + (d.s.duha ? ' st-done' : '') + '">' + (d.s.duha ? I.st.done : '') + '</span>' + (d.s.duha ? 'Духа-намаз совершён' : 'Отметить духа-намаз') + '</button>';
      else act = '<span class="h-hint">' + (cur ? '' : 'Время между восходом и Зухром') + '</span>';
    }
    return '<section class="hero2" aria-label="Текущий намаз" data-cur="' + (cur || '-') + '">' + heroSky() + top + ram + heroArc2(k, sk) + '<div class="h-act">' + act + '</div></section>';
  }

  function prRow(k, pr, d, T, sk, detailed, plan) {
    const st = d.f[pr.id], now = !!(sk && sk.current === pr.id);
    const name = pr.id === 'dhuhr' && isFriday(k) ? (st === 'juma' ? 'Джума' : st ? 'Зухр' : 'Зухр / Джума') : pr.name;
    const meta = [];
    if (T) meta.push(fmtTime(T[pr.id]));
    if (st) meta.push(ST_SHORT[st]);
    else if (now && T) { const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], i = order.indexOf(pr.id); const end = pr.id === 'fajr' ? T.sunrise : pr.id === 'isha' ? sk.nextTime : T[order[i + 1]]; if (end) meta.push('до ' + fmtTime(end)); }
    else { const iq = T ? iqamaTime(k, pr.id, T) : null; meta.push(iq ? 'икама ' + fmtTime(iq) : pr.rak); }
    const subs = detailed ? PER_PRAYER[pr.id].filter((x) => plan[x[0]] > 0) : [];
    const subsOn = subs.filter((x) => d.s[x[0]]).length;
    // «сунна 2 из 2» читалось как ракааты: называем, что именно считаем
    const hasAz = subs.some((x) => /Azkar/.test(x[0])), hasSn = subs.some((x) => !/Azkar/.test(x[0]));
    if (subsOn) meta.push('<span title="' + (hasAz && hasSn ? 'Сунна и азкары' : hasAz ? 'Азкары' : 'Сунна') + ' при намазе: ' + subsOn + ' из ' + subs.length + '">' + (hasSn ? 'сунна' : 'азкары') + ' ✓' + subsOn + '/' + subs.length + '</span>');
    const label = name + ': ' + (st ? ST_SHORT[st] : 'не отмечен') + (detailed ? '. Открыть' : st && st !== 'missed' ? '. Снять отметку' : '. Отметить');
    return '<button class="pr2' + (now ? ' now' : '') + '" data-id="' + pr.id + '" data-a="' + (detailed ? 'sheet' : 'quick') + '" data-v="' + (detailed ? 'status:' : '') + pr.id + '" aria-label="' + label + '">' +
      '<span class="pr2-i">' + I.g[pr.id] + '</span><span class="li-c"><span class="li-t">' + name + (now ? '<span class="badge">сейчас</span>' : '') + '</span><span class="li-m num">' + meta.join(' · ') + '</span></span>' +
      '<span class="ck2' + (st ? ' st-' + st : now ? ' now' : '') + '">' + (st ? I.st[st] : '') + '</span></button>';
  }

  // строка одного дела каталога (для «Моих привычек» и листа «Все нафиль»); tag — пометка справа от названия
  function naflRow(id, k, d, tag) {
    let x = PIX[id]; if (!x) return '';
    const fr = friS(id, k); if (fr) x = Object.assign({}, x, { t: fr[0], m: fr[1] });
    const isToday = k === todayKey(), sk = isToday ? skyState() : null;
    const ck = (on, cls) => '<span class="ck2' + (on ? ' st-done' : cls ? ' ' + cls : '') + '">' + (on ? I.st.done : '') + '</span>';
    const T = (t) => t + (tag ? ' <span class="hb-tag">' + tag + '</span>' : '');
    const item = (act, val, t, m, right, extra) => '<button class="li" data-a="' + act + '"' + (val !== '' ? ' data-v="' + val + '"' : '') + (extra || '') + '><span class="li-c"><span class="li-t">' + T(t) + '</span>' + (m ? '<span class="li-m">' + m + '</span>' : '') + '</span>' + right + '</button>';
    // v3.0.2: справа у любого дела одно и то же — кружок: галочка, когда сделано, иначе кольцо с числом
    const meter = (v, frac) => rg(v, frac);
    let html = '';
    if (x.g === 'jm') {
      const st = d.f[x.pr];
      html = item('sheet', 'status:' + x.pr, x.t, st ? (JM[st] ? LBL[st] : LBL[st] + ' · не джамаатом') : 'Намаз ещё не отмечен', ck(!!JM[st]));
    } else if (id === 'am' || id === 'ae') {
      const az = id === 'am' ? 'morning' : 'evening', list = D.AZKAR[az], cnt = id === 'am' ? d.am : d.ae, got = list.filter((a, i) => (cnt[i] || 0) >= a.n).length, all = got === list.length;
      html = item('zikr', 'azkar:' + az, x.t, x.m + (all ? ' · прочитаны' : ''), all ? ck(true) : meter(got + '/' + list.length, got / list.length));
    } else if (id === 'sl') {
      const sd = getDay(isToday ? sleepKey() : k), P = slProgress(sd);
      html = item('sleepAz', '', x.t, P.all ? 'Прочитаны · спокойной ночи' : (slMin() ? 'Минимум: ' : '') + 'Аят аль-Курси, три суры, 33 · 33 · 34', P.all ? ck(true) : meter(P.done + '/' + P.total, P.total ? P.done / P.total : 0));
    } else if (id === 'quran') {
      // v3.2: Коран считается аятами — по ходу чтения в разделе «Коран» или вручную в листе
      const v = d.ay || 0, goal = goalOf('quran'), ok = v >= goal, ql = S.set.qlast;
      html = '<div class="li li-cnt"><button class="cnt-main" data-a="sheet" data-v="cnt:quran" aria-label="' + x.t + ': ' + v + ' из ' + goal + ' аятов. Подробнее и цель"><span class="li-c"><span class="li-t">' + T(x.t) + '</span><span class="li-m num' + (ok ? ' ok' : '') + '">' + (ok ? v + ' ' + plural(v, 'аят', 'аята', 'аятов') + ' · цель выполнена' : v + ' из ' + goal + ' ' + ofN(goal, 'аята', 'аятов')) + (ql ? ' · ' + D.SURAH_RU[ql.s - 1] + ', ' + ql.a : '') + '</span></span></button>' +
        '<span class="cnt-ring" aria-hidden="true">' + (ok ? '<span class="ck2 st-done">' + I.st.done + '</span>' : meter(v + '/' + goal, v / goal)) + '</span>' +
        '<button class="cnt-plus cnt-read" data-a="readQ" aria-label="Читать Коран с того места, где остановились">' + DICON.quran + '</button></div>';
    } else if (id === 'qiyam' || id === 'wudu') {
      // v3.0.3: строка остаётся на месте; кружок — «+2 ракаата» / «+1», касание строки — пояснение, «−» и цель на день
      const G = DGOAL[id], v = (id === 'qiyam' ? d.q : d.w) || 0, goal = goalOf(id), ok = v >= goal, unit = ofN(goal, G.g[0], G.g[1]);
      html = '<div class="li li-cnt"><button class="cnt-main" data-a="sheet" data-v="cnt:' + id + '" aria-label="' + x.t + ': ' + v + ' из ' + goal + '. Подробнее и цель"><span class="li-c"><span class="li-t">' + T(x.t) + '</span><span class="li-m num' + (ok ? ' ok' : '') + '">' + (ok ? v + ' ' + plural(v, G.u[0], G.u[1], G.u[2]) + ' · цель выполнена' : v + ' из ' + goal + ' ' + unit + (id === 'qiyam' ? ' · по два' : '')) + '</span></span></button>' +
        // v3.0.7: явный «+» рядом с кольцом; у дуа после омовения на пятом разе «+» гаснет
        '<span class="cnt-ring" aria-hidden="true">' + (v >= goal && v > 0 ? '<span class="ck2 st-done">' + I.st.done + '</span>' : meter(v + '/' + goal, v / goal)) + '</span>' +
        '<button class="cnt-plus" data-a="step" data-v="' + id + ':' + G.step + ':' + G.cap + '" aria-label="' + x.t + ': добавить ' + G.step + '"' + (v >= G.cap ? ' disabled' : '') + '>' + I.plus + (G.step > 1 ? '<b class="num">' + G.step + '</b>' : '') + '</button></div>';
    } else if (id === 'zikr') {
      const total = zTotal(d);
      // v3.2: у каждого зикра своё количество; в строке — сколько зикров выполнено и какой следующий
      const L = zikrList(), got = L.filter((z) => ((d.z || [])[z.i] || 0) >= z.n), next = L.find((z) => ((d.z || [])[z.i] || 0) < z.n);
      if (!L.length) html = item('zikr', 'tasbih', x.t, total >= 100 ? total + ' ' + plural(total, 'зикр', 'зикра', 'зикров') + ' · цель выполнена' : total + ' из 100 · любые зикры', total >= 100 ? ck(true) : meter(total + '/100', total / 100));
      else html = item('zikr', 'tasbih', x.t, next ? next.z.short + ' ' + ((d.z || [])[next.i] || 0) + ' из ' + next.n + (L.length > 1 ? ' · выполнено ' + got.length + ' из ' + L.length : '') : 'Все ' + L.length + ' ' + plural(L.length, 'зикр', 'зикра', 'зикров') + ' выполнены', !next ? ck(true) : meter(got.length + '/' + L.length, got.length / Math.max(1, L.length)));
    } else if (id === 'fast') {
      const fi = fastingInfo(k), lab = { fast: 'Постился', qada: 'Каза поста', missed: 'Пост пропущен' }[d.p];
      html = item('sheet', 'fast', 'Пост', lab ? lab + (fi ? ' · ' + fi.text.toLowerCase() : '') : (fi ? fi.text : 'Желательный пост'), d.p === 'missed' ? '<span class="ck2 st-missed">' + I.st.missed + '</span>' : ck(d.p === 'fast' || d.p === 'qada'));
    } else {
      const on = !!d.s[id];
      html = item('sunna', id, x.t, x.m || '', ck(on), ' aria-pressed="' + on + '"');
    }
    return withHd(html, fr ? fr[2] : id, x.t, dIcon(id));
  }
  // строка привычки: одно дело — как есть; несколько (ратибат, азкары после намаза, джамаат) — сводка, касание открывает список
  const MODE_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  function habitRow(H, k, d, tag) {
    if (H.parts.length === 1) return naflRow(H.parts[0].id, k, d, tag);
    const sub = H.h.id === 'jm' || H.h.id === 'ratib' || H.h.id === 'after' ? H.parts.map((p) => (p.ok(d, k) ? '✓ ' : '') + NM(k, p.pr || 'dhuhr') + (p.id === 'dhuhrBefore' ? ' до' : p.id === 'dhuhrAfter' ? ' после' : '')).join(' · ') : H.parts.map((p) => (p.ok(d, k) ? '✓ ' : '') + p.t).join(' · ');
    const right = H.ok ? '<span class="ck2 st-done">' + I.st.done + '</span>' : rg(H.done + '/' + H.total, H.done / H.total);
    return '<div class="li hx">' + hdBtn(H.h.hd || HD_OF[H.parts[0].id], H.h.t, DICON[H.h.id]) + '<button class="hx-main" data-a="sheet" data-v="habit:' + H.h.id + '"><span class="li-c"><span class="li-t">' + H.h.t + (tag ? ' <span class="hb-tag">' + tag + '</span>' : '') + '</span><span class="li-m">' + sub + '</span></span>' + right + '</button></div>';
  }
  // главная (v3.0): мои привычки, проба и вход в «Все нафиль»
  function vTodayMore(k, d, plan, lvl, isToday) {
    const dp = dayPlan(k), out = [];
    const order = (H) => { const x = H.parts[0]; return x.pr ? ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].indexOf(x.pr) * 10 : ({ am: 5, fast: 1, duha: 8, quran: 15, ae: 25, sadaqa: 30, zikr: 32, wudu: 34, kahf: 12, ghusl: 11, witr: 45, qiyam: 46, sl: 48 }[x.id] || 35); };
    const hs = dp.habits.slice().sort((a, b) => order(a) - order(b));
    let html = hs.map((H) => habitRow(H, k, d, '')).join('');
    if (dp.trial) html += habitRow(dp.trial, k, d, 'пробую · день ' + Math.min(trialDay(trialSt(), k), TRIAL_DAYS) + ' из ' + TRIAL_DAYS);
    if (!hs.length && !dp.trial) html += '<button class="li" data-a="sheet" data-v="plan"><span class="li-c"><span class="li-t">' + (dp.rest ? 'Сегодня — только основа' : 'Поставьте цели на день') + '</span><span class="li-m">' + (dp.rest ? 'Цели отдыхают. Главное — пять намазов' : 'Что вы хотите делать каждый день: сунна, азкары, Коран, тахаджуд…') + '</span></span><span class="li-chev">' + I.chev + '</span></button>';
    const modeName = { n: 'Обычный день', m: 'Только основа', t: 'В пути', s: 'Болезнь', h: 'Без намаза' }[dp.mode] || 'Обычный день';
    html += '<div class="li hx"><span class="hx-i" aria-hidden="true">' + MODE_ICON + '</span><button class="hx-main" data-a="sheet" data-v="dayMode" aria-label="Режим дня: ' + modeName + '. Сменить"><span class="li-c"><span class="li-t">Режим дня</span><span class="li-m">' + (dp.mode === 'n' ? 'Если день тяжёлый, вы в пути или болеете' : dp.mode === 'm' ? 'Цели отдыхают, главное — пять намазов' : dp.mode === 't' ? 'В пути часть сунны можно оставить' : 'Только фарды, насколько получается') + '</span></span><span class="li-tag">' + modeName + '</span></button></div>';
    const meta = dp.hn ? dp.hd + ' из ' + dp.hn : '';
    out.push('<section class="sec" aria-label="Мои цели на день"' + (dp.hn && dp.hd >= dp.hn ? ' data-goals="all"' : '') + '><div class="sec-h"><h2 class="h2">Мои цели на день</h2><button class="sec-link" data-a="sheet" data-v="plan">' + (meta ? meta + ' · ' : '') + 'настроить</button></div><div class="card list">' + html + '</div></section>');
    // все нафиль: что отмечено сегодня вне привычек
    const names = dp.nafl.map((x) => x.g === 'jm' ? NM(k, x.pr) + ' джамаатом' : x.t);
    out.push('<section class="sec" aria-label="Нафиль"><div class="card list">' + (isToday && !dp.rest ? taskRow(k, d) : '') + '<button class="li" data-a="sheet" data-v="nafl"><span class="hb-star' + (dp.ex ? ' on' : '') + '" aria-hidden="true">✦</span><span class="li-c"><span class="li-t">Все нафиль</span><span class="li-m">' + (dp.ex ? 'Сегодня: ' + names.join(', ') : 'Отметьте любое добровольное поклонение: духа, садака, Коран, тахаджуд…') + '</span></span>' + (dp.ex ? '<span class="li-tag num">' + dp.ex + '</span>' : '') + '<span class="li-chev">' + I.chev + '</span></button></div></section>');
    return out.join('');
  }

  // возвращение после тяжёлых дней и предложение внести постоянное дело в план
  function vPlanCards(k) {
    const card = (eb, t, m, q, acts) => '<section class="card pc-card" aria-label="' + eb + '"><span class="pc-eb">' + eb + '</span><span class="pc-t">' + t + '</span><span class="pc-m">' + m + '</span>' + (q ? '<span class="pc-q">' + q + '</span>' : '') + '<div class="pc-act">' + acts + '</div></section>';
    if (returnDue()) return card('С возвращением', 'Вернуться важнее, чем не оступаться', 'Последние дни были тяжёлыми. Сегодня можно оставить только основу — пять намазов, а цели вернуть, когда станет легче.', STEADY_HADITH[0] + ' · ' + STEADY_HADITH[1],
      '<button class="btn gold" data-a="dayMode" data-v="m">Только основа</button><button class="btn ghost" data-a="retKeep">Как обычно</button>');
    const rv = trialReview();
    if (rv) return card('Две недели пробы', esc(rv.hb.t) + ' — ' + rv.ok + ' из ' + rv.ap + ' дней', rv.good ? 'Альхамдулиллях, Аллах помог вам удержать это дело. Сделать его постоянной целью? Решаете вы.' : 'Пока не закрепилось — это нормально. Можно пробовать ещё две недели или выбрать другое дело.', '',
      rv.good ? '<button class="btn gold" data-a="trialKeep">Сделать постоянной целью</button><button class="btn ghost" data-a="trialMore">Ещё две недели</button>' : '<button class="btn gold" data-a="trialMore">Пробовать ещё</button><button class="btn ghost" data-a="trialStop">Убрать</button>');
    const ns = nextStep();
    if (ns) { const h = HD[ns.h.hd || HD_OF[ns.ids[0]]]; return card('Следующий шаг', esc(ns.ids.length === 1 ? PIX[ns.ids[0]].t : ns.h.t), (ns.often ? 'Вы и так делаете это ' + ns.ok + ' дней из 14. ' : 'План держится уже две недели — можно сделать следующий шаг. ') + 'Попробуйте две недели, без давления: пропуск не испортит день.', h ? '«' + h.x.replace(/^[^«]*«/, '').replace(/»[^»]*$/, '').slice(0, 140) + (h.x.length > 160 ? '…' : '') + '» · ' + h.s : '',
      '<button class="btn gold" data-a="trialStart" data-v="' + ns.ids.join(',') + '">Попробовать</button><button class="btn ghost" data-a="sugLater">Не сейчас</button>'); }
    return '';
  }
  // v3.17.11: значок на экран «Домой» (Telegram 8.0+): предложить, только если телефон умеет и значка ещё нет
  const canHS = () => !!(tg && ver('8.0') && typeof tg.addToHomeScreen === 'function' && (S.hs === 'missed' || S.hs === 'unknown'));
  const daysUsing = () => { const f = firstMark(); if (!f) return 0; const a = parseKey(f), b = parseKey(todayKey()); return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 864e5); };
  function vHsCard() {
    // один раз за всё время, на третий день пользования; «Не сейчас» — больше не спрашиваем
    if (!canHS() || (S.gam && S.gam.hsAsk) || daysUsing() < 2) return '';
    return '<div class="card pad hs-card"><div class="row" style="gap:12px;align-items:flex-start"><span class="hs-ic">' + I.home + '</span><span class="col grow" style="gap:3px"><span class="li-t">Ибада — одним касанием</span><span class="li-m">Добавьте значок на экран «Домой»: приложение будет открываться сразу на «Сегодня», без поиска в Telegram.</span></span></div>' +
      '<div class="row" style="gap:8px;margin-top:12px"><button class="btn gold grow" data-a="hsAdd">Добавить значок</button><button class="btn ghost" data-a="hsLater">Не сейчас</button></div></div>';
  }
  function vHome() {
    const k = viewKey(), today = todayKey(), isToday = k === today, d = getDay(k), lvl = S.set.level;
    const sc = scores(k), T = prayerTimes(k), sk = isToday ? skyState() : null, plan = planFor(k);
    const parts = [], p = parseKey(k), v = sc ? sc.overall : 0, dpH = dayPlan(k);
    // v3.10: в особые дни о сезоне говорит карточка — в шапке остаётся только «Джума мубарак»
    const note = isToday && seasonOf(k) ? (isFriday(k) ? 'Джума мубарак' : '') : dayNote(k);
    const nightOf = isToday && calendarKey() !== k ? ' · ночь на ' + WD_ACC[weekday(calendarKey())] : '';
    const RS = isToday && firstMark() ? runs() : null, stB = RS ? '<button class="td-streak' + (RS.todayFard ? ' lit' : '') + '" data-a="sheet" data-v="streak" aria-label="Постоянство: ' + RS.fard + ' ' + dayWord(RS.fard) + ' подряд все пять фардов">' + I.sprout + '<b class="num">' + RS.fard + '</b></button>' : '';
    parts.push('<header class="td-top"><div class="col"><span class="td-date">' + WD_FULL[weekday(k)] + ', ' + fmtDate(k) + (isToday ? '' : ' ' + p.y) + nightOf + (S.set.city && !nightOf && !stB ? ' · ' + esc(S.set.city) : '') + stB + '</span><span class="td-hijri">' + hijriText(k) + '</span>' + (note ? '<span class="dnote">' + I.spark + esc(note) + '</span>' : '') + '</div>' +
      '<span class="td-acts">' + (S.set.lat != null ? '<button class="td-qibla" data-a="qiblaGo" aria-label="Кибла: направление на Каабу">' + DI('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 5-4.8 2 2.2-5z"/>') + '</button>' : '') + '<button class="td-ring db' + (dpH.complete ? ' done' : '') + '" data-a="tab" data-v="progress" aria-label="' + STATE_NAME[dpH.state] + ': фарды ' + dpH.fd + ' из 5' + (dpH.hn ? ', цели ' + dpH.hd + ' из ' + dpH.hn : '') + (dpH.ex ? ', нафиль ' + dpH.ex : '') + '. Открыть прогресс">' + dayBadge(dpH, 48) + '</button></span></header>');
    if (!isToday) parts.push('<button class="card back-day" data-a="backToday"><span class="li-c"><span class="li-t">Вы отмечаете ' + fmtDate(k) + '</span><span class="li-m">Нажмите, чтобы вернуться к сегодняшнему дню</span></span>' + I.chev + '</button>');
    if (isToday && isExc(k)) { const r = excR().find((x) => k >= x[0] && !x[1]) || excR()[excR().length - 1]; parts.push('<div class="card pad exc-card"><span class="col grow" style="gap:3px"><span style="font-size:15px;font-weight:800">Дни без намаза</span><span class="small sub">С ' + fmtDate(r[0]) + '. Намазы не ждём, ваш счёт дней сохранится. Когда снова начнёте молиться — нажмите «Завершить».</span></span><button class="btn ghost sm" data-a="excEnd">Завершить</button></div>'); }
    if (isToday) parts.push(vHero2(k, d));
    if (isToday) parts.push(vSeason(k));
    if (isToday) parts.push(vHsCard());
    if (isToday) parts.push(vPlanCards(k));
    const detailed = S.set.detailed && lvl !== 'start';
    parts.push('<section class="sec" aria-label="Намазы"><div class="sec-h"><h2 class="h2">Намазы</h2><span class="sec-m num">' + fardDoneCount(d) + ' из 5</span></div><div class="card list">' + PRAYERS.map((pr) => prRow(k, pr, d, T, sk, detailed, plan)).join('') + '</div></section>');
    parts.push(vTodayMore(k, d, plan, lvl, isToday));
    return parts.join('');
  }

  // утренние или вечерние — по времени (для главной); во вкладке «Азкары» после Иши и до Фаджра открываются «Перед сном»
  function azByTime() {
    const T = prayerTimes(todayKey());
    if (T && new Date() >= T.asr) return 'evening';
    if (T && new Date() < T.fajr) return 'evening';
    return T ? 'morning' : (new Date().getHours() >= 15 ? 'evening' : 'morning');
  }
  function defaultAzTab() {
    if (S.azTab) return S.azTab;
    return isNightNow() ? 'sleep' : azByTime();
  }
  const azMorEve = () => { const w = S.azTab || azByTime(); return w === 'morning' || w === 'evening' ? w : azByTime(); };

  /* ===== азкары перед сном (v14) =====
     Подборка и порядок — по документу владельца «Азкары перед сном»; аяты — из текста мусхафа (quran/).
     Ночь принадлежит дню, после Иши которого она наступила: до Фаджра отметки идут во вчерашний день.
     Отметки хранятся в дне в поле sl (по номеру пункта D.SLEEP). В итог дня (%) пока не входят, в таблицу не уходят.
     Подготовка (омовение, постель…) — галочки, в счёт «N из M» не идут. Тасбих 33/33/34 — один пункт из трёх счётчиков,
     каждое касание добавляется и к общим зикрам дня (Субханаллах, Альхамдулиллях, Аллаху акбар). */
  function sleepKey() {
    if (S.viewKey) return S.viewKey;
    const t = todayKey(), T = prayerTimes(t);
    if (T ? new Date() < T.fajr : new Date().getHours() < 4) return addDays(t, -1);
    return t;
  }
  const isNightNow = () => { const T = prayerTimes(todayKey()), now = new Date(); return T ? now >= T.isha || now < T.fajr : now.getHours() >= 21 || now.getHours() < 4; };
  const slMin = () => !!S.set.slMin;
  const slCnt = (d, i) => ((d.sl || [])[i] || 0);
  const SL_TAS = [];
  D.SLEEP.forEach((it, i) => { if (it.kind === 'tasbih') SL_TAS.push(i); });
  function slUnits() { // из чего складывается «N из M»: каждый пункт, тасбих — один пункт на три счётчика
    const out = [];
    D.SLEEP.forEach((it, i) => {
      if (it.kind === 'prep' || (slMin() && !it.min)) return;
      if (it.kind === 'tasbih') { if (i === SL_TAS[0]) out.push({ idx: SL_TAS.slice() }); return; }
      out.push({ idx: [i] });
    });
    return out;
  }
  const slUnitDone = (d, u) => u.idx.every((i) => slCnt(d, i) >= D.SLEEP[i].n);
  function slProgress(d) { const U = slUnits(), done = U.filter((u) => slUnitDone(d, u)).length; return { done, total: U.length, all: U.length > 0 && done === U.length }; }
  const slPrepOn = (d, it, i) => (it.link ? !!(d.s || {})[it.link] : slCnt(d, i) >= 1);
  const slTasPhase = (d) => { for (const i of SL_TAS) if (slCnt(d, i) < D.SLEEP[i].n) return i; return -1; };
  function nightLabel(k) {
    const a = fmtDate(k), b = fmtDate(addDays(k, 1)), am = a.split(' ').slice(1).join(' '), bm = b.split(' ').slice(1).join(' ');
    return 'Ночь с ' + (am === bm ? a.split(' ')[0] : a) + ' на ' + b;
  }
  const sawH = (t) => esc(t || '').replace(/ﷺ/g, '<span class="saw">ﷺ</span>'); // знак ﷺ — шрифтом Amiri, иначе на части телефонов он рисуется значком
  const brText = (t) => sawH(t).replace(/\n/g, '<br>');
  // Дуа раскрыто: арабский текст, транскрипция, перевод, хадис (зачем и какая награда), источник
  function duaBody(it) {
    const quranOnly = /^Коран/.test(it.src) && !/Бухари|Муслим|Тирмизи|Дауд|Маджа/.test(it.src);
    return '<div class="dua-body"><p class="zk-ar sl-ar" lang="ar">' + brText(it.ar) + '</p>' +
      (it.tr ? '<p class="sl-tr">' + brText(it.tr) + '</p>' : '') +
      '<p class="zk-ru">' + brText(it.ru) + '</p>' +
      (it.hd ? '<div class="dua-hd"><span class="dua-hd-h">' + (quranOnly ? 'Из Корана' : 'Хадис') + '</span><p>' + brText(it.hd) + '</p>' + (it.src ? '<p class="dua-src">' + sawH(it.src) + '</p>' : '') + '</div>' : '') + '</div>';
  }
  const SL_MOON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/><path d="M17 3.5v3M15.5 5h3"/></svg>';

  function vSleep() {
    const k = sleepKey(), d = getDay(k), P = slProgress(d), tr = S.set.slTr !== false, min = slMin(), out = [];
    const sub = P.all ? 'Прочитаны. Пусть Аллах хранит вас этой ночью' : (k !== todayKey() || isNightNow() ? nightLabel(k) : 'Читаются перед сном, после Иши');
    out.push('<div class="card sl-head"><span class="sl-moon">' + SL_MOON + '</span><span class="col grow" style="gap:2px"><span class="sl-h">Азкары перед сном</span><span class="small sub">' + sub + '</span></span>' + ringSvg(46, P.total ? P.done / P.total : 0, P.all, '<b class="num" style="font-size:13px">' + P.done + '</b><small>из ' + P.total + '</small>') + '</div>');
    out.push('<div class="between sl-ctl"><div class="seg mini" role="group" aria-label="Сколько читать"><button class="' + (min ? '' : 'on') + '" data-a="slMode" data-v="full" aria-pressed="' + !min + '">Полностью</button><button class="' + (min ? 'on' : '') + '" data-a="slMode" data-v="min" aria-pressed="' + min + '">Минимум</button></div>' +
      '<button class="chip' + (tr ? ' on' : '') + '" data-a="slTr" aria-pressed="' + tr + '">Транскрипция</button></div>');
    if (min) out.push('<p class="small sub sl-note">Если сил мало: аят аль-Курси, три суры с обтиранием, 33 · 33 · 34 и последняя мольба. Лучше немного каждую ночь, чем всё, но изредка.</p>');
    let nextMarked = false;
    const todo = (i) => { if (nextMarked) return ''; nextMarked = true; return ' sl-next'; };
    const card = (it, i) => {
      const c = slCnt(d, i), done = c >= it.n;
      if (done && S.slOpen !== i) {
        return '<button class="card sl-min" data-a="slOpen" data-v="' + i + '" id="sl' + i + '"><span class="ck2 st-done">' + I.st.done + '</span><span class="li-c"><span class="li-t">' + esc(it.title) + '</span><span class="li-m">' + (it.n > 1 ? times(it.n) + ' · ' : '') + 'прочитано</span></span>' + I.down + '</button>';
      }
      let h = '<div class="card zk sl-card' + (done ? ' done' : ' sl-todo' + todo(i)) + '" id="sl' + i + '" data-i="' + i + '">';
      h += '<div class="between" style="align-items:flex-start;gap:10px"><span class="col" style="gap:2px"><span class="sl-t">' + esc(it.title) + '</span>' + (it.src ? '<span class="small sub">' + esc(it.src) + '</span>' : '') + '</span>' + (it.n > 1 ? '<span class="times">' + times(it.n) + '</span>' : '') + '</div>';
      if (it.fadl) h += '<p class="sl-fadl">' + sawH(it.fadl) + '</p>';
      if (it.kind === 'surah') h += '<button class="btn ghost block" data-a="slRead" data-v="' + it.s + ':' + i + '">' + READ_ICON + 'Открыть суру · ' + ayahsLabel(D.SURAH_AYAHS[it.s - 1]) + '</button>';
      else h += '<p class="zk-ar sl-ar" lang="ar">' + brText(it.ar) + '</p>' + (tr && it.tr ? '<p class="sl-tr">' + brText(it.tr) + '</p>' : '') + '<p class="zk-ru">' + brText(it.ru) + '</p>';
      h += done ? '<button class="btn block sl-undo" data-a="slUndo" data-v="' + i + '">' + I.checkSm + 'Прочитано · снять отметку</button>'
        : '<button class="btn gold block" data-a="sl" data-v="' + i + '">' + (it.n > 1 ? 'Прочитал · ' + c + ' из ' + it.n : 'Прочитал') + '</button>';
      return h + '</div>';
    };
    const prep = (idx) => '<div class="card list sl-prep">' + idx.map((i) => {
      const it = D.SLEEP[i], on = slPrepOn(d, it, i);
      return '<button class="li" data-a="slPrep" data-v="' + i + '" aria-pressed="' + on + '"><span class="li-c"><span class="li-t">' + esc(it.title) + '</span><span class="li-m">' + esc(it.sub) + ' · ' + esc(it.src) + '</span></span><span class="ck2' + (on ? ' st-done' : '') + '">' + (on ? I.st.done : '') + '</span></button>';
    }).join('') + '</div>';
    const sec = (t, m) => '<div class="sh-sec sl-sec">' + t + (m ? '<span>' + m + '</span>' : '') + '</div>';
    const idxOf = (g, kind) => D.SLEEP.map((it, i) => (it.g === g && (kind === 'prep' ? it.kind === 'prep' : it.kind !== 'prep') && (!min || it.min) ? i : -1)).filter((i) => i >= 0);
    // 1. перед тем как лечь
    if (!min) {
      const pr = idxOf('before', 'prep'), it = idxOf('before');
      out.push(sec('Перед тем как лечь', pr.filter((i) => slPrepOn(d, D.SLEEP[i], i)).length + ' из ' + pr.length) + prep(pr) + it.map((i) => card(D.SLEEP[i], i)).join(''));
    }
    // 2. ложась
    { const pr = min ? [] : idxOf('lie', 'prep'), it = idxOf('lie');
      out.push(sec('Ложась в постель', pr.length ? pr.filter((i) => slPrepOn(d, D.SLEEP[i], i)).length + ' из ' + pr.length : '') + (pr.length ? prep(pr) : '') + it.map((i) => card(D.SLEEP[i], i)).join('')); }
    // 3. тасбих 33 · 33 · 34
    { const ph = slTasPhase(d), all = ph < 0, cur = D.SLEEP[all ? SL_TAS[SL_TAS.length - 1] : ph], c = all ? cur.n : slCnt(d, ph);
      let h = sec('Тасбих', '33 · 33 · 34') + '<div class="card sl-tas' + (all ? ' done' : ' sl-todo' + todo(SL_TAS[0])) + '" id="slTas" data-i="' + SL_TAS[0] + '">';
      h += '<p class="sl-fadl" style="margin:0">' + sawH('Лучше слуги: этот совет Пророк ﷺ дал Али и Фатиме (аль-Бухари, Муслим).') + '</p>';
      h += '<div class="sl-ph" role="group" aria-label="Этапы тасбиха">' + SL_TAS.map((i) => { const it = D.SLEEP[i], n = slCnt(d, i), ok = n >= it.n; return '<span class="sl-phc' + (i === ph ? ' cur' : '') + (ok ? ' ok' : '') + '"><b>' + esc(it.title) + '</b><span class="num">' + (ok ? I.checkSm : n + ' / ' + it.n) + '</span></span>'; }).join('') + '</div>';
      if (all) h += '<div class="sl-tas-done">' + I.check + '<span>33 · 33 · 34 — готово</span></div><button class="btn ghost block" data-a="slTapReset">Начать заново</button>';
      else h += '<button class="sl-tap" data-a="slTap" aria-label="' + esc(cur.title) + ': ещё один раз"><span class="ar" lang="ar">' + cur.ar + '</span><span class="sl-tap-n num" id="slTapN">' + c + '</span><span class="small" id="slTapOf">из ' + cur.n + ' · ' + esc(cur.ru) + '</span></button>' +
        '<div class="row" style="justify-content:center;gap:10px"><button class="btn ghost sm" data-a="slTapUndo">Отменить</button><button class="btn ghost sm" data-a="slTapReset">Сбросить</button></div>';
      out.push(h + '</div>'); }
    // 4. мольбы
    if (!min) { const it = idxOf('dua'); out.push(sec('Мольбы', it.filter((i) => slCnt(d, i) >= D.SLEEP[i].n).length + ' из ' + it.length) + it.map((i) => card(D.SLEEP[i], i)).join('')); }
    // 5. последние слова
    { const it = idxOf('last'); out.push(sec('Последние слова', '') + it.map((i) => card(D.SLEEP[i], i)).join('') + '<p class="small sub sl-note">После этих слов лучше ни с кем не разговаривать — пусть они будут последними.</p>'); }
    // если есть время
    if (!min) out.push(sec('Если есть время', 'по мусхафу') + '<div class="card list">' + D.SLEEP_MORE.map((x) => '<button class="li" data-a="slRead" data-v="' + x.s + ':-1"><span class="li-c"><span class="li-t">' + esc(x.title) + '</span><span class="li-m">' + sawH(x.note) + '</span></span>' + I.chev + '</button>').join('') + '</div>');
    // при пробуждении
    { const open = !!S.slWake;
      let h = '<div class="card sl-wake"><button class="list-row" data-a="slWake" aria-expanded="' + open + '"><span class="grow" style="font-size:15px;font-weight:800">При пробуждении</span><span class="small sub" style="margin-right:6px">2 мольбы</span>' + I.down + '</button>';
      if (open) h += D.SLEEP_WAKE.map((w) => '<div class="sl-w"><span class="sl-t">' + esc(w.title) + '</span><span class="small sub">' + esc(w.src) + '</span><p class="zk-ar sl-ar" lang="ar">' + brText(w.ar) + '</p>' + (tr ? '<p class="sl-tr">' + brText(w.tr) + '</p>' : '') + '<p class="zk-ru">' + brText(w.ru) + '</p>' + (w.note ? '<p class="sl-fadl">' + sawH(w.note) + '</p>' : '') + '</div>').join('');
      out.push(h + '</div>'); }
    out.push('<p class="small sub sl-note" style="text-align:center">Транскрипция передаёт произношение приблизительно; аяты лучше выверять с учителем по арабскому тексту.</p>');
    return out.join('');
  }
  // после отметки — плавно к следующему непрочитанному пункту
  function slScrollNext(from) {
    requestAnimationFrame(() => {
      const sc = $('#scroll'); if (!sc) return;
      const el = Array.from(document.querySelectorAll('.sl-todo')).find((x) => +x.dataset.i > from) || document.querySelector('.sl-todo');
      if (!el) return;
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 72;
      try { sc.scrollTo({ top, behavior: REDUCE ? 'auto' : 'smooth' }); } catch (e) { sc.scrollTop = top; }
    });
  }
  function slAfter(k, wasAll, from) {
    const P = slProgress(getDay(k));
    render();
    if (P.all && !wasAll) { haptic('notify', 'success'); toast('Азкары перед сном прочитаны. Пусть Аллах хранит вас этой ночью'); }
    else if (from != null) slScrollNext(from);
  }

  // план зикров на день: карточка вверху тасбиха и редактор (тот же — в «Моих целях»)
  function zPlanCard(d) {
    const L = zikrList(), got = L.filter((x) => ((d.z || [])[x.i] || 0) >= x.n).length;
    const sub = L.length ? (got === L.length ? 'Выполнен · ' : 'Выполнено ' + got + ' из ' + L.length + ' · ') + L.length + ' ' + plural(L.length, 'зикр', 'зикра', 'зикров') + ', ' + L.reduce((x, y) => x + y.n, 0) + ' раз в день' : 'Не задан · у каждого зикра 100';
    return '<button class="card list-row zp-card" data-a="sheet" data-v="zplan"><span class="zp-ico' + (L.length && got === L.length ? ' ok' : '') + '">' + (L.length && got === L.length ? I.check : DICON.zikr || I.book) + '</span><span class="col grow" style="gap:2px;min-width:0"><span style="font-size:15px;font-weight:800">' + (L.length ? 'План на день' : 'Составить план на день') + '</span><span class="small sub zp-sub">' + sub + '</span></span>' + I.chev + '</button>';
  }
  // v3.10: компактный редактор — строка «зикр · сколько», выбор числа раскрывается по нажатию
  function zgEditor() {
    const zg = zgOf();
    return D.ZIKRS.map((z) => { const n = zg[z.id] || 0, open = S.zgOpen === z.id;
      return '<div class="zg-row' + (open ? ' open' : '') + '"><button class="zg-head" data-a="zgOpen" data-v="' + z.id + '" aria-expanded="' + open + '"><span class="zg-t' + (n ? '' : ' off') + '">' + z.short + '</span><span class="zg-v' + (n ? ' on' : '') + '">' + (n ? '<b class="num">' + n + '</b> раз' : 'не в плане') + '</span><span class="zg-chev" aria-hidden="true">' + I.chev + '</span></button>' +
        (open ? '<div class="zg-ed"><div class="hb-chips gl-chips">' + [0].concat(ZG_OPTS).map((o) => '<button class="chip' + (o === n ? ' on' : '') + '" data-a="zgSet" data-v="' + z.id + ':' + o + '" aria-pressed="' + (o === n) + '" aria-label="' + z.short + ': ' + (o ? o + ' раз' : 'не в плане') + '">' + (o || '—') + '</button>').join('') + '</div>' +
          '<label class="zg-in"><span>Своё число</span><input type="number" inputmode="numeric" min="0" max="' + zgMax + '" data-in="zg:' + z.id + '" value="' + (n || '') + '" placeholder="—" aria-label="' + z.short + ': сколько раз"><span>раз</span></label></div>' : '') + '</div>'; }).join('');
  }
  /* ===== Путь обучения (v3.9): учить наизусть аль-Фатиху, ташаххуд, салават и дуа =====
     Урок — две новые фразы: знакомство, значение, «собери из слов», «что дальше»; последний урок — текст целиком.
     Ошибка не наказывается — задание вернётся в конце урока. Очки — только за учёбу, не за поклонение.
     Выученный текст повторяется через 1, 3, 7, 16 и 35 дней. */
  const LRN_GAP = [1, 3, 7, 16, 35];
  const lrnU = (id) => D.LEARN.find((u) => u.id === id);
  const lrnSt = (id) => (S.learn.u[id] || { l: 0 });
  const lrnLessons = (u) => Math.ceil(u.ph.length / 2) + 1; // по две фразы + «целиком»
  const lrnDone = (u) => lrnSt(u.id).l >= lrnLessons(u);
  const lrnDue = (u) => lrnDone(u) && lrnSt(u.id).rv && lrnSt(u.id).rv <= todayKey();
  function saveLearn() { dirty.learn = true; schedule(); }
  function lrnRng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const lrnShuf = (arr, r) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const lrnWords = (tr) => tr.replace(/\s*\(.*?\)\s*/g, ' ').trim().split(/\s+/);
  const lrnNorm = (w) => w.replace(/[.,;:!?«»—]/g, '').toLowerCase();
  // варианты ответа: правильный + два чужих из этого и других текстов
  function lrnOpts(u, ph, key, r) {
    const pool = []; D.LEARN.forEach((x) => x.ph.forEach((p) => { if (p[key] !== ph[key] && pool.indexOf(p[key]) < 0) pool.push(p[key]); }));
    const own = u.ph.filter((p) => p[key] !== ph[key]).map((p) => p[key]);
    const pick = lrnShuf(own, r).slice(0, 1).concat(lrnShuf(pool.filter((x) => own.indexOf(x) < 0), r).slice(0, 1));
    return lrnShuf([ph[key]].concat(pick), r);
  }
  function lrnBuild(u, idx, r) {
    const words = lrnWords(u.ph[idx].tr), extra = [];
    if (words.length < 3) return { k: 'say', p: idx, opts: lrnOpts(u, u.ph[idx], 'tr', r) }; // короткая фраза — «как читается?» вместо «собери из слов»
    lrnShuf(D.LEARN.reduce((a, x) => a.concat(x.ph), []), r).some((p) => { lrnWords(p.tr).forEach((w) => { if (extra.length < 2 && !words.some((x) => lrnNorm(x) === lrnNorm(w)) && !extra.some((x) => lrnNorm(x) === lrnNorm(w))) extra.push(w); }); return extra.length >= 2; });
    return { k: 'build', p: idx, ans: words, tiles: lrnShuf(words.concat(extra).map((w, i) => ({ w, i })), r) };
  }
  // упражнения урока n (0…) или повторения
  function lrnQueue(u, n, review) {
    const r = lrnRng((u.id.length * 7919 + n * 104729 + (+todayKey() % 1000)) | 0), q = [], L = lrnLessons(u);
    if (review) {
      lrnShuf(u.ph.map((_, i) => i), r).slice(0, Math.min(4, u.ph.length)).forEach((i, j) => { q.push(j % 2 ? lrnBuild(u, i, r) : { k: 'mean', p: i, opts: lrnOpts(u, u.ph[i], 'ru', r) }); if (i > 0 && j % 2) q.push({ k: 'next', p: i, opts: lrnOpts(u, u.ph[i], 'tr', r) }); });
      q.push({ k: 'order', ans: u.ph.map((_, i) => i), tiles: lrnShuf(u.ph.map((_, i) => i), r) });
      return q;
    }
    if (n >= L - 1) return [{ k: 'order', ans: u.ph.map((_, i) => i), tiles: lrnShuf(u.ph.map((_, i) => i), r) }, { k: 'full' }];
    const ids = [n * 2, n * 2 + 1].filter((i) => i < u.ph.length);
    ids.forEach((i) => { q.push({ k: 'intro', p: i }); q.push({ k: 'mean', p: i, opts: lrnOpts(u, u.ph[i], 'ru', r) }); q.push(lrnBuild(u, i, r)); });
    ids.forEach((i) => { if (i > 0) q.push({ k: 'next', p: i, opts: lrnOpts(u, u.ph[i], 'tr', r) }); });
    return q;
  }
  function lrnStart(id, review) {
    const u = lrnU(id); if (!u) return;
    const n = Math.min(lrnSt(id).l, lrnLessons(u) - 1);
    S.sheet = { type: 'learn', id, review: !!review, n, q: lrnQueue(u, n, review), i: 0, sel: [], pick: -1, res: '', errs: 0, top: 1 };
    render();
  }
  // экран «Учить» во вкладке «Зикр»
  function vLearn() {
    const out = [], t = todayKey(), due = D.LEARN.filter(lrnDue), today = S.learn.d === t;
    const doneN = D.LEARN.filter(lrnDone).length;
    out.push('<div class="card pad ln-head"><div class="between" style="align-items:flex-start"><span class="col" style="gap:3px"><span style="font-size:17px;font-weight:800">Учить наизусть</span><span class="small sub">Короткие уроки по две фразы. Ошибки не страшны — задание вернётся в конце.</span></span><span class="ln-xp"><b class="num">' + (S.learn.xp || 0) + '</b><small>очков учёбы</small></span></div>' +
      '<div class="ln-stat"><span>' + I.check + 'Выучено ' + doneN + ' из ' + D.LEARN.length + '</span><span class="' + (today ? 'on' : '') + '">' + (today ? 'Сегодня урок пройден' : 'Сегодня урока ещё не было') + '</span></div></div>');
    if (due.length) out.push('<div class="eyebrow" style="margin-top:4px">Пора повторить</div><div class="card list">' + due.map((u) => '<button class="li" data-a="lrnGo" data-v="' + u.id + ':r"><span class="ln-ic rev">' + I.st.done + '</span><span class="li-c"><span class="li-t">' + u.t + '</span><span class="li-m">Короткое повторение · 2 минуты</span></span>' + I.chev + '</button>').join('') + '</div>');
    out.push('<div class="eyebrow" style="margin-top:4px">Путь</div><div class="ln-path">' + D.LEARN.map((u, ui) => {
      const st = lrnSt(u.id), L = lrnLessons(u), done = st.l >= L, frac = Math.min(1, st.l / L);
      const next = !done && D.LEARN.slice(0, ui).every(lrnDone);
      const m = done ? (st.rv ? 'Выучено · повторить ' + (st.rv <= t ? 'сегодня' : st.rv === addDays(t, 1) ? 'завтра' : fmtDate(st.rv)) : 'Выучено') : st.l ? 'Урок ' + (st.l + 1) + ' из ' + L : u.ph.length + ' ' + plural(u.ph.length, 'фраза', 'фразы', 'фраз') + ' · ' + L + ' ' + plural(L, 'урок', 'урока', 'уроков');
      return '<button class="card ln-u' + (done ? ' done' : '') + (next ? ' next' : '') + '" data-a="lrnGo" data-v="' + u.id + (done ? ':r' : '') + '">' + ringSvg(48, frac, done, done ? I.check : '<b class="num">' + (ui + 1) + '</b>') +
        '<span class="col grow" style="gap:2px;min-width:0"><span class="li-t">' + u.t + '</span><span class="li-m">' + u.sub + '</span><span class="li-m ln-m">' + m + '</span></span>' + (next ? '<span class="ln-go">' + (st.l ? 'Дальше' : 'Начать') + '</span>' : I.chev) + '</button>';
    }).join('') + '</div>');
    out.push('<p class="small sub" style="text-align:center;margin:4px 12px 0;line-height:1.5">Очки — только за учёбу. За намаз и зикр награду знает только Аллах.</p>');
    return out.join('');
  }
  // лист урока
  function vLearnSheet(sh) {
    const u = lrnU(sh.id), q = sh.q, ex = q[sh.i];
    const bar = '<div class="ln-top"><button class="ln-x" data-a="closeSheet" aria-label="Закрыть урок">' + I.close + '</button><span class="bar ln-bar"><span style="width:' + Math.round(sh.i / q.length * 100) + '%"></span></span></div>';
    if (!ex) {
      const st = lrnSt(u.id), done = st.l >= lrnLessons(u);
      return '<div class="ln-end">' + bar.replace(/<span style="width:\d+%"><\/span>/, '<span style="width:100%"></span>') + '<div class="cel-burst' + (REDUCE || LOWFX ? ' still' : '') + '" aria-hidden="true">' + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => '<i style="--a:' + (i * 45) + 'deg"></i>').join('') + '<span class="cel-ok">' + I.check + '</span></div>' +
        '<h2 class="cel-t">' + (sh.review ? 'Повторено!' : done ? 'Выучено!' : 'Урок пройден') + '</h2><p class="cel-s">' + u.t + (sh.review || !done ? '' : ' — целиком') + '</p>' +
        '<div class="cel-run">' + I.spark + '<span><b class="num">+' + sh.gain + '</b> очков учёбы' + (sh.errs ? ' · ошибок ' + sh.errs + ', все исправлены' : ' · без ошибок') + '</span></div>' +
        '<p class="small sub" style="margin:0;line-height:1.5">' + (st.rv ? 'Следующее повторение — ' + (st.rv === addDays(todayKey(), 1) ? 'завтра' : fmtDate(st.rv)) + '. Так текст останется в памяти.' : 'Следующий урок — когда будете готовы. Лучше понемногу каждый день.') + '</p>' +
        '<p class="cel-q">«Лучшие из вас — те, кто изучает Коран и обучает ему». <span class="sub">аль-Бухари 5027</span></p>' +
        '<button class="btn gold block" data-a="closeSheet">Готово</button></div>';
    }
    const p = ex.p !== undefined ? u.ph[ex.p] : null;
    const chk = sh.res ? '' : ' disabled';
    let body = '', can = false;
    if (ex.k === 'intro') {
      body = '<span class="ln-k">Новая фраза</span><p class="zk-ar ln-ar" lang="ar">' + p.ar + '</p><p class="sl-tr ln-tr">' + esc(p.tr) + '</p><p class="zk-ru">' + esc(p.ru) + '</p><p class="small sub">Прочитайте вслух два-три раза.</p>';
      return '<div class="ln">' + bar + body + '<button class="btn gold block ln-cta" data-a="lrnNext">Понятно</button></div>';
    }
    if (ex.k === 'full') {
      body = '<span class="ln-k">Целиком</span><p class="zk-ar ln-ar" lang="ar">' + u.ph.map((x) => x.ar).join(' ') + '</p><p class="sl-tr ln-tr">' + esc(u.ph.map((x) => x.tr).join(' ')) + '</p><p class="small sub">Прочитайте весь текст вслух. Если получается без подсказки — машаАллах, вы его знаете.</p>';
      return '<div class="ln">' + bar + body + '<button class="btn gold block ln-cta" data-a="lrnNext">Прочитал целиком</button></div>';
    }
    if (ex.k === 'mean' || ex.k === 'next' || ex.k === 'say') {
      const prev = ex.k === 'next' ? u.ph[ex.p - 1] : null;
      body = ex.k === 'mean' ? '<span class="ln-k">Что это значит?</span><p class="zk-ar ln-ar" lang="ar">' + p.ar + '</p><p class="sl-tr ln-tr">' + esc(p.tr) + '</p>'
        : ex.k === 'say' ? '<span class="ln-k">Как это читается?</span><p class="zk-ar ln-ar" lang="ar">' + p.ar + '</p><p class="zk-ru ln-q">' + esc(p.ru) + '</p>'
        : '<span class="ln-k">Что дальше?</span><p class="sl-tr ln-tr ln-prev">' + esc(prev.tr) + ' …</p>';
      body += '<div class="ln-opts">' + ex.opts.map((o, i) => { const right = o === (ex.k === 'mean' ? p.ru : p.tr); const cls = sh.res ? (right ? ' ok' : i === sh.pick ? ' bad' : ' dim') : i === sh.pick ? ' on' : ''; return '<button class="ln-opt' + cls + '" data-a="lrnPick" data-v="' + i + '"' + (sh.res ? ' disabled' : '') + '>' + esc(o) + '</button>'; }).join('') + '</div>';
      can = sh.pick >= 0;
    }
    if (ex.k === 'build') {
      body = '<span class="ln-k">Соберите из слов</span><p class="zk-ru ln-q">' + esc(p.ru) + '</p><p class="zk-ar ln-ar sm" lang="ar">' + p.ar + '</p>' +
        '<div class="ln-line' + (sh.res === 'ok' ? ' ok' : sh.res === 'bad' ? ' bad' : '') + '">' + (sh.sel.length ? sh.sel.map((ti, j) => '<button class="ln-tile in" data-a="lrnUntile" data-v="' + j + '"' + (sh.res ? ' disabled' : '') + '>' + esc(ex.tiles[ti].w) + '</button>').join('') : '<span class="small sub">Нажимайте на слова по порядку</span>') + '</div>' +
        '<div class="ln-bank">' + ex.tiles.map((tl, ti) => '<button class="ln-tile' + (sh.sel.indexOf(ti) >= 0 ? ' used' : '') + '" data-a="lrnTile" data-v="' + ti + '"' + (sh.sel.indexOf(ti) >= 0 || sh.res ? ' disabled' : '') + '>' + esc(tl.w) + '</button>').join('') + '</div>';
      can = sh.sel.length > 0;
    }
    if (ex.k === 'order') {
      body = '<span class="ln-k">Расставьте по порядку</span><p class="small sub" style="margin:0">' + esc(u.t) + ' — нажимайте на фразы от начала к концу.</p>' +
        '<div class="ln-line col' + (sh.res === 'ok' ? ' ok' : sh.res === 'bad' ? ' bad' : '') + '">' + (sh.sel.length ? sh.sel.map((ti, j) => '<button class="ln-tile in wide" data-a="lrnUntile" data-v="' + j + '"' + (sh.res ? ' disabled' : '') + '>' + esc(u.ph[ex.tiles[ti]].tr) + '</button>').join('') : '<span class="small sub">Здесь соберётся текст</span>') + '</div>' +
        '<div class="ln-bank col">' + ex.tiles.map((pi, ti) => '<button class="ln-tile wide' + (sh.sel.indexOf(ti) >= 0 ? ' used' : '') + '" data-a="lrnTile" data-v="' + ti + '"' + (sh.sel.indexOf(ti) >= 0 || sh.res ? ' disabled' : '') + '>' + esc(u.ph[pi].tr) + '</button>').join('') + '</div>';
      can = sh.sel.length === ex.tiles.length;
    }
    const fb = sh.res === 'ok' ? '<div class="ln-fb ok">' + I.check + '<span><b>Верно!</b>' + (ex.k === 'build' || ex.k === 'next' ? ' ' + esc(p.tr) : '') + '</span></div>'
      : sh.res === 'bad' ? '<div class="ln-fb bad"><span><b>Правильно так:</b> ' + esc(ex.k === 'mean' ? p.ru : ex.k === 'order' ? u.ph.map((x) => x.tr).join(' ') : p.tr) + '<br><span class="small">Задание вернётся в конце урока.</span></span></div>' : '';
    return '<div class="ln">' + bar + body + fb + (sh.res ? '<button class="btn gold block ln-cta" data-a="lrnNext">Дальше</button>' : '<button class="btn gold block ln-cta" data-a="lrnCheck"' + (can ? '' : ' disabled') + '>Проверить</button>') + '</div>';
  }
  /* ===== v3.10: задание дня, особые дни года =====
     Задание дня — одно маленькое дело с хадисом; зикры и урок отмечаются сами, остальное — галочкой.
     Особые дни — по дате хиджры: десять дней зуль-хиджжа, Рамадан, последние десять ночей, Ашура.
     (Сад за дни по плану убран: пальмы — образ награды за зикр, это отдельная функция.) */
  function dailyTask(k) {
    if (isFriday(k)) return D.DAILY_FRI;
    const p = parseKey(k), n = Math.floor(Date.UTC(p.y, p.m - 1, p.d) / 864e5), L = D.DAILY.length;
    return D.DAILY[((n % L) + L) % L];
  }
  // сколько сделано: [есть, нужно]
  function taskProg(T, k, d) {
    if (T.z) { const zi = D.ZIKRS.findIndex((z) => z.id === T.z[0]); return [Math.min(((d.z || [])[zi] || 0), T.z[1]), T.z[1]]; }
    if (T.learn) return [S.learn.d === k ? 1 : 0, 1];
    return [(S.gam.tk || {})[k] === T.id ? 1 : 0, 1];
  }
  function taskRow(k, d) {
    const T = dailyTask(k), pr = taskProg(T, k, d), done = pr[0] >= pr[1];
    const right = done ? '<span class="ck2 st-done">' + I.st.done + '</span>' : T.z ? rg(pr[0] ? pr[0] : T.z[1], pr[0] / pr[1]) : '<span class="ck2"></span>';
    const tick = !T.z && !T.learn;
    return '<div class="li hx tk-row' + (done ? ' done' : '') + '"><span class="hx-i tk-i" aria-hidden="true">' + I.spark + '</span><button class="hx-main" data-a="sheet" data-v="task"><span class="li-c"><span class="li-t">' + esc(T.t) + '</span><span class="li-m">Задание дня' + (done ? ' · сделано, альхамдулиллях' : T.z ? ' · отметится само по тасбиху' : T.learn ? ' · отметится само' : '') + '</span></span>' + (tick ? '' : right) + '</button>' +
      (tick ? '<button class="tk-ck" data-a="tkDone" aria-pressed="' + done + '" aria-label="' + (done ? 'Снять отметку' : 'Отметить: сделано') + '">' + right + '</button>' : '') + '</div>';
  }
  function seasonOf(k) {
    const h = hijri(k);
    if (h.m === 12 && h.d <= 9) return { id: 'dh', h, n: h.d, of: 10, info: h.d === 9 ? 'Сегодня — день Арафа' : 'День ' + h.d + ' из 10' + (h.d === 8 ? ' · завтра Арафа' : '') };
    if (h.m === 9 && h.d >= 20) { const nt = h.d + 1; return { id: 'last', h, n: Math.max(0, h.d - 20), of: 10, info: nt <= 29 ? 'Сегодня вечером — ' + nt + '-я ночь' + (nt % 2 ? ', нечётная' : '') : 'Последние дни Рамадана' }; }
    if (h.m === 9) return { id: 'ram', h, n: h.d, of: 30, info: h.d + '-й день Рамадана' };
    if (h.m === 1 && h.d <= 10) return { id: 'ash', h, n: h.d, of: 10, info: h.d === 10 ? 'Сегодня — Ашура' : h.d === 9 ? 'Сегодня — Тасуа, завтра Ашура' : 'Ашура через ' + (10 - h.d) + ' ' + plural(10 - h.d, 'день', 'дня', 'дней') };
    return null;
  }
  function vSeason(k) {
    const se = seasonOf(k); if (!se) return '';
    const X = D.SEASONS[se.id], dots = se.of === 10 ? '<span class="ss-dots" aria-hidden="true">' + Array.from({ length: 10 }, (_, i) => '<i class="' + (i < se.n - (se.id === 'last' ? 0 : 1) ? 'on' : i === se.n - (se.id === 'last' ? 0 : 1) ? 'now' : '') + '"></i>').join('') + '</span>' : '<span class="bar ss-bar"><span style="width:' + Math.round(se.n / 30 * 100) + '%"></span></span>';
    return '<button class="card ss-card ss-' + se.id + '" data-a="sheet" data-v="season"><span class="ss-glow" aria-hidden="true"></span><span class="ss-eb">' + X.eb + '</span><span class="ss-t">' + X.t + '</span><span class="ss-info">' + se.info + '</span>' + dots + '<span class="ss-more">Что делать в эти дни' + I.chev + '</span></button>';
  }
  const CEL_WORDS = [
    ['«Самые любимые Аллаху дела — те, что совершаются постоянно, даже если их немного».', 'аль-Бухари 6464'],
    ['«Пять намазов подобны полноводной реке у дверей, в которой человек купается пять раз в день».', 'Муслим 668'],
    ['«Поминайте Меня, и Я буду помнить о вас».', 'Коран 2:152'],
    ['«Поистине, намаз удерживает от мерзкого и предосудительного».', 'Коран 29:45'],
    ['«Первое, за что раб будет отчитываться в День воскресения, — намаз».', 'ат-Тирмизи 413']
  ];
  /* ===== v3.19: раздел «Зикр» — три вкладки: Азкары · Тасбих · Дуа =====
     Азкары — четыре набора в постоянном порядке; текущий по времени раскрыт. Любой набор можно читать списком или по одному.
     Тасбих — чипы зикров сверху (из плана — первыми), счёт, режим «на весь экран». Дуа — поиск и «Учить наизусть». */
  // Азкары после намаза. ТЕКСТЫ ЖДУТ ПРОВЕРКИ знающим человеком (PLAN_HADITH) до выпуска.
  const AZ_AFTER = (() => { const ak = D.AZKAR.morning.find((a) => /Курси/.test(a.title)) || {};
    return [
      { title: 'Истигфар', z: 'istighfar', n: 3, ar: 'أَسْتَغْفِرُ اللَّهَ', tr: 'Астагфиру-Ллах.', ru: 'Прошу прощения у Аллаха.', src: 'Муслим 591' },
      { title: 'Аллахумма анта-с-Салям', n: 1, ar: 'اللَّهُمَّ أَنْتَ السَّلَامُ وَمِنْكَ السَّلَامُ، تَبَارَكْتَ يَا ذَا الْجَلَالِ وَالْإِكْرَامِ', tr: 'Аллахумма анта-с-Салям ва минка-с-салям, табаракта я за-ль-джаляли ва-ль-икрам.', ru: 'О Аллах, Ты — Мир, и от Тебя — мир. Благословен Ты, о Обладатель величия и щедрости.', src: 'Муслим 591' },
      { title: 'Ля иляха илля-Ллаху вахдаху…', n: 1, ar: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ، وَلَا مُعْطِيَ لِمَا مَنَعْتَ، وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ', tr: 'Ля иляха илля-Ллаху вахдаху ля шарика лях, ляху-ль-мульку ва ляху-ль-хамд, ва хува ‘аля кулли шай’ин кадир. Аллахумма ля мани‘а лима а‘тайта, ва ля му‘тыя лима мана‘та, ва ля янфа‘у за-ль-джадди минка-ль-джадд.', ru: 'Нет божества, кроме Аллаха, Единственного, нет у Него сотоварища. Ему — власть и хвала, и Он над всем властен. О Аллах, никто не удержит того, что Ты дал, и никто не даст того, что Ты удержал, и богатство не поможет богатому перед Тобой.', src: 'аль-Бухари 844' },
      { title: 'Субхана-Ллах', z: 'subhanallah', n: 33, ar: 'سُبْحَانَ اللَّهِ', tr: 'Субхана-Ллах.', ru: 'Пречист Аллах.', src: 'аль-Бухари 843' },
      { title: 'Аль-хамду ли-Ллях', z: 'alhamdulillah', n: 33, ar: 'الْحَمْدُ لِلَّهِ', tr: 'Аль-хамду ли-Ллях.', ru: 'Хвала Аллаху.', src: 'аль-Бухари 843' },
      { title: 'Аллаху акбар', z: 'allahuakbar', n: 33, ar: 'اللَّهُ أَكْبَرُ', tr: 'Аллаху акбар.', ru: 'Аллах велик.', src: 'аль-Бухари 843' },
      { title: 'Аятуль-Курси', n: 1, ar: ak.ar || '', tr: ak.tr || '', ru: ak.ru || '', src: 'ан-Насаи, «ас-Сунан аль-кубра» 9848' }
    ]; })();
  const AZ_SETS = [['after', 'После намаза'], ['morning', 'Утренние'], ['evening', 'Вечерние'], ['sleep', 'Перед сном']];
  const AZ_P = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  // какой намаз сейчас «закрывают» азкары: текущий, а до Фаджра — Иша
  const azAfterFor = () => { const sk = skyState(); return sk && sk.current ? sk.current : 'isha'; };
  const azItems = (set) => (set === 'after' ? AZ_AFTER : D.AZKAR[set] || []);
  function azStatus(set, d) {
    if (set === 'after') { const n = AZ_P.filter((p) => d.s[p + 'Azkar']).length; return { done: n, total: 5, all: n === 5, line: n + ' из 5 сегодня' }; }
    if (set === 'sleep') { const P = slProgress(getDay(sleepKey())); return { done: P.done, total: P.total, all: P.all, line: P.all ? 'Прочитаны' : P.done + ' из ' + P.total }; }
    const c = set === 'morning' ? d.am : d.ae, L = D.AZKAR[set], n = L.filter((a, i) => (c[i] || 0) >= a.n).length;
    return { done: n, total: L.length, all: n === L.length, line: n === L.length ? 'Прочитаны' : n + ' из ' + L.length };
  }
  // набор, который подсвечен сейчас: после намаза — первые полтора часа, если ещё не отмечены; ночью — перед сном
  function azNow(d) {
    if (isNightNow()) return 'sleep';
    const sk = skyState();
    if (sk && sk.current && !d.s[sk.current + 'Azkar'] && sk.now - sk.T[sk.current] < 90 * 60000) return 'after';
    return azByTime();
  }
  const AZ_WHEN = { after: (d) => { const p = azAfterFor(); return 'Сейчас — после ' + NM_GEN(p) + ' · 2–3 минуты'; }, morning: () => 'После Фаджра и до полудня', evening: () => 'После Асра и до Магриба', sleep: () => 'После Иши, перед сном' };
  function NM_GEN(p) { return { fajr: 'Фаджра', dhuhr: isFriday(viewKey()) ? 'Джумы' : 'Зухра', asr: 'Асра', maghrib: 'Магриба', isha: 'Иши' }[p]; }
  // v3.19 · v2: раздел — один экран из плиток, без прокрутки. Внутри набора — короткий список, весь текст и счёт — в чтении по одному
  const ZIC = {
    tasbih: '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><circle cx="16" cy="4.5" r="2.4"/><circle cx="23.5" cy="7.5" r="2.4"/><circle cx="27" cy="14.5" r="2.4"/><circle cx="25" cy="22" r="2.4"/><circle cx="18.5" cy="27" r="2.4"/><circle cx="11" cy="26" r="2.4"/><circle cx="5.6" cy="20.5" r="2.4"/><circle cx="4.8" cy="12.8" r="2.4"/><circle cx="9" cy="6.6" r="2.4"/><path d="M16 9v9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    after: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 27V12l9-7 9 7v15z"/><path d="M12 27v-7a4 4 0 0 1 8 0v7"/><path d="M4 27h24"/></svg>',
    morning: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 22a8 8 0 0 1 16 0"/><path d="M16 6v4M5.5 11.5l2.8 2.8M26.5 11.5l-2.8 2.8M3 22h4M25 22h4M6 26h20"/></svg>',
    evening: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 20a8 8 0 0 1 16 0"/><path d="M3 20h26M7 24h18M11 28h10"/><path d="M16 4v6M13 7l3 3 3-3"/></svg>',
    sleep: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M25 19.5A10 10 0 1 1 13 6a8 8 0 0 0 12 13.5z"/><path d="M22 5v4M20 7h4"/></svg>',
    dua: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 27c-3-2-5-6-5-10V9a2 2 0 0 1 4 0v6"/><path d="M21 27c3-2 5-6 5-10V9a2 2 0 0 0-4 0v6"/><path d="M10 15l3 4M22 15l-3 4"/></svg>',
    learn: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8c4-2 8-2 12 1 4-3 8-3 12-1v17c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 9v17"/></svg>'
  };
  const zTile = (id, name, sub, frac, now, extra) => '<button class="zt zt-' + id + (frac >= 1 ? ' done' : '') + '" data-a="azOpen" data-v="' + id + '">' + (now ? '<span class="zt-now">Сейчас</span>' : '') +
    '<span class="zt-i">' + (frac >= 1 ? I.check : ZIC[id]) + '</span><span class="zt-n">' + name + '</span><span class="zt-s">' + sub + '</span>' + (extra || '') + '<span class="zt-bar"><i style="width:' + Math.round(Math.min(1, frac) * 100) + '%"></i></span></button>';
  function vZHub(d) {
    const now = azNow(d), z = D.ZIKRS[S.zSel], c = d.z[S.zSel] || 0, t = zT(S.zSel), out = [];
    out.push('<div class="zt-wide"><button class="zt-main" data-a="zView" data-v="tasbih"><span class="zt-i">' + ZIC.tasbih + '</span><span class="col grow" style="gap:2px;min-width:0"><span class="zt-n">Тасбих</span><span class="zt-s">' + z.short + '</span><span class="zt-s num"><b>' + c + '</b> из ' + t + (c && c < t ? ' · продолжить' : '') + '</span></span>' + ringSvg(44, c / t, c >= t, '') + '</button><button class="zt-all" data-a="zView" data-v="zlist">Все зикры ' + I.chev + '</button></div>');
    const st = (id) => azStatus(id, d), nm = { after: 'После намаза', morning: 'Утренние', evening: 'Вечерние', sleep: 'Перед сном' };
    const a = st('after'), m = st('morning'), e = st('evening'), s = st('sleep');
    out.push('<div class="zt-grid">' +
      zTile('after', nm.after, now === 'after' ? 'После ' + NM_GEN(azAfterFor()) + ' · ' + a.done + ' из 5' : a.done + ' из 5 сегодня', a.done / 5, now === 'after') +
      zTile('morning', nm.morning, m.all ? 'Прочитаны' : m.done + ' из ' + m.total, m.done / m.total, now === 'morning') +
      zTile('evening', nm.evening, e.all ? 'Прочитаны' : e.done + ' из ' + e.total, e.done / e.total, now === 'evening') +
      zTile('sleep', nm.sleep, s.all ? 'Прочитаны' : s.done + ' из ' + s.total, s.total ? s.done / s.total : 0, now === 'sleep') + '</div>');
    out.push('<div class="zt-row"><button class="zt zt-sm" data-a="zView" data-v="dua"><span class="zt-i">' + ZIC.dua + '</span><span class="col" style="gap:1px"><span class="zt-n">Дуа</span><span class="zt-s">' + D.DUAS.reduce((x, g) => x + g.items.length, 0) + ' на случаи</span></span></button>' +
      '<button class="zt zt-sm" data-a="zView" data-v="learn"><span class="zt-i">' + ZIC.learn + '</span><span class="col" style="gap:1px"><span class="zt-n">Учить</span><span class="zt-s">наизусть</span></span></button></div>');
    return out.join('');
  }
  const zBack = (to, label) => '<button class="z-back" data-a="' + (to === 'hub' ? 'azOpen' : 'zView') + '" data-v="' + (to === 'hub' ? '' : to) + '">' + I.chevL + label + '</button>';
  function vAzList(set, d) {
    const name = { after: 'После намаза', morning: 'Утренние азкары', evening: 'Вечерние азкары', sleep: 'Перед сном' }[set], st = azStatus(set, d), out = [];
    out.push('<div class="z-head">' + zBack('hub', 'Зикр') + '<span class="small sub num">' + st.line + '</span></div>');
    if (set === 'sleep') return out.join('') + vSleep();
    out.push('<div class="z-title"><span class="z-h1">' + (set === 'after' ? 'После ' + NM_GEN(azAfterFor()) : name) + '</span><span class="small sub">' + AZ_WHEN[set](d) + '</span></div>');
    out.push('<div class="row" style="gap:8px"><button class="btn gold grow" data-a="runStart" data-v="' + set + '">' + (st.done && !st.all ? 'Продолжить' : 'Начать') + '</button><button class="btn ghost" data-a="' + (set === 'after' ? 'azAfterDone' : 'azAll') + '">Отметить все</button></div>');
    const c = set === 'morning' ? d.am : set === 'evening' ? d.ae : null;
    out.push('<div class="card zl">' + azItems(set).map((a, i) => { const n = c ? Math.min(a.n, c[i] || 0) : 0, done = c ? n >= a.n : false;
      return '<button class="zl-row' + (done ? ' done' : '') + '" data-a="runStart" data-v="' + set + ':' + i + '"><span class="zl-ck">' + (done ? I.check : '<b class="num">' + (i + 1) + '</b>') + '</span><span class="col grow" style="gap:1px;min-width:0"><span class="zl-t">' + a.title + '</span><span class="zl-s">' + esc((a.tr || a.ru || '').replace(/<[^>]+>/g, '')) + '</span></span><span class="zl-n num">' + (c ? n + '/' : '×') + a.n + '</span></button>'; }).join('') + '</div>');
    if (set === 'after') out.push('<p class="small sub az-note">Предварительный набор: тексты ждут проверки знающим человеком.</p>');
    return out.join('');
  }
  /* v3.17.12 · тасбих по аудиту: одно главное действие — счёт; вся нижняя часть экрана — площадка;
     одно кольцо = счёт / цель с делениями на 33, 66, 99; золото только у прогресса; «Сбросить» отдельно и тихо */
  const TB_R = 104, TB_C = 2 * Math.PI * TB_R;
  function tbRing(c, t, cls) {
    const f = Math.min(1, c / t), notch = [].map((n) => { const a = (n / t) * 2 * Math.PI - Math.PI / 2;
      return '<line x1="' + (120 + Math.cos(a) * (TB_R - 7)).toFixed(1) + '" y1="' + (120 + Math.sin(a) * (TB_R - 7)).toFixed(1) + '" x2="' + (120 + Math.cos(a) * (TB_R + 7)).toFixed(1) + '" y2="' + (120 + Math.sin(a) * (TB_R + 7)).toFixed(1) + '"/>'; }).join('');
    return '<svg class="' + cls + '" viewBox="0 0 240 240" aria-hidden="true"><circle class="tr-t" cx="120" cy="120" r="' + TB_R + '"/><g class="tr-n">' + notch + '</g>' +
      '<circle class="tr-a' + (c >= t ? ' done' : '') + '" id="' + (cls === 'bl-ring' ? 'blArc' : 'tbArc') + '" cx="120" cy="120" r="' + TB_R + '" stroke-dasharray="' + TB_C.toFixed(1) + '" stroke-dashoffset="' + (TB_C * (1 - f)).toFixed(1) + '" transform="rotate(-90 120 120)"/></svg>';
  }
  /* v3.17.15 · текст зикра — в своей карточке; счёт — в карточке под ним: чётки (как были, без изменений) или одно кольцо.
     Под карточкой ничего нет: «Отменить» — значок в её углу, «Не глядя», «Сбросить» и вид счёта — в меню «⋯» */
  const tbBeads = () => S.set.tbView !== 'ring';
  const numLen = (c) => String(c).length; // длинные числа (1033) уменьшаются, чтобы не вылезать за круг
  function vTasbih(d) {
    const z = D.ZIKRS[S.zSel], c = d.z[S.zSel] || 0, t = zT(S.zSel), bd = tbBeads();
    const canUndo = c || (S.zUndo && S.zUndo.i === S.zSel && S.zUndo.k === viewKey());
    return '<div class="tb">' +
      '<div class="tb-top">' + zBack('hub', 'Зикр') + '<button class="tb-pick" data-a="sheet" data-v="zpick" aria-label="Сменить зикр: сейчас ' + esc(z.short) + '"><span>' + z.short + '</span>' + I.down + '</button>' +
        '<button class="tb-more" data-a="sheet" data-v="tbmenu" aria-label="Ещё: не глядя, сбросить, вид счёта">' + I.dots + '</button></div>' +
      '<div class="tb-txt' + (z.ar.length > 26 ? ' long' : '') + '"><p class="tb-ar" lang="ar">' + z.ar + '</p><p class="tb-tr">' + z.ru + '</p><p class="tb-ru">' + z.tr + '</p>' +
        (z.hd && HD[z.hd] ? '<button class="tb-hd" data-a="hdOpen" data-v="' + z.hd + '" aria-label="Хадис о награде">' + I.book + '</button>' : '') + '</div>' +
      vZImg(z, c) +
      '<div class="tb-padw"><button class="tb-pad' + (c >= t ? ' done' : '') + (bd ? ' bd' : '') + '" data-a="tap" aria-label="Засчитать один раз">' +
        (bd ? '<span class="tasbih" id="tasbih">' + beadsHtml(c) + '<span class="tap"><span class="tap-count num" id="tapCount" data-n="' + numLen(c) + '">' + c + '</span>' +
            '<span class="small" id="tapGoal">' + (c >= t ? 'цель выполнена' : 'из ' + t) + '</span></span></span>'
          : tbRing(c, t, 'tb-ring') + '<span class="tb-c"><b class="num" id="tapCount" data-n="' + numLen(c) + '">' + c + '</b><small id="tapGoal">' + (c >= t ? 'цель выполнена' : 'из ' + t) + '</small></span>' +
            '<span class="tb-hint">' + (c ? '' : 'Касайтесь в любом месте карточки') + '</span>') +
        '<i class="tb-rip"></i></button>' +
        '<button class="tb-undo-ic" id="tbUndo" data-a="tapUndo" aria-label="Отменить последнее касание"' + (canUndo ? '' : ' disabled') + '>' + I.undo + '</button></div>' +
      '</div>';
  }
  /* v3.17.12 · «не глядя» по аудиту: чёрный экран на весь Telegram; выход — только удержанием ✕ (касание ✕ тоже считается);
     число и подписи тусклые, но читаемые (≈6:1 и ≈4,6:1); отклик — там, где коснулся палец */
  let blindLock = null, blindTg = null;
  function vBlind() {
    if (!S.blind) return '';
    const d = getDay(viewKey()), c = d.z[S.zSel] || 0, z = D.ZIKRS[S.zSel], t = zT(S.zSel);
    return '<div class="blind" role="dialog" aria-label="Тасбих не глядя"><button class="blind-pad' + (c >= t ? ' done' : '') + '" data-a="blindTap" aria-label="Засчитать один раз: ' + esc(z.short) + '">' +
      '<span class="bl-top"><span class="bl-z">' + z.short + '</span><span class="bl-h">Касайтесь где угодно.<br>Чтобы выйти, удерживайте ✕</span></span>' +
      tbRing(c, t, 'bl-ring') + '<span class="bl-c"><b class="num" id="blindN" data-n="' + numLen(c) + '">' + c + '</b><small id="blGoal">' + (c >= t ? 'цель выполнена' : 'из ' + t) + '</small></span></button>' +
      '<span class="blind-x" role="button" aria-label="Выйти: удерживайте секунду">' + I.close + '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/></svg></span><i class="bl-rip"></i></div>';
  }
  function vZList(d) {
    const zg = zgOf(), L = zikrList(), got = L.filter((x) => ((d.z || [])[x.i] || 0) >= x.n).length;
    const order = D.ZIKRS.map((x, i) => i).sort((a, b) => ((zg[D.ZIKRS[b].id] ? 1 : 0) - (zg[D.ZIKRS[a].id] ? 1 : 0)) || a - b);
    return '<div class="z-head">' + zBack('tasbih', 'Тасбих') + '<button class="z-swap" data-a="sheet" data-v="zplan">' + (L.length ? 'План · ' + got + ' из ' + L.length : 'Составить план') + '</button></div>' +
      '<div class="z-title"><span class="z-h1">Все зикры</span><span class="small sub">Из плана — первыми</span></div>' +
      '<div class="card zl">' + zRows(d) + '</div>';
  }
  function zRows(d) {
    const zg = zgOf(), order = D.ZIKRS.map((x, i) => i).sort((a, b) => ((zg[D.ZIKRS[b].id] ? 1 : 0) - (zg[D.ZIKRS[a].id] ? 1 : 0)) || a - b);
    return order.map((i) => { const x = D.ZIKRS[i], n = d.z[i] || 0, t = zT(i);
        return '<button class="zl-row' + (n >= t ? ' done' : '') + (i === S.zSel ? ' on' : '') + '" data-a="zPick" data-v="' + i + '">' + ringSvg(34, n / t, n >= t, n >= t ? I.check : '') + '<span class="col grow" style="gap:1px;min-width:0"><span class="zl-t">' + x.short + (zg[x.id] ? ' <span class="zp-tag">план</span>' : '') + (ZI[x.id] ? ' <span class="z-im" title="Есть образ награды">' + ZI_GLYPH[ZI[x.id]] + '</span>' : '') + '</span><span class="zl-s">' + esc(x.tr) + '</span></span><span class="zl-n num">' + (n >= t ? n : n + '/' + t) + '</span></button>'; }).join('');
  }
  // поиск понимает простые слова, которых нет в названиях: «дорога», «болезнь», «спать», «еда»…
  const DUA_KW = { 'Сон и пробуждение': 'сон спать заснуть проснуться пробуждение кошмар ночь', 'Омовение, мечеть и азан': 'омовение вуду мечеть азан призыв намаз',
    'Дом, еда и одежда': 'дом выход вход еда кушать есть пить одежда туалет', 'В пути': 'дорога путь поездка путешествие транспорт машина самолёт поезд такси',
    'Трудности и болезнь': 'болезнь болеть боль больной исцеление тревога печаль горе страх беда грусть депрессия', 'Покаяние и важные мольбы': 'покаяние прощение истигфар истихара выбор решение вера',
    'Мольбы из Корана': 'знание учёба родители мама папа семья дети', 'Каждый день': 'чихание гнев злость дождь благодарность спасибо', 'Особые случаи': 'ифтар разговение пост рамадан ночь предопределения свадьба брак кладбище могила' };
  // ищем по началу слов: «еда» найдёт «еду», но не «беду»
  const duaHit = (h, q) => { const W = h.replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/i); return q.replace(/ё/g, 'е').split(/\s+/).filter(Boolean).every((w) => W.some((x) => x.startsWith(w))); };
  function duaListHtml() {
    const q = (S.duaQ || '').trim().toLowerCase(), out = [];
    let hits = 0;
    D.DUAS.forEach((g, gi) => {
      const items = g.items.map((it, ii) => [it, ii]).filter(([it]) => !q || duaHit((it.title + ' ' + (it.ru || '') + ' ' + (it.tr || '') + ' ' + g.cat + ' ' + (DUA_KW[g.cat] || '')).toLowerCase(), q));
      if (!items.length) return; hits += items.length;
      out.push('<div class="eyebrow" style="margin-top:6px">' + g.cat + '</div>');
      items.forEach(([it, ii]) => { const id = gi + '.' + ii, open = S.duaOpen === id;
        out.push('<div class="card" style="overflow:hidden"><button class="list-row" data-a="dua" data-v="' + id + '" aria-expanded="' + open + '"><span class="star" style="width:32px;height:32px">' + I.star8.replace(/40/g, '32') + '</span><span class="grow" style="font-size:15px;font-weight:800">' + sawH(it.title) + '</span>' + I.chev + '</button>' + (open ? duaBody(it) : '') + '</div>'); });
    });
    if (!hits) out.push('<p class="small sub" style="text-align:center;padding:24px 0">Ничего не нашлось. Попробуйте другое слово: «сон», «дорога», «болезнь».</p>');
    return out.join('');
  }
  function vDua() {
    return '<div class="z-head">' + zBack('hub', 'Зикр') + '</div><div class="z-title"><span class="z-h1">Дуа</span></div>' +
      '<label class="dua-q">' + I.search + '<input type="search" data-in="duaQ" placeholder="Найти: сон, дорога, болезнь…" value="' + esc(S.duaQ || '') + '" aria-label="Поиск дуа"></label>' +
      '<div id="duaList">' + duaListHtml() + '</div>';
  }
  function vZikr() {
    const k = viewKey(), d = getDay(k), v = S.zView;
    if (v === 'tasbih') return vTasbih(d);
    if (v === 'zlist') return vZList(d);
    if (v === 'dua') return vDua();
    if (v === 'learn') return '<div class="z-head">' + zBack('hub', 'Зикр') + '</div>' + vLearn();
    if (S.azTab) return vAzList(S.azTab, d);
    // без счётчика «N зикров сегодня»: число за день давит и превращает зикр в норму
    return '<div class="between" style="padding:0 4px;align-items:flex-end"><h1 class="h1" style="padding:0">Зикр</h1>' + (k === todayKey() ? '' : '<span class="small sub" style="font-weight:600;font-size:13px">' + fmtDate(k) + '</span>') + '</div>' + vZHub(d);
  }
  /* ----- чтение по одному: один зикр на экране, считаем касанием по большой площадке, набор — сам переходит дальше ----- */
  let runLock = null;
  function runItems(r) { return r.set === 'tasbih' ? [{ title: D.ZIKRS[r.zi].ru, ar: D.ZIKRS[r.zi].ar, tr: '', ru: D.ZIKRS[r.zi].tr, n: zT(r.zi), zi: r.zi }] : azItems(r.set); }
  function vRun() {
    const r = S.run; if (!r) return '';
    const L = runItems(r), name = r.set === 'tasbih' ? 'Тасбих' : r.set === 'after' ? 'После ' + NM_GEN(r.p) : (AZ_SETS.find((x) => x[0] === r.set) || [])[1] + ' азкары';
    if (r.done) return '<div class="run run-fin" role="dialog" aria-label="' + name + '"><div class="run-fin-in"><span class="run-ok">' + I.check + '</span><span class="run-fin-t">Готово</span><span class="small sub">' + name + ' — отмечено</span><button class="btn gold block" data-a="runClose">Закрыть</button></div></div>';
    const a = L[r.i], n = r.c, t = a.n, p = Math.min(1, n / t), R = 64, C = 2 * Math.PI * R;
    return '<div class="run" role="dialog" aria-label="' + name + '"><div class="run-top"><button class="icon-btn" data-a="runClose" aria-label="Закрыть">' + I.close + '</button><span class="run-name">' + name + '</span><span class="run-of num">' + (L.length > 1 ? (r.i + 1) + ' из ' + L.length : '') + '</span></div>' +
      (L.length > 1 ? '<div class="run-dots">' + L.map((x, i) => '<i class="' + (i < r.i ? 'ok' : i === r.i ? 'on' : '') + '"></i>').join('') + '</div>' : '') +
      // карточка текста: касание переключает арабский ↔ транскрипцию с переводом, «i» — хадис; свайп — соседний зикр
      '<div class="run-card" id="runCard"><div class="run-ch"><span class="run-t">' + a.title + '</span>' + (a.hd || a.src || a.source ? '<button class="run-i' + (r.m === 'hd' ? ' on' : '') + '" data-a="runMode" data-v="hd" aria-label="Источник и хадис">i</button>' : '') + '</div>' +
      '<button class="run-txt" data-a="runMode" data-v="tr" aria-label="Показать ' + (r.m === 'tr' ? 'арабский текст' : 'транскрипцию и перевод') + '">' +
        (r.m === 'hd' ? '<span class="run-hd">' + (a.hd ? brText(a.hd) : 'Источник: ' + (a.src || a.source)) + '</span>' + (a.hsrc ? '<span class="small sub">' + sawH(a.hsrc) + '</span>' : a.hd ? '' : '') :
          r.m === 'tr' ? (a.tr ? '<span class="run-tr">' + brText(a.tr) + '</span>' : '') + '<span class="run-ru">' + a.ru + '</span>' :
          '<span class="run-ar" lang="ar">' + a.ar + '</span>') + '</button>' +
      '<span class="run-sw">' + (r.m === 'ar' ? 'Коснитесь — транскрипция и перевод' : 'Коснитесь — арабский текст') + (a.src || a.source ? ' · ' + (a.src || a.source) : '') + '</span></div>' +
      '<button class="run-pad' + (n >= t ? ' full' : '') + '" data-a="runTap" aria-label="Засчитать"><svg class="run-ring" viewBox="0 0 150 150" aria-hidden="true"><circle cx="75" cy="75" r="' + R + '" class="rr-t"/><circle id="runArc" cx="75" cy="75" r="' + R + '" class="rr-a" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - p)).toFixed(1) + '" transform="rotate(-90 75 75)"/></svg><span class="run-n"><b class="num" id="runN">' + n + '</b><small class="num">' + (t > 1 ? 'из ' + t : 'раз') + '</small></span><span class="run-hint">' + (t === 1 ? 'Прочитали — коснитесь' : 'Каждое касание — один раз') + '</span></button>' +
      '<div class="run-ctl"><button class="btn ghost sm" data-a="runUndo">Отменить</button><button class="btn ghost sm" data-a="runNext">' + (r.i + 1 < L.length ? 'Дальше' : 'Завершить') + '</button></div></div>';
  }
  function runFinish() {
    const r = S.run, k = viewKey(), d = ensureDay(k);
    if (r.set === 'after') d.s[r.p + 'Azkar'] = 1;
    saveDay(k); S.run.done = true; haptic('notify', 'success'); render();
  }
  /* ===== v3.11: образы награды за зикр =====
     Пальмы — «Субхана-Ллахи-ль-‘Азыми ва би-хамдихи»: за каждое — пальма в раю (ат-Тирмизи 3464).
     Пена — «Субхана-Ллахи ва би-хамдихи» сто раз за день: грехи прощаются, даже если их как пены морской (аль-Бухари 6405).
     Оковы — полный тахлиль сто раз за день: как освобождение десяти рабов (аль-Бухари 6403, Муслим 2691).
     Это образы, а не картина рая: какой будет награда, знает только Аллах. */
  const ZI = { azim: 'palm', subhanbihamdi: 'foam', tahlilFull: 'free', hawqala: 'gem', kalimatan: 'mizan' };
  /* Образы рассчитаны ровно на сто раз: каждый зикр с 1-го по 100-й добавляет на картинку что-то своё.
     После сотого — вспыхивают уже выросшие пальмы, камни, огни. На 33 и 66 — волна света, на 100 — завершение. */
  // v3.13: весы — «Два слова, лёгкие для языка, тяжёлые на весах» (аль-Бухари 6406, Муслим 2694)
  const ZI_ORBS = (() => { const out = [], L = [[84, 48, 12], [80.6, 45, 11], [77.2, 42, 11], [73.8, 38, 10], [70.4, 35, 10], [67, 31, 9], [63.6, 27, 8], [60.2, 23, 8], [56.8, 19, 7], [53.4, 15, 6], [50, 11, 5], [46.6, 6, 3]];
    L.forEach((l) => { for (let i = 0; i < l[2]; i++) out.push({ x: 274 - l[1] / 2 + (i + 0.5) * (l[1] / l[2]), y: l[0] }); }); return out; })();
  const ziTilt = (c) => c ? 6 + 7 * Math.min(c, 100) / 100 : 0;
  const ziPanT = (c, side) => { const a = ziTilt(c) * Math.PI / 180, dy = 98 * Math.sin(a), dx = 98 * (1 - Math.cos(a)); return 'translate(' + (side * dx).toFixed(2) + 'px, ' + (-side * dy).toFixed(2) + 'px)'; };
  const ziOrb = (i, drop) => '<circle class="zm-o' + (drop ? ' drop' : '') + '" cx="' + ZI_ORBS[i].x.toFixed(1) + '" cy="' + ZI_ORBS[i].y + '" r="1.9"/>';
  // v3.12: сокровищница — «Ля хауля ва ля куввата илля би-Ллях» — одно из сокровищ рая (аль-Бухари 6384, Муслим 2704)
  const ZI_GEMS = (() => { const r = lrnRng(6384), out = []; const L = [[93, 104, 14], [88.8, 98, 13], [84.6, 92, 12], [80.4, 84, 11], [76.2, 76, 10], [72, 68, 9], [67.8, 58, 8], [63.6, 48, 7], [59.4, 38, 6], [55.2, 28, 5], [51, 18, 3], [47, 8, 2]];
    L.forEach((l, li) => { for (let i = 0; i < l[2]; i++) out.push({ x: 180 - l[1] / 2 + (i + 0.5) * (l[1] / l[2]) + (r() - 0.5) * 3, y: l[0] + (r() - 0.5) * 2.4, t: Math.floor(r() * 5), a: Math.round((r() - 0.5) * 40), l: li }); });
    return out; })();
  const ziGem = (g, drop) => '<g class="zg' + (drop ? ' drop' : '') + '" data-y="' + g.y.toFixed(1) + '" transform="translate(' + g.x.toFixed(1) + ' ' + g.y.toFixed(1) + ') rotate(' + g.a + ') scale(1.12)"><g class="zg-in">' +
    (g.t === 4 ? '<circle class="zg-p" r="3.6"/><circle class="zg-h" cx="-1.1" cy="-1.2" r="1.1"/>' : '<path class="zg-' + g.t + '" d="M0-5L4.2-1.2 0 5-4.2-1.2z"/><path class="zg-h" d="M0-5L4.2-1.2H-4.2z"/>') + '</g></g>';
  const ZI_GLYPH = { // значки в сетке зикров
    palm: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 9c-2-3-6-4-9-2 3 0 6 1 8 3-3-1-6 0-8 3 3-2 6-2 8-2v11h2V11c2 0 5 0 8 2-2-3-5-4-8-3 2-2 5-3 8-3-3-2-7-1-9 2z"/></svg>',
    foam: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 15c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5 0"/><circle cx="7" cy="8" r="1.6"/><circle cx="12.5" cy="6" r="2"/><circle cx="17" cy="9" r="1.3"/></svg>',
    mizan: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v17M7 20h10M4 7l16-3M4 7l-2.5 6h5zM20 4l-2.5 6h5z"/><path d="M1.5 13a2.5 2.5 0 0 0 5 0M17.5 10a2.5 2.5 0 0 0 5 0" fill="currentColor"/></svg>',
    gem: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4h10l4 5-9 11L3 9z" opacity=".35"/><path d="M7 4h10l4 5H3z"/><path d="M12 20 8 9h8z" opacity=".7"/></svg>',
    free: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 7a4 4 0 0 1 6 0M15 7l2 3M9 7 7 10"/><circle cx="12" cy="15" r="5"/><path d="M12 3v1"/></svg>'
  };
  // сто мест для сегодняшних пальм: шесть рядов в перспективе; сажаются вразброс, крупные — чуть раньше
  const ZI_SLOTS = (() => {
    const rows = [[97, 0.2, 24], [102, 0.26, 21], [108, 0.33, 18], [116, 0.43, 15], [127, 0.56, 12], [144, 0.76, 10]], out = [], r = lrnRng(31);
    rows.forEach((w, ri) => { for (let i = 0; i < w[2]; i++) { const step = 348 / w[2]; out.push({ x: 6 + step * (i + 0.5) + (r() - 0.5) * step * 0.6, y: w[0] + (r() - 0.5) * 2.4, s: w[1] * (0.92 + r() * 0.16), r: ri }); } });
    return out;
  })();
  const ZI_ORDER = (() => { const r = lrnRng(3464); return ZI_SLOTS.map((p, i) => ({ i, k: r() - p.r * 0.14 })).sort((a, b) => a.k - b.k).map((x) => x.i); })();
  // пена — шапками по гребням волн: 20 шапок по 5 пузырьков
  const ZI_FOAM = (() => { const r = lrnRng(6405), out = [], crests = [[71, 4, 0.8], [89, 5, 1], [108, 5, 1.2], [128, 6, 1.45]];
    crests.forEach((c) => { for (let k = 0; k < c[1]; k++) { const cx = 14 + (k + 0.5) * (332 / c[1]) + (r() - 0.5) * 30, cy = c[0] + (r() - 0.5) * 4;
      for (let j = 0; j < 5; j++) out.push({ x: cx + (j - 2) * 4.2 * c[2] + (r() - 0.5) * 2, y: cy - Math.abs(j - 2) * -0.8 * c[2] + (r() - 0.5) * 2.4 - (j === 2 ? 1.5 * c[2] : 0), r: (1.7 + r() * 1.5) * c[2] }); } });
    return out.slice(0, 100); })();
  const ziPalm = (cls) => '<g class="zp-in' + (cls ? ' ' + cls : '') + '"><path class="zp-tr" d="M0 0C2-18 4-36 1-54"/><path class="zp-rg" d="M0 0C2-18 4-36 1-54"/>' +
    '<g class="zp-fr"><path class="zp-l2" d="M1-54C-8-62-22-60-30-47-20-54-10-55 1-54z"/><path class="zp-l2" d="M1-54C10-62 24-60 31-46 21-54 11-55 1-54z"/>' +
    '<path class="zp-l1" d="M1-54C-6-66-18-70-27-66-16-63-8-60 1-54z"/><path class="zp-l1" d="M1-54C8-66 20-70 29-65 18-63 10-60 1-54z"/><path class="zp-l1" d="M1-54C-1-64 3-72 9-75 6-68 4-61 1-54z"/>' +
    '<path class="zp-l2" d="M1-54C-4-60-12-57-16-48-10-52-5-54 1-54z"/><path class="zp-l2" d="M1-54C6-60 14-57 18-48 12-52 7-54 1-54z"/>' +
    '<circle class="zp-d" cx="-1.5" cy="-50" r="2.2"/><circle class="zp-d" cx="3" cy="-49.5" r="2.2"/><circle class="zp-d" cx="0.8" cy="-46.5" r="2.2"/><circle class="zp-d" cx="4.6" cy="-46" r="1.8"/></g></g>';
  function ziSlot(i, grow) { const p = ZI_SLOTS[ZI_ORDER[i]]; return '<g class="zp" data-y="' + p.y.toFixed(1) + '" transform="translate(' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ') scale(' + p.s.toFixed(3) + ')">' + ziPalm(grow ? 'grow' : '') + '</g>'; }
  function ziTotal(id) { const zi = D.ZIKRS.findIndex((z) => z.id === id); let n = 0; Object.keys(S.days).forEach((k) => { n += ((S.days[k].z || [])[zi] || 0); }); return n; }
  function ziCap(kind, c) {
    const nf = (n) => n.toLocaleString('ru-RU');
    if (kind === 'palm') { const t = ziTotal('azim'); return c ? '<span>Сегодня: <b class="num">' + nf(c) + '</b> ' + plural(c, 'пальма', 'пальмы', 'пальм') + '</span><span>Всего: <b class="num">' + nf(t) + '</b></span>' : '<span>Каждое — пальма в раю' + (t ? ' · всего: <b class="num">' + nf(t) + '</b>' : '') + '</span>'; }
    if (kind === 'mizan') return c ? '<span>Сегодня: <b class="num">' + nf(c) + '</b> ' + plural(c, 'раз', 'раза', 'раз') + '</span><span class="zi-ok">тяжелы на весах</span>' : '<span>Лёгкие для языка — тяжёлые на весах</span>';
    if (kind === 'gem') { const t = ziTotal('hawqala'); return c ? '<span>Сегодня: <b class="num">' + nf(c) + '</b> ' + plural(c, 'сокровище', 'сокровища', 'сокровищ') + '</span><span>Всего: <b class="num">' + nf(t) + '</b></span>' : '<span>Каждое — одно из сокровищ рая' + (t ? ' · всего: <b class="num">' + nf(t) + '</b>' : '') + '</span>'; }
    if (kind === 'foam') return c >= 100 ? '<span class="zi-ok">Прощены грехи, даже если их как пены морской</span>' : '<span>Пены осталось: <b class="num">' + (100 - c) + '</b> из 100</span><span>за день</span>';
    const fr = Math.min(10, Math.floor(c / 10));
    return c >= 100 ? '<span class="zi-ok">Как освобождение десяти рабов · +100 добрых дел · −100 плохих</span>' : '<span>Освобождено: <b class="num">' + fr + '</b> из 10</span><span>следующий — через <b class="num">' + (10 - (c % 10)) + '</b></span>';
  }
  // opt.life — картинка для «Моего сада» (за всё время): без подписи и метки, своя пара градиентов, before — сколько было раньше
  function vZImg(z, c, opt) {
    opt = opt || {};
    const kind = ZI[z.id]; if (!kind) return '';
    const sx = opt.life ? z.id : '', SKY = 'url(#ziSky' + sx + ')', SUN = 'url(#ziSun' + sx + ')', tod = (kind === 'palm' || kind === 'foam' || kind === 'mizan') ? todPhase() : '';
    let svg = '<svg class="zi-svg" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>' +
      '<linearGradient id="ziSky' + sx + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="zi-s1"/><stop offset="1" class="zi-s2"/></linearGradient>' +
      '<radialGradient id="ziSun' + sx + '" cx="0.5" cy="0.5" r="0.5"><stop offset="0" class="zi-sun0"/><stop offset="1" class="zi-sun1"/></radialGradient></defs>' +
      '<rect width="360" height="150" fill="' + SKY + '"/>';
    if (kind === 'palm') {
      const before = opt.before != null ? opt.before : Math.max(0, ziTotal('azim') - c), far = Math.min(40, before), r = lrnRng(777);
      svg += '<g class="zi-far">' + ZI_NSTARS + '<g class="zi-sunG"><circle cx="262" cy="90" r="78" fill="' + SUN + '"/><circle class="zi-sun" cx="262" cy="88" r="13"/></g>' +
        '<g class="zi-moonG"><circle cx="78" cy="34" r="40" fill="' + SUN + '"/><path class="zi-moon" d="M84 22a13 13 0 1 0 5.5 24 10 10 0 1 1-5.5-24z"/></g></g>' +
        '<path class="zi-h2" d="M0 94C60 84 120 87 190 91S310 84 360 89V150H0z"/>';
      for (let i = 0; i < far; i++) svg += '<g class="zp-far" transform="translate(' + (4 + r() * 352).toFixed(1) + ' ' + (89 + r() * 5).toFixed(1) + ') scale(' + (0.13 + r() * 0.06).toFixed(3) + ')">' + ziPalm('') + '</g>';
      svg += '<path class="zi-h1" d="M0 100C80 94 160 97 240 100S330 95 360 97V150H0z"/><path class="zi-river" d="M-10 152C60 141 120 136 200 133S300 127 370 125"/>' +
        (opt.stage >= 3 ? '<g class="zi-glint">' + [[40, 145], [92, 139], [150, 135.5], [205, 133], [262, 130], [318, 127]].map((q, i) => '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="1.4" style="animation-delay:' + (i * 0.37).toFixed(2) + 's"/>').join('') + '</g>' : '');
      const n = Math.min(c, 100), list = Array.from({ length: n }, (_, i) => ({ i, y: ZI_SLOTS[ZI_ORDER[i]].y })).sort((a, b) => a.y - b.y);
      svg += '<g class="zp-today zi-near">' + list.map((x) => ziSlot(x.i, false)).join('') + '</g>';
    } else if (kind === 'mizan') {
      svg += '<g class="zi-far">' + ZI_NSTARS + '</g><circle class="zm-halo" cx="274" cy="78" r="72" fill="' + SUN + '" style="opacity:' + (c ? (0.45 + 0.55 * Math.min(c, 100) / 100).toFixed(2) : 0) + '"/>' +
        '<path class="zm-floor" d="M0 136C90 131 270 131 360 136V150H0z"/>' +
        '<path class="zm-base" d="M160 136L168 126H192L200 136z"/><rect class="zm-pole" x="178" y="34" width="4" height="93" rx="2"/><circle class="zm-fin" cx="180" cy="27" r="5"/>' +
        '<g class="zm-beam" style="transform:rotate(' + ziTilt(c).toFixed(2) + 'deg)"><rect class="zm-bar" x="82" y="35" width="196" height="3.4" rx="1.7"/><circle class="zm-fin" cx="180" cy="36.7" r="3.4"/></g>' +
        '<g class="zm-pan zm-l" style="transform:' + ziPanT(c, 1) + '"><path class="zm-str" d="M84 37L62 86M84 37L106 86"/><path class="zm-bowl" d="M56 86H112C108 100 60 100 56 86z"/></g>' +
        '<g class="zm-pan zm-r" style="transform:' + ziPanT(c, -1) + '"><path class="zm-str" d="M276 37L252 86M276 37L298 86"/><path class="zm-bowl" d="M246 86H302C298 100 250 100 246 86z"/>' +
        '<g class="zm-orbs">' + Array.from({ length: Math.min(c, 100) }, (_, i) => ziOrb(i, false)).join('') + '</g><g class="zm-fx"></g></g>';
    } else if (kind === 'gem') {
      const list = ZI_GEMS.slice(0, Math.min(c, 100)).slice().sort((a, b) => a.y - b.y);
      svg += '<g class="zi-far"><circle cx="180" cy="88" r="110" fill="' + SUN + '"/>' +
        '<g class="zt-rays">' + [-70, -45, -22, 0, 22, 45, 70].map((a) => '<path transform="rotate(' + a + ' 180 90)" d="M176 90L170 -20H190L184 90z"/>').join('') + '</g>' +
        '<g class="zf-stars"><circle cx="34" cy="26" r=".9"/><circle cx="78" cy="60" r=".7"/><circle cx="300" cy="22" r="1"/><circle cx="330" cy="70" r=".7"/><circle cx="262" cy="44" r=".8"/><circle cx="100" cy="18" r=".8"/></g></g>' +
        '<path class="zt-floor" d="M0 128C90 122 270 122 360 128V150H0z"/>' +
        '<path class="zt-lid" d="M124 92L132 58Q180 46 228 58L236 92z"/><path class="zt-band" d="M128 76L132 58Q180 46 228 58L232 76" fill="none"/>' +
        '<ellipse class="zt-glow" cx="180" cy="94" rx="62" ry="11"/>' +
        '<g class="zt-gems">' + list.map((g) => ziGem(g, false)).join('') + '</g>' +
        '<rect class="zt-front" x="116" y="96" width="128" height="38" rx="6"/><rect class="zt-trim" x="116" y="96" width="128" height="6" rx="3"/>' +
        '<rect class="zt-trim" x="140" y="96" width="6" height="38"/><rect class="zt-trim" x="214" y="96" width="6" height="38"/>' +
        '<rect class="zt-lock" x="172" y="104" width="16" height="18" rx="3"/><path class="zt-key" d="M180 109.5a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8zM179 113.6h2l.6 5h-3.2z"/>' +
        // прежние дни — россыпь золотых монет у сундука
        (() => { const before = opt.before != null ? opt.before : Math.max(0, ziTotal('hawqala') - c), n2 = Math.min(36, before), r = lrnRng(2704); let h = '<g class="zt-coins">';
          for (let i = 0; i < n2; i++) { const side = i % 2 ? 1 : -1, x = 180 + side * (70 + r() * 90), y = 132 + r() * 12; h += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="4.2" ry="1.7"/>'; }
          return h + '</g>'; })();
    } else if (kind === 'foam') {
      svg += '<g class="zi-far"><g class="zi-moonG"><circle cx="292" cy="32" r="46" fill="' + SUN + '"/><path class="zi-moon" d="M300 18a14 14 0 1 0 6 26 11 11 0 1 1-6-26z"/></g>' +
        '<g class="zi-sunG"><circle cx="290" cy="44" r="60" fill="' + SUN + '"/><circle class="zi-sun" cx="290" cy="44" r="12"/></g></g>' +
        '<g class="zf-stars"><circle cx="40" cy="22" r=".9"/><circle cx="96" cy="40" r=".7"/><circle cx="150" cy="16" r="1"/><circle cx="208" cy="34" r=".7"/><circle cx="250" cy="12" r=".8"/><circle cx="340" cy="54" r=".7"/></g>' +
        '<g class="zf-shine"><rect x="272" y="76" width="40" height="1.6" rx=".8"/><rect x="262" y="88" width="58" height="1.6" rx=".8"/><rect x="278" y="100" width="30" height="1.6" rx=".8"/><rect x="258" y="114" width="64" height="1.6" rx=".8"/><rect x="274" y="128" width="36" height="1.6" rx=".8"/><rect x="266" y="140" width="50" height="1.6" rx=".8"/></g>' +
        ['zf-w1', 'zf-w2', 'zf-w3', 'zf-w4'].map((cl, i) => { const y = 70 + i * 19.5; return '<path class="zf-w ' + cl + '" d="M-60 ' + y + 'q15 -6 30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0V150H-60z"/>'; }).join('') +
        '<g class="zf-foam">' + ZI_FOAM.map((b, i) => '<circle class="zf-b' + (i < c ? ' gone' : '') + '" cx="' + b.x.toFixed(1) + '" cy="' + b.y.toFixed(1) + '" r="' + b.r.toFixed(1) + '"/>').join('') + '</g>';
    } else {
      // каждые десять — одни оковы открываются; между ними золотое кольцо вокруг оков заполняется по десятой
      const fr = Math.min(10, Math.floor(c / 10));
      svg += '<g class="zi-far"><circle cx="180" cy="150" r="120" fill="' + SUN + '"/></g>' +
        '<rect class="zr-beam" x="10" y="16" width="340" height="5" rx="2.5"/><path class="zr-ground" d="M0 136C90 132 270 132 360 136V150H0z"/>';
      for (let i = 0; i < 10; i++) { const x = 27 + i * 34;
        svg += '<g class="zr' + (i < fr ? ' open done' : '') + '" data-i="' + i + '" transform="translate(' + x + ' 0)"><circle class="zr-bolt" cx="0" cy="21" r="2.6"/>' +
          '<g class="zr-chain"><ellipse cx="0" cy="31" rx="3.2" ry="6"/><ellipse cx="0" cy="43" rx="3.2" ry="6"/><ellipse cx="0" cy="55" rx="3.2" ry="6"/><ellipse cx="0" cy="67" rx="3.2" ry="6"/></g>' +
          '<circle class="zr-ring" cx="0" cy="84" r="14.5" pathLength="10" transform="rotate(-90 0 84)" stroke-dasharray="' + (i === fr ? c % 10 : 0) + ' 10"/>' +
          '<g class="zr-cuff"><path class="zr-a" d="M0 74a10 10 0 0 0 0 20"/><path class="zr-b" d="M0 74a10 10 0 0 1 0 20"/></g>' +
          '<g class="zr-star"><circle cx="0" cy="84" r="13" class="zr-glow"/><path class="zr-st" d="M0 75l2.4 6.6 6.6 2.4-6.6 2.4L0 93l-2.4-6.6L-9 84l6.6-2.4z"/></g></g>'; }
    }
    svg += '</svg>';
    const cls = 'zi zi-' + kind + ((kind === 'foam' || kind === 'free') && c >= 100 ? ' clean' : '') + (kind === 'mizan' && c ? ' full' : '') + (tod ? ' tod-' + tod : '') + (opt.stage ? ' stg-' + opt.stage : '');
    if (opt.life) return '<div class="' + cls + ' still"><div class="zi-stage">' + svg + '</div></div>';
    return '<div class="' + cls + '" id="zImg" data-k="' + kind + '"><div class="zi-stage">' + svg +
      '<div class="zi-fxl" aria-hidden="true"></div>' +
      '<button class="zi-tag" data-a="ziInfo" aria-expanded="' + !!S.ziInfo + '" aria-label="Что это за картинка">образ <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/></svg></button></div>' +
      (S.ziInfo ? '<div class="zi-note">Это лишь образ, а не картина рая: какой будет награда, знает только Аллах. Само обещание — в хадисе («Хадис о награде»).</div>' : '') +
      '<div class="zi-cap" id="zImgCap">' + ziCap(kind, c) + '</div></div>';
  }
  const ZI_NSTARS = '<g class="zi-nstars"><circle cx="24" cy="14" r=".8"/><circle cx="60" cy="58" r=".6"/><circle cx="118" cy="20" r=".9"/><circle cx="160" cy="46" r=".6"/><circle cx="204" cy="12" r=".8"/><circle cx="238" cy="36" r=".6"/><circle cx="300" cy="18" r=".9"/><circle cx="338" cy="50" r=".7"/><circle cx="140" cy="70" r=".5"/><circle cx="270" cy="64" r=".5"/></g>';
  // v3.14: небо в образах живёт по времени суток — по времени намазов, а без места — по часам
  function todPhase() {
    const now = Date.now(), T = prayerTimes(todayKey());
    if (T && T.fajr && T.isha) {
      const t = (x) => +T[x];
      if (now < t('fajr') || now >= t('isha')) return 'night';
      if (now < t('sunrise') + 25 * 60000) return 'dawn';
      if (now < t('asr')) return 'day';
      if (now < t('maghrib')) return 'gold';
      return 'dusk';
    }
    const d = new Date(now), h = d.getHours() + d.getMinutes() / 60;
    return h < 5 ? 'night' : h < 7.5 ? 'dawn' : h < 15.5 ? 'day' : h < 18 ? 'gold' : h < 19.5 ? 'dusk' : 'night';
  }
  // искра: от бусин тасбиха — в то место картинки, где сейчас появится награда
  const ziCalm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  function ziSpark(target) {
    if (!target || ziCalm() || document.querySelectorAll('.zi-spark').length > 8) return;
    const from = $('[data-a="tap"]'); if (!from) return;
    const a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
    if (b.bottom < 0 || b.top > innerHeight || !b.width) return;
    const zm = parseFloat(getComputedStyle(document.documentElement).zoom) || 1; // если страница масштабирована
    const sx = (a.left + a.width / 2) / zm, sy = (a.top + a.height * 0.32) / zm, tx = (b.left + b.width / 2) / zm, ty = (b.top + b.height / 2) / zm;
    const mx = (sx + tx) / 2 + (tx > sx ? -40 : 40), my = Math.min(sy, ty) - 30;
    const el = document.createElement('i'); el.className = 'zi-spark'; document.body.appendChild(el);
    if (!el.animate) { el.remove(); return; }
    el.animate([{ transform: 'translate(' + sx + 'px,' + sy + 'px) scale(.5)', opacity: 0 }, { transform: 'translate(' + mx + 'px,' + my + 'px) scale(1.1)', opacity: 1, offset: 0.55 }, { transform: 'translate(' + tx + 'px,' + ty + 'px) scale(.5)', opacity: 0.9 }],
      { duration: 380, easing: 'cubic-bezier(.4,0,.6,1)' }).onfinish = () => el.remove();
  }
  // 33 и 66 — волна света; 100 — завершение: свет, искры, «Аль-хамду ли-Ллях»
  function ziMilestone(box, c) {
    const fxl = box.querySelector('.zi-fxl'); if (!fxl) return;
    const fin = c === 100;
    fxl.innerHTML = '<i class="zi-sweep"></i>' + (fin ? '<i class="zi-burst"></i>' + Array.from({ length: 22 }, (_, i) => '<i class="zi-pt" style="left:' + (4 + (i * 41) % 92) + '%;animation-delay:' + ((i % 7) * 0.07).toFixed(2) + 's;--h:' + (40 + (i * 17) % 60) + 'px"></i>').join('') : '') +
      '<b class="zi-mile' + (fin ? ' fin' : '') + '">' + c + (fin ? '<small>Аль-хамду ли-Ллях</small>' : '') + '</b>';
    box.classList.remove('m', 'fin'); void box.offsetWidth; box.classList.add(fin ? 'fin' : 'm');
    clearTimeout(box._mt); box._mt = setTimeout(() => { fxl.innerHTML = ''; box.classList.remove('m', 'fin'); }, fin ? 2600 : 1500);
  }
  // один зикр — один шаг образа, без полной перерисовки (чтобы анимация не сбивалась)
  function zImgStep(c) {
    const box = $('#zImg'); if (!box) return;
    const kind = box.getAttribute('data-k'), svg = box.querySelector('svg');
    let target = null;
    const shine = (all) => { const q = all[(c * 7) % all.length]; if (q) { q.classList.remove('shine'); void q.getBBox(); q.classList.add('shine'); target = q; } };
    if (kind === 'palm') {
      const g = svg.querySelector('.zp-today');
      if (c <= 100) {
        const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); tmp.innerHTML = ziSlot(c - 1, true);
        const node = tmp.firstChild, y = +node.getAttribute('data-y');
        g.insertBefore(node, [...g.children].find((x) => +x.getAttribute('data-y') > y) || null); target = node;
      } else shine(g.querySelectorAll('.zp'));
    } else if (kind === 'mizan') {
      svg.querySelector('.zm-beam').style.transform = 'rotate(' + ziTilt(c).toFixed(2) + 'deg)';
      svg.querySelector('.zm-l').style.transform = ziPanT(c, 1); svg.querySelector('.zm-r').style.transform = ziPanT(c, -1);
      svg.querySelector('.zm-halo').style.opacity = (0.45 + 0.55 * Math.min(c, 100) / 100).toFixed(2);
      if (c <= 100) { svg.querySelector('.zm-orbs').insertAdjacentHTML('beforeend', ziOrb(c - 1, true)); target = svg.querySelector('.zm-orbs').lastChild; }
      else target = svg.querySelector('.zm-r .zm-bowl');
      const fx = svg.querySelector('.zm-fx'), r = lrnRng(c * 13);
      fx.innerHTML = Array.from({ length: 4 }, () => '<circle class="zm-p" cx="' + (258 + r() * 32).toFixed(1) + '" cy="' + (60 + r() * 14).toFixed(1) + '" r="' + (0.9 + r() * 1.2).toFixed(1) + '" style="animation-delay:' + (0.36 + r() * 0.2).toFixed(2) + 's"/>').join('');
    } else if (kind === 'gem') {
      const g = svg.querySelector('.zt-gems');
      if (c <= 100) {
        const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); tmp.innerHTML = ziGem(ZI_GEMS[c - 1], true);
        const node = tmp.firstChild, y = +node.getAttribute('data-y');
        g.insertBefore(node, [...g.children].find((x) => +x.getAttribute('data-y') > y) || null); target = node;
      } else shine(g.querySelectorAll('.zg'));
      box.classList.remove('pulse'); void box.offsetWidth; box.classList.add('pulse');
    } else if (kind === 'foam') {
      const b = svg.querySelectorAll('.zf-b')[c - 1]; if (b) { b.classList.add('pop'); target = b; }
      if (c === 100) setTimeout(() => box.classList.add('clean'), 400);
    } else if (kind === 'free') {
      const i = Math.floor((c - 1) / 10);
      if (c <= 100) {
        const z = svg.querySelector('.zr[data-i="' + i + '"]'), ring = z && z.querySelector('.zr-ring');
        if (ring) { ring.setAttribute('stroke-dasharray', ((c - 1) % 10 + 1) + ' 10'); target = z.querySelector('.zr-cuff'); }
        if (c % 10 === 0 && z) setTimeout(() => z.classList.add('open'), 380);
      }
      if (c === 100) setTimeout(() => box.classList.add('clean'), 400);
    }
    ziSpark(target);
    if (S.set.snd) setTimeout(() => sfx(c > 100 ? 'shine' : kind), 340);
    if (c === 33 || c === 66 || c === 100) setTimeout(() => { ziMilestone(box, c); sfx(c === 100 ? 'fin' : 'mile'); }, 380);
    const cap = $('#zImgCap'); if (cap) cap.innerHTML = ziCap(kind, c);
  }
  /* v3.17: чётки — 33 бусины на нити. Каждое нажатие перекатывает одну бусину через разрыв у «имама», остальные сдвигаются;
     на каждой 33-й нить вспыхивает, и круг начинается снова. Бусина — rotate(угол) от центра круга */
  function beadA(i, c) { const r = c > 0 ? Math.floor((c - 1) / 33) : 0, k = c - 33 * r, on = i < k, j = on ? k - 1 - i : i - k; return { on, j, a: (on ? 31.5 + 9 * j : -31.5 - 9 * j) + 360 * r }; }
  function beadsHtml(c) {
    let h = '<span class="bd-th" aria-hidden="true"></span><span class="bd-im" aria-hidden="true"></span>';
    for (let i = 0; i < 33; i++) { const b = beadA(i, c); h += '<span class="bead' + (b.on ? ' on' : '') + '" style="transform:rotate(' + b.a + 'deg) translateY(-126px)"></span>'; }
    return h;
  }
  function beadsSet(ts, c) {
    ts.querySelectorAll('.bead').forEach((e, i) => { const b = beadA(i, c); e.style.transitionDelay = Math.min(b.j * 7, 190) + 'ms'; e.style.transform = 'rotate(' + b.a + 'deg) translateY(-126px)'; e.classList.toggle('on', b.on); });
    if (c > 0 && c % 33 === 0 && !REDUCE) { ts.classList.remove('rnd'); void ts.offsetWidth; ts.classList.add('rnd'); }
  }

  /* ===== Коран: вкладка и читалка =====
     Арабский текст и шрифт — Комплекс короля Фахда (KFGQPC HAFS Uthmanic Script, версия 18): лежат в самом приложении (quran/, fonts/).
     Текст сверен с двумя независимыми наборами (Kh. Hosny и «Академия Корана») — совпадение по буквам во всех 6 236 аятах.
     Перевод смыслов — Э. Кулиев (api.alquran.cloud, сохраняется на телефоне). Толкование — ас-Саади (блок «тафсир»). */
  const RD_DEF = { bg: 'night', fs: 3, as: 3, font: 'book', ar: true, ru: true, auto: true, full: true, lay: 'book', tap: 'act' };
  const tapTafsir = (R) => R && R.mode !== 'tf' && rd().tap === 'tf' && !!sai(); // нажатие на аят сразу открывает толкование
  const RD_FS = [15, 16.5, 18, 20, 22.5], RD_AS = [24, 27, 30, 34, 38];
  const RD_BG = { night: ['Ночь', '#0C1120'], sepia: ['Сепия', '#F3EBDC'], day: ['День', '#FBFAF7'], sky: ['Небо', ''] };
  const rd = () => Object.assign({}, RD_DEF, S.set.rd || {});
  const BASMALA = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
  const arNoNum = (t) => String(t || '').replace(/ [٠-٩]+$/, '');
  const QI = {
    toc: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    down: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="opacity:.6"><path d="m6 9 6 6 6-6"/></svg>',
    left: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
    right: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    copy: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
    share: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
    more: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>'
  };
  const STAR = (n) => '<span class="star">' + I.star8 + '<span style="position:relative">' + n + '</span></span>';
  function juzOf(s, a) { let j = 1; for (let i = 0; i < D.JUZ_START.length; i++) { const x = D.JUZ_START[i]; if (x[0] < s || (x[0] === s && x[1] <= a)) j = i + 1; else break; } return j; }
  const pagesLabel = (s) => { const p = D.SURAH_PAGE[s - 1]; return p[0] === p[1] ? 'стр. ' + p[0] : 'стр. ' + p[0] + '–' + p[1]; };
  const ayahsLabel = (n) => n + ' ' + plural(n, 'аят', 'аята', 'аятов');

  function tfPlan() { // состояние плана тафсира ас-Саади, если он есть
    const P = S.read;
    if (!isSaadi(P)) return null;
    const st = rState();
    return st ? { P, st, cur: readG(P), day: tfToday(st) } : null;
  }
  const readMins = (g1, g2) => { const X = sai(); return X && g2 >= g1 ? Math.max(1, Math.round((X.cum[g2 + 1] - X.cum[g1]) * 10 / 1100)) : 0; };
  function surahTf(s, cur) { // доля прочитанного толкования суры
    const X = sai(); if (!X || cur < 0) return 0;
    const g0 = X.st[s - 1], g1 = g0 + D.SURAH_AYAHS[s - 1] - 1;
    if (cur < g0) return 0;
    if (cur >= g1) return 1;
    return (X.cum[cur + 1] - X.cum[g0]) / Math.max(1, X.cum[g1 + 1] - X.cum[g0]);
  }
  function ringSvg(size, frac, done, inner) {
    const r = size / 2 - (size > 60 ? 6 : 4), C = 2 * Math.PI * r, w = size > 60 ? 6 : 4.5;
    return '<span class="qring" style="width:' + size + 'px;height:' + size + 'px"><svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + w + '" class="qring-t"/><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + w + '" class="qring-v' + (done ? ' done' : '') + '" stroke-dasharray="' + (C * clamp(frac, 0, 1)).toFixed(1) + ' ' + C.toFixed(1) + '"' + (frac > 0 ? '' : ' style="display:none"') + '/></svg><span class="qring-l">' + inner + '</span></span>';
  }

  /* ----- вкладка «Коран» ----- */
  function vQuran() {
    const Q = S.quran;
    if (Q.reader) return vReader();
    const tp = tfPlan();
    // v3.7: «План тафсира» и «Цели по Корану», пока их нет, — две компактные кнопки, а не две большие карточки
    const offers = [];
    if (!(tp && !tp.st.done) && !S.read && S.set.readOffer !== 'no' && sai()) offers.push(['read', READ_ICON, 'План тафсира']);
    if (!qgShown().length && !qgOld().length && !hzDue().length) offers.push(['qgNew', QG_ICON, 'Цель по Корану']);
    const offBtns = (cls) => offers.map((o) => '<button class="' + cls + '" data-a="sheet" data-v="' + o[0] + '">' + o[1] + '<span>' + o[2] + '</span></button>').join('');
    const out = ['<h1 class="h1">Коран</h1>'];
    if (tp && !tp.st.done) {
      const st = tp.st, ok = !st.before && st.left === 0;
      const next = Math.min(tp.cur + 1, sai().n - 1), nx = gAyah(next);
      const to = tp.day && tp.day.to >= 0 ? tp.day.to : -1, tx = to >= 0 ? gAyah(to) : null;
      const title = st.before ? 'План начнётся ' + fmtDate(tp.P.start) : ok ? 'Норма на сегодня выполнена' : tp.cur >= 0 ? 'Продолжить с ' + D.SURAH_RU[nx[0] - 1] + ', ' + nx[1] : 'Начать с суры «Аль-Фатиха»';
      const sub = st.before ? 'Первая норма — ' + st.base + ' стр.' : ok ? 'МашаАллах. Можно читать дальше — завтра будет меньше' : tx ? 'Сегодня до ' + (tx[0] === nx[0] ? 'аята ' + tx[1] : ayName(to)) + ' · около ' + readMins(next, to) + ' мин' : '';
      const ring = st.before ? ringSvg(76, 0, false, '<b>' + st.base + '</b><small>стр. в день</small>') : ok ? ringSvg(76, 1, true, I.check) : ringSvg(76, st.readToday / Math.max(1, st.norm), false, '<b>' + st.readToday + '</b><small>из ' + st.norm + ' стр.</small>');
      out.push('<div class="card pad qhero"><div class="row" style="gap:14px;align-items:center">' + ring + '<span class="col grow" style="gap:5px;min-width:0"><span class="eyebrow" style="padding:0">Тафсир · день ' + clamp(st.di, 1, tp.P.days) + ' из ' + tp.P.days + '</span><span class="qhero-t">' + title + '</span>' + (sub ? '<span class="small sub">' + sub + '</span>' : '') + '</span></div>' +
        (st.before ? '' : '<button class="btn gold block" data-a="readOpen">' + READ_ICON + (ok ? 'Читать дальше' : 'Читать тафсир') + '</button>') + '</div>');
    }
    const ql = S.set.qlast || { s: 1, a: 1 };
    out.push('<button class="card pad tf-cont qcont2" data-a="readQ">' + STAR(ql.s) + '<span class="col grow" style="gap:3px;min-width:0"><span style="font-size:15px;font-weight:800">' + (S.set.qlast ? 'Продолжить чтение' : 'Начать чтение Корана') + '</span><span class="small sub">' + D.SURAH_RU[ql.s - 1] + ' · аят ' + ql.a + ' из ' + D.SURAH_AYAHS[ql.s - 1] + '</span></span>' + I.chev + '</button>');
    if (offers.length) out.push('<div class="q-offers">' + offBtns('q-off') + '</div>');
    out.push(vQGoals());
    out.push(vQSearch() + vQSeg('qView', Q.view) + vQList(Q.view, Q.filter, tp));
    return out.join('');
  }
  const vQSearch = () => '<label class="search">' + I.search + '<span class="sr">Поиск суры или аята</span><input type="search" data-in="surah" placeholder="Сура или аят, например 2:255" value="' + esc(S.quran.filter || '') + '"></label>';
  const vQSeg = (act, view) => '<div class="seg" role="group" aria-label="Список">' + [['surahs', 'Суры'], ['juz', 'Джузы'], ['marks', 'Закладки']].map((v) => '<button class="' + (view === v[0] ? 'on' : '') + '" data-a="' + act + '" data-v="' + v[0] + '" aria-pressed="' + (view === v[0]) + '">' + v[1] + '</button>').join('') + '</div>';
  function vQList(view, filter, tp) {
    const f = (filter || '').trim();
    if (f || view === 'surahs' || !view) return vSurahRows(f, tp);
    if (view === 'juz') return '<div class="card list" style="overflow:hidden">' + D.JUZ_START.map((j, i) => '<button class="list-row" data-a="read" data-v="' + j[0] + ':' + j[1] + '"><span class="juz-n">' + (i + 1) + '</span><span class="col grow"><span style="font-size:15px;font-weight:800">Джуз ' + (i + 1) + '</span><span class="small sub">с суры ' + D.SURAH_RU[j[0] - 1] + ', аят ' + j[1] + '</span></span>' + I.chev + '</button>').join('') + '</div>';
    const marks = S.set.qmarks || [];
    if (!marks.length) return '<div class="card empty"><span style="color:var(--gold)">' + I.bookmark + '</span><span style="font-size:15px;font-weight:800">Закладок пока нет</span><span class="small sub" style="font-size:13px;line-height:1.5">При чтении нажмите на аят и выберите «Закладка». Закладки сохраняются в облаке Telegram.</span></div>';
    return '<div class="card list" style="overflow:hidden">' + marks.map((m) => { const s = +m.split(':')[0], a = +m.split(':')[1]; return '<button class="list-row" data-a="read" data-v="' + s + ':' + a + '"><span style="color:var(--gold)">' + I.bookmarkOn + '</span><span class="col grow"><span style="font-size:15px;font-weight:800">' + D.SURAH_RU[s - 1] + '</span><span class="small sub">аят ' + a + ' · джуз ' + juzOf(s, a) + '</span></span>' + I.chev + '</button>'; }).join('') + '</div>';
  }
  function vSurahRows(f, tp) {
    f = (f || '').toLowerCase();
    const out = [], m = /^(\d{1,3})\s*[:.\s]\s*(\d{1,3})$/.exec(f);
    if (m && +m[1] >= 1 && +m[1] <= 114) {
      const s = +m[1], a = clamp(+m[2], 1, D.SURAH_AYAHS[s - 1]);
      out.push('<button class="list-row" data-a="read" data-v="' + s + ':' + a + '">' + STAR(s) + '<span class="col grow"><span style="font-size:15px;font-weight:800">Перейти: ' + D.SURAH_RU[s - 1] + ', аят ' + a + '</span><span class="small sub">джуз ' + juzOf(s, a) + '</span></span>' + I.chev + '</button>');
    }
    const cur = tp ? tp.cur : -1;
    D.SURAH_RU.forEach((ru, i) => {
      const n = i + 1;
      if (f && !m && String(n) !== f && ru.toLowerCase().indexOf(f) < 0 && (!sNorm(f) || sNorm(ru).indexOf(sNorm(f)) < 0)) return;
      const fr = tp ? surahTf(n, cur) : 0;
      const h = hzOf(n), hz = h[0] === 2 ? '<span class="qs-hz">' + I.checkSm + 'наизусть</span>' : h[0] === 1 ? '<span class="qs-hz learn">учу · ' + h[1] + ' из ' + D.SURAH_AYAHS[i] + '</span>' : '';
      const tf = fr > 0 ? '<span class="qs-tf' + (fr >= 1 ? ' done' : '') + '"><i><b style="width:' + Math.round(fr * 100) + '%"></b></i>' + (fr >= 1 ? 'тафсир прочитан' : 'тафсир: ' + Math.max(1, Math.floor(fr * 100)) + '%') + '</span>' : '';
      out.push('<button class="list-row" data-a="read" data-v="' + n + ':1">' + STAR(n) + '<span class="col grow" style="gap:2px;min-width:0"><span style="font-size:15px;font-weight:800">' + ru + '</span><span class="small sub">' + ayahsLabel(D.SURAH_AYAHS[i]) + ' · ' + pagesLabel(n) + '</span>' + tf + hz + '</span><span class="qs-ar" lang="ar" dir="rtl">' + D.SURAH_AR[i] + '</span></button>');
    });
    return out.length ? '<div class="card list" style="overflow:hidden">' + out.join('') + '</div>' : '<div class="card empty"><span class="small sub">Ничего не нашлось. Попробуйте номер суры или «2:255».</span></div>';
  }

  /* ----- читалка ----- */
  const rhSub = (R, a) => (R.mode === 'ar' && R.pg ? 'стр. ' + R.pg[a - 1] + ' · ' : 'аят ' + a + ' из ' + D.SURAH_AYAHS[R.s - 1] + ' · ') + 'джуз ' + juzOf(R.s, a);
  const qPillText = (R, a) => (R.mode === 'ar' && R.pg ? 'Стр. ' + R.pg[a - 1] + ' · аят ' : 'Аят ') + a + ' из ' + D.SURAH_AYAHS[R.s - 1];
  function vReader() {
    const R = S.quran.reader, s = R.s, a = R.cur || R.a || 1, n = D.SURAH_AYAHS[s - 1];
    const ownBack = !(tg && tg.BackButton && ver('6.1'));
    const out = ['<header class="rh' + (S.quran.hid ? ' hid' : '') + '"><div class="rh-row">' +
      (ownBack ? '<button class="rh-i" data-a="closeReader" aria-label="Назад">' + I.back + '</button>' : '<button class="rh-i" data-a="qNav" aria-label="Содержание: суры, джузы, закладки">' + QI.toc + '</button>') +
      '<button class="rh-t" data-a="qNav" aria-label="Выбрать суру"><span class="rh-n">' + s + '. ' + D.SURAH_RU[s - 1] + QI.down + '</span><span class="rh-s" id="rh-s">' + rhSub(R, a) + '</span></button>' +
      '<button class="rh-i rh-aa" data-a="sheet" data-v="rdset" aria-label="Настройки чтения">Аа</button></div>' +
      '<div class="seg mini rh-seg" role="group" aria-label="Что читать">' + [['ar', 'Арабский'], ['tr', 'Перевод'], ['tf', 'Тафсир']].filter((m) => m[0] !== 'tf' || sai()).map((m) => '<button class="' + (R.mode === m[0] ? 'on' : '') + '" data-a="qMode" data-v="' + m[0] + '" aria-pressed="' + (R.mode === m[0]) + '">' + m[1] + '</button>').join('') + '</div>' +
      '<div class="rh-p"><i id="rh-p" style="width:' + (a / n * 100).toFixed(1) + '%"></i></div></header>'];
    if (R.loading) out.push('<div class="qload">Загружаю суру…</div>');
    else if (R.error) out.push('<div class="qpad"><div class="card pad" style="display:flex;flex-direction:column;gap:10px;margin-top:16px"><span style="font-weight:800">Не удалось загрузить текст</span><span class="small sub">' + esc(R.error) + '</span><button class="btn gold sm" data-a="qGo" data-v="' + s + ':' + R.a + '">Попробовать снова</button></div></div>');
    else if (R.mode === 'ar') out.push(vSurahHead(s) + vMushaf(R));
    else if (R.mode === 'tf') out.push(vTafsir(R));
    else out.push(vSurahHead(s) + vTransl(R));
    out.push(vQPill(R));
    if (R.sel && !R.loading && !R.error) out.push(vQTool(R));
    return out.join('');
  }
  const vSurahHead = (s) => '<div class="qsh"><span class="qsh-orn" aria-hidden="true"><i></i><svg width="14" height="14" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6"><rect x="9" y="9" width="22" height="22"/><rect x="9" y="9" width="22" height="22" transform="rotate(45 20 20)"/></svg><i></i></span><span class="qsh-ar" lang="ar" dir="rtl">سورة ' + D.SURAH_AR[s - 1] + '</span><span class="qsh-m">' + D.SURAH_RU[s - 1] + ' · ' + ayahsLabel(D.SURAH_AYAHS[s - 1]) + ' · ' + pagesLabel(s) + '</span></div>' + (s !== 1 && s !== 9 ? '<p class="qbas" lang="ar" dir="rtl">' + BASMALA + '</p>' : '');
  const qRuNote = (R) => rd().ru && !R.ru ? '<div class="qnote">Перевод загрузится, когда появится интернет. Пока — только арабский текст.</div>' : '';
  function qAyah(R, a, showAr, showRu, marks) {
    const s = R.s, on = marks.indexOf(s + ':' + a) >= 0;
    return '<div class="qa' + (R.sel === a ? ' sel' : '') + '" id="ay' + a + '" data-ay="' + a + '" data-a="qSel" data-v="' + a + '" data-nohap><div class="qa-top"><span class="qa-n' + (a > 99 ? ' n3' : '') + '">' + STAR(a) + (on ? '<span class="qa-bm" aria-label="В закладках">' + I.bookmarkOn + '</span>' : '') + (rd().lay === 'cards' || tapTafsir(R) ? '<button class="qa-more" data-a="qAct" data-v="' + a + '" aria-label="Действия с аятом ' + a + '">' + QI.more + '</button>' : '') + '</span>' +
      (showAr ? '<p class="qar" lang="ar" dir="rtl">' + esc(arNoNum(R.ar[a - 1])) + '</p>' : '') + '</div>' + (showRu ? '<p class="qru">' + esc(R.ru[a - 1] || '') + '</p>' : '') + '</div>';
  }
  function vTransl(R) {
    const r = rd(), marks = S.set.qmarks || [], showRu = r.ru && !!R.ru, showAr = r.ar || !showRu;
    const out = [qRuNote(R)];
    for (let a = 1; a <= R.ar.length; a++) out.push(qAyah(R, a, showAr, showRu, marks));
    out.push(vQNext(R));
    return out.join('');
  }
  function vMushaf(R) {
    const out = []; let page = 0, buf = [];
    const flush = () => { if (buf.length) { out.push('<p class="mp" lang="ar" dir="rtl">' + buf.join(' ') + '</p><div class="mpn">' + page + '</div>'); buf = []; } };
    R.ar.forEach((t, i) => {
      if (R.pg[i] !== page) { flush(); page = R.pg[i]; }
      buf.push('<span class="ma' + (R.sel === i + 1 ? ' sel' : '') + '" id="ay' + (i + 1) + '" data-ay="' + (i + 1) + '" data-a="qSel" data-v="' + (i + 1) + '" data-nohap>' + esc(t) + '</span>');
    });
    flush();
    out.push(vQNext(R));
    return out.join('');
  }
  function vQNext(R) {
    const s = R.s, nav = [];
    if (s > 1) nav.push('<button class="btn ghost sm grow" data-a="qGo" data-v="' + (s - 1) + ':1">← ' + D.SURAH_RU[s - 2] + '</button>');
    if (s < 114) nav.push('<button class="btn gold sm grow" data-a="qGo" data-v="' + (s + 1) + ':1">' + D.SURAH_RU[s] + ' →</button>');
    return vQgReader(R) + '<div class="row qnext">' + nav.join('') + '</div>';
  }
  function vQPill(R) {
    const tp = R.mode === 'tf' && !R.loading ? tfPlan() : null;
    if (tp && !tp.st.done && !tp.st.before) {
      const st = tp.st, ok = st.left === 0, next = Math.min(tp.cur + 1, sai().n - 1);
      const sub = ok ? 'Читайте дальше — завтра будет меньше' : tp.day && tp.day.to >= 0 ? 'до ' + ayName(tp.day.to) + ' · около ' + readMins(next, tp.day.to) + ' мин' : '';
      return '<div class="qpill" id="qpill"><button class="qp-plan" data-a="sheet" data-v="read">' + ringSvg(46, ok ? 1 : st.readToday / Math.max(1, st.norm), ok, ok ? I.check : '<b>' + st.readToday + '</b>') +
        '<span class="qp-m"><b>' + (ok ? 'Норма выполнена · ' + st.readToday + ' стр.' : 'Сегодня ' + st.readToday + ' из ' + st.norm + ' стр.') + '</b><span class="sub">' + sub + '</span></span></button>' +
        '<button class="qp-b qp-ok" data-a="tfHere" aria-label="Отметить прочитанным до этого места">' + I.check + '</button></div>';
    }
    const s = R.s, n = D.SURAH_AYAHS[s - 1], a = R.cur || R.a || 1;
    return '<div class="qpill" id="qpill"><button class="qp-b" data-a="qGo" data-v="' + (s - 1) + ':1"' + (s > 1 ? '' : ' disabled') + ' aria-label="Предыдущая сура">' + QI.left + '</button>' +
      '<span class="qp-m"><span class="qp-r"><span id="qp-a">' + qPillText(R, a) + '</span><span class="sub">джуз <span id="qp-j">' + juzOf(s, a) + '</span></span></span><span class="qp-bar"><i id="qp-bar" style="width:' + (a / n * 100).toFixed(1) + '%"></i></span></span>' +
      '<button class="qp-b" data-a="qGo" data-v="' + (s + 1) + ':1"' + (s < 114 ? '' : ' disabled') + ' aria-label="Следующая сура">' + QI.right + '</button></div>';
  }
  function qPillRefresh() { const R = S.quran.reader, el = document.getElementById('qpill'); if (R && el) el.outerHTML = vQPill(R); }
  function vQTool(R) {
    const s = R.s, a = R.sel, on = (S.set.qmarks || []).indexOf(s + ':' + a) >= 0, tp = R.mode === 'tf' ? tfPlan() : null;
    const b = (act, icon, label, cls) => '<button class="qt-b' + (cls || '') + '" data-a="' + act + '" data-v="' + a + '">' + icon + '<span>' + label + '</span></button>';
    return '<div class="qtool" role="toolbar" aria-label="' + D.SURAH_RU[s - 1] + ', аят ' + a + '">' +
      (R.mode !== 'tf' && sai() ? b('qTfa', READ_ICON, 'Толкование', ' gold') : '') +
      (tp && !tp.st.done && !tp.st.before ? b('qReadTo', I.check, 'Прочитал до сюда', ' gold') : '') +
      b('qMark', on ? I.bookmarkOn : I.bookmark, on ? 'В закладках' : 'Закладка') + b('qCopy', QI.copy, 'Копировать') + b('qShare', QI.share, 'Поделиться') +
      '<button class="qt-x" data-a="qSel" data-v="0" aria-label="Закрыть">' + I.close + '</button></div>';
  }
  function qAyahText(s, a) {
    const R = S.quran.reader, same = R && R.s === s && R.ar;
    const ar = same ? arNoNum(R.ar[a - 1]) : '', ru = same && R.ru ? R.ru[a - 1] : '';
    return (ar ? ar + '\n\n' : '') + (ru ? ru + '\n\n' : '') + '— Коран, ' + D.SURAH_RU[s - 1] + ', ' + s + ':' + a + (ru ? ' (перевод смыслов Э. Кулиева)' : '');
  }
  function copyText(t) {
    const done = () => { haptic('notify', 'success'); toast('Скопировано'); };
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (e) { toast('Не удалось скопировать'); } };
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fallback); else fallback(); } catch (e) { fallback(); }
  }

  /* ----- настройки чтения «Аа» ----- */
  function vRdSet(head) {
    const r = rd();
    const steps = (key, label, glyph, font) => '<div class="rs-row"><span class="rs-l">' + label + '</span><div class="rs-steps" role="group" aria-label="' + label + '"><span class="rs-g" style="font-family:' + font + ';font-size:15px" aria-hidden="true">' + glyph + '</span>' +
      [1, 2, 3, 4, 5].map((i) => '<button class="rs-dot' + (r[key] === i ? ' on' : i < r[key] ? ' past' : '') + '" data-a="rdSet" data-v="' + key + ':' + i + '" aria-label="' + label + ': ' + i + ' из 5" aria-pressed="' + (r[key] === i) + '"><i></i></button>').join('') +
      '<span class="rs-g" style="font-family:' + font + ';font-size:24px" aria-hidden="true">' + glyph + '</span></div></div>';
    const seg = (key, opts) => '<div class="seg mini" role="group">' + opts.map((o) => '<button class="' + (String(r[key]) === String(o[0]) ? 'on' : '') + '" data-a="rdSet" data-v="' + key + ':' + o[0] + '" aria-pressed="' + (String(r[key]) === String(o[0])) + '">' + o[1] + '</button>').join('') + '</div>';
    const sw = (key, label) => '<div class="x-row rs-sw"><span style="font-size:15px;font-weight:700">' + label + '</span><button class="switch" role="switch" aria-checked="' + !!r[key] + '" aria-label="' + label + '" data-a="rdSet" data-v="' + key + ':' + (r[key] ? 0 : 1) + '"><i></i></button></div>';
    return head('Чтение', 'Как выглядит текст Корана, перевода и толкования') +
      steps('fs', 'Размер текста', 'А', 'var(--book)') + steps('as', 'Арабский текст', 'ع', 'var(--quran)') +
      '<div class="rs-row"><span class="rs-l">Фон для чтения</span><div class="rs-bgs" role="group" aria-label="Фон для чтения">' + Object.keys(RD_BG).map((k) => '<button class="rs-bg' + (r.bg === k ? ' on' : '') + '" data-a="rdSet" data-v="bg:' + k + '" aria-pressed="' + (r.bg === k) + '"><span class="rs-swatch sw-' + k + '">Аа</span>' + RD_BG[k][0] + '</button>').join('') + '</div></div>' +
      '<div class="rs-row"><span class="rs-l">Вид страницы</span>' + seg('lay', [['book', 'Книга'], ['cards', 'Карточки']]) + '<span class="small sub" style="line-height:1.45;padding:0 2px">' + (r.lay === 'cards' ? 'Каждый аят — в своей карточке, перевод в отдельной рамке, как в «Академии Корана».' : 'Сплошной текст, как страница книги.') + '</span></div>' +
      (sai() ? '<div class="rs-row"><span class="rs-l">Нажатие на аят</span>' + seg('tap', [['act', 'Действия'], ['tf', 'Сразу толкование']]) + '<span class="small sub" style="line-height:1.45;padding:0 2px">' + (r.tap === 'tf' ? 'Листаете перевод, нажимаете на аят — открывается его толкование. Закладка, копирование и «поделиться» — под кнопкой «⋯» у номера аята.' : 'Нажатие на аят открывает панель: толкование, закладка, копировать, поделиться.') + '</span></div>' : '') +
      '<div class="rs-row"><span class="rs-l">Шрифт перевода и толкования</span>' + seg('font', [['book', '<span style="font-family:var(--book)">Книжный</span>'], ['plain', 'Простой']]) + '</div>' +
      '<div class="rs-box">' + sw('ar', 'Арабский текст аята') + sw('ru', 'Перевод аята') + (fsSupported() ? sw('full', 'Полный экран при чтении') : '') + '</div>' +
      (sai() ? '<div class="rs-row"><span class="rs-l">Прочитанное по плану тафсира</span>' + seg('auto', [[1, 'Само, по ходу чтения'], [0, 'Кнопкой']]) + '<span class="small sub" style="line-height:1.45;padding:0 2px">' + (r.auto ? 'Страницы засчитываются, когда вы дочитали толкование до конца. Если быстро пролистать или открыть другую суру — не считается.' : 'Отмечайте «Прочитал до сюда» под толкованием или галочкой внизу экрана.') + '</span></div>' : '') +
      '<button class="btn gold block" data-a="closeSheet">Готово</button>';
  }

  /* ----- толкование одного аята (шторка) ----- */
  const tfTypo = (t) => t.replace(/ - /g, ' — ');
  function vTfaSheet(sh) {
    const s = sh.s, tf = tfMem[s], R = S.quran.reader, same = R && R.s === s && R.ar;
    if (!tf && !sh.err && !sh.wait) { sh.wait = 1; tfFetch(s).then(() => { sh.wait = 0; if (S.sheet === sh) render(); }, () => { sh.wait = 0; sh.err = 1; if (S.sheet === sh) render(); }); }
    const g = tf ? tf.groups[tf.gi[sh.a]] : null, k = tf ? tf.gi[sh.a] : 0;
    const title = D.SURAH_RU[s - 1] + ', ' + (g && g.t > g.f ? 'аяты ' + g.f + '–' + g.t : 'аят ' + sh.a);
    const head = '<div class="grab"></div><div class="tfa-h"><span class="col grow" style="gap:3px;min-width:0"><span class="eyebrow" style="padding:0;color:var(--gold)">Толкование ас-Саади</span><span class="tfa-t">' + title + '</span></span><button class="icon-btn" data-a="closeSheet" aria-label="Закрыть">' + I.close + '</button></div>';
    if (!tf) return head + (sh.err ? '<div class="card pad" style="display:flex;flex-direction:column;gap:10px"><span style="font-weight:800">Не удалось загрузить толкование</span><span class="small sub">Проверьте подключение к интернету.</span><button class="btn gold sm" data-a="tfaRetry">Попробовать снова</button></div>' : '<div class="loading">Загружаю толкование…</div>');
    const q = [];
    for (let a = g.f; a <= g.t; a++) {
      if (same) q.push('<p class="tfa-ar" lang="ar" dir="rtl">' + esc(R.ar[a - 1]) + '</p>');
      if (same && R.ru) q.push('<p class="tfa-tr">«' + esc(R.ru[a - 1]) + '»</p>');
    }
    const on = (S.set.qmarks || []).indexOf(s + ':' + sh.a) >= 0, G = tf.groups;
    return head + (q.length ? '<div class="tfa-q">' + q.join('') + '</div>' : '') +
      '<div class="tfa-b">' + (g.text ? tfParas(tfTypo(g.text)).map((p) => '<p>' + esc(p) + '</p>').join('') : '<p class="sub">К этому аяту отдельного толкования нет.</p>') + '</div>' +
      '<div class="tfa-f"><button class="qp-b" data-a="qMark" data-v="' + sh.a + '" aria-label="' + (on ? 'Убрать закладку' : 'В закладки') + '" aria-pressed="' + on + '">' + (on ? I.bookmarkOn : I.bookmark) + '</button>' +
      '<div class="tfa-nav"><button class="qp-b" data-a="tfaNav" data-v="' + (k > 0 ? G[k - 1].f : 0) + '"' + (k > 0 ? '' : ' disabled') + ' aria-label="Предыдущий аят">' + QI.left + '</button><span class="tfa-n">' + (g.t > g.f ? 'Аяты ' + g.f + '–' + g.t : 'Аят ' + g.f + ' из ' + D.SURAH_AYAHS[s - 1]) + '</span><button class="qp-b qp-ok" data-a="tfaNav" data-v="' + (k < G.length - 1 ? G[k + 1].f : 0) + '"' + (k < G.length - 1 ? '' : ' disabled') + ' aria-label="Следующий аят">' + QI.right + '</button></div>' +
      '<button class="qp-b" data-a="qCopy" data-v="' + sh.a + '" aria-label="Копировать">' + QI.copy + '</button><button class="qp-b" data-a="qShare" data-v="' + sh.a + '" aria-label="Поделиться">' + QI.share + '</button></div>';
  }

  /* ----- режим чтения: фон, полный экран, прокрутка ----- */
  let readingOn = false, fsMine = false;
  function fsSupported() { return !!(tg && tg.requestFullscreen && ver('8.0') && /^(ios|android)$/.test(tg.platform || '')); }
  function fullscreen(on) {
    if (!fsSupported()) return;
    try {
      if (on && !tg.isFullscreen) { fsMine = true; tg.requestFullscreen(); }
      else if (!on && fsMine && tg.isFullscreen) { fsMine = false; tg.exitFullscreen(); }
    } catch (e) {}
  }
  function syncReading() {
    const on = !!(S.loaded && S.set.level && S.tab === 'quran' && S.quran.reader), r = rd(), b = document.body;
    b.classList.toggle('reading', on);
    Object.keys(RD_BG).forEach((k) => b.classList.toggle('rbg-' + k, on && r.bg === k));
    b.classList.toggle('rplain', on && r.font === 'plain');
    b.classList.toggle('rcards', on && r.lay === 'cards');
    if (on) { b.style.setProperty('--rfs', RD_FS[r.fs - 1] + 'px'); b.style.setProperty('--ras', RD_AS[r.as - 1] + 'px'); }
    if (on !== readingOn) { readingOn = on; fullscreen(on && r.full); if (!on) S.quran.hid = false; }
  }
  const readerBgColor = () => readingOn ? RD_BG[rd().bg][1] : '';
  function hdrBottom() { const h = document.querySelector('.rh'); return h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; }
  function topAyah() {
    const top = hdrBottom() + 16;
    for (const el of document.querySelectorAll('#screen [data-ay]')) { if (el.getBoundingClientRect().bottom > top) return +el.dataset.ay; }
    return 0;
  }
  let rdScrollT = 0, rdLastY = 0, qlastT = 0, rdJump = 0;
  function onReaderScroll() {
    const R = S.quran.reader;
    if (!readingOn || !R || R.loading) return;
    const y = $('#scroll').scrollTop, dy = y - rdLastY; rdLastY = y;
    const h = document.querySelector('.rh');
    if (h && !S.sheet && Date.now() - rdJump > 450 && Math.abs(dy) < 400) {
      if (y > 160 && dy > 5 && !S.quran.hid) { S.quran.hid = true; h.classList.add('hid'); }
      else if ((dy < -5 || y < 80) && S.quran.hid) { S.quran.hid = false; h.classList.remove('hid'); }
    }
    if (!rdScrollT) rdScrollT = setTimeout(() => { rdScrollT = 0; readerTick(); }, 180);
  }
  // v3.2: аяты за день — считаем каждый новый аят, до которого дошли в этом чтении (назад и прыжки не считаются)
  let qtMax = null;
  function quranTick(s, a) {
    const g = AY0[s - 1] + a; if (!(g > 0)) return;
    let n = 0;
    if (qtMax == null) n = 1; else if (g > qtMax && g - qtMax <= 40) n = g - qtMax;
    if (qtMax == null || g > qtMax) qtMax = g;
    if (!n) return;
    const k = todayKey(), d = ensureDay(k); d.ay = (d.ay || 0) + n; saveDay(k, true);
  }
  function readerTick() {
    const R = S.quran.reader;
    if (!readingOn || !R || R.loading || R.error) return;
    const sc = $('#scroll'), atEnd = sc && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 40;
    if (R.mode !== 'tf') { const ta = topAyah(); if (ta) quranTick(R.s, atEnd ? D.SURAH_AYAHS[R.s - 1] : ta); }
    const a = topAyah();
    if (a && a !== R.cur) {
      R.cur = a;
      const n = D.SURAH_AYAHS[R.s - 1], w = (a / n * 100).toFixed(1) + '%';
      const set = (id, f) => { const el = document.getElementById(id); if (el) f(el); };
      set('rh-s', (el) => { el.textContent = rhSub(R, a); });
      set('rh-p', (el) => { el.style.width = w; });
      set('qp-a', (el) => { el.textContent = qPillText(R, a); });
      set('qp-j', (el) => { el.textContent = juzOf(R.s, a); });
      set('qp-bar', (el) => { el.style.width = w; });
      if (R.mode !== 'tf') { clearTimeout(qlastT); qlastT = setTimeout(() => { if (S.quran.reader === R && R.cur) { S.set.qlast = { s: R.s, a: R.cur, m: R.mode }; saveSettings(); } }, 2500); }
    }
    // тафсир «само»: следующая порция подгружается заранее, без кнопки
    if (R.mode === 'tf' && rd().auto && R.win && R.tf && R.tf.groups && R.win[1] < R.tf.groups.length - 1) {
      const sc = $('#scroll');
      if (sc.scrollHeight - (sc.scrollTop + sc.clientHeight) < 1600) keepAnchor('tfg' + R.win[1], () => { tfExtend(R); render(); });
    }
  }
  /* Засчитать прочитанное само: толкование группы аятов дочитано до конца и было на экране не меньше,
     чем нужно очень быстрому читателю (≈75 знаков в секунду). Только подряд от места остановки. */
  const tfSeen = {};
  function tfTick() {
    const R = S.quran.reader;
    if (!readingOn || !R || R.mode !== 'tf' || !R.win || !R.tf || !R.tf.groups || document.hidden || S.sheet) return;
    const top = hdrBottom(), bottom = window.innerHeight - 92;
    document.querySelectorAll('#screen .qg').forEach((el) => { const r = el.getBoundingClientRect(); if (r.bottom > top && r.top < bottom) { const key = R.s + ':' + el.dataset.k; tfSeen[key] = (tfSeen[key] || 0) + 1; } });
    if (!rd().auto) return;
    const tp = tfPlan();
    if (!tp || tp.st.done || tp.st.before) return;
    const base = gOf(R.s, 1) - 1, G = R.tf.groups, na = tp.cur + 1 - base;
    if (na < 1 || na > D.SURAH_AYAHS[R.s - 1]) return;
    let k = R.tf.gi[na], upTo = -1;
    if (k < R.win[0] || k > R.win[1]) return;
    for (; k <= R.win[1]; k++) {
      const el = document.getElementById('tfg' + k);
      if (!el) break;
      const need = Math.min(40, Math.max(3, tfSize(G[k]) / 75));
      if (el.getBoundingClientRect().bottom <= bottom + 2 && (tfSeen[R.s + ':' + k] || 0) >= need) upTo = k; else break;
    }
    if (upTo >= 0) readTo(base + G[upTo].t, 'auto');
  }

  /* ----- загрузка текста ----- */
  async function cachedJson(urls, key, ms, cname) { // сначала из памяти телефона (Cache API), потом из сети
    let cache = null, data = null, err = null;
    try { if (window.caches) { cache = await caches.open(cname); const hit = await cache.match(key); if (hit) data = await hit.json(); } } catch (e) { data = null; }
    for (let i = 0; !data && i < urls.length; i++) {
      const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), ms);
      try {
        const r = await fetch(urls[i], { signal: ctrl.signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const txt = await r.text();
        data = JSON.parse(txt);
        if (cache) { try { await cache.put(key, new Response(txt, { headers: { 'Content-Type': 'application/json' } })); } catch (e) {} }
      } catch (e) { err = e; data = null; } finally { clearTimeout(to); }
    }
    if (!data) throw err || new Error('load');
    return data;
  }
  const qMem = {}, qOrder = [];
  async function qArabic(s) {
    if (qMem[s]) return qMem[s];
    const url = new URL('quran/' + s + '.json?v=18', location.href).href;
    const j = await cachedJson([url], url, 20000, 'ibada-quran-v1');
    if (!j || !j.t || j.t.length !== D.SURAH_AYAHS[s - 1]) throw new Error('bad');
    qMem[s] = j; qOrder.push(s);
    while (qOrder.length > 6) delete qMem[qOrder.shift()];
    return j;
  }
  async function qRussian(s) {
    const n = D.SURAH_AYAHS[s - 1];
    try {
      const c = JSON.parse(localStorage.getItem('ibada:q' + s) || 'null');
      const ru = c && (Array.isArray(c) ? c.map((x) => x.ru) : c.ru);
      if (ru && ru.length === n) { if (Array.isArray(c)) { try { localStorage.setItem('ibada:q' + s, JSON.stringify({ ru })); } catch (e) {} } return ru; }
    } catch (e) {}
    const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(QURAN_API + '/surah/' + s + '/ru.kuliev', { signal: ctrl.signal });
      const j = await r.json();
      const ru = j && j.data && j.data.ayahs && j.data.ayahs.map((x) => x.text);
      if (!ru || ru.length !== n) throw new Error('bad');
      try { localStorage.setItem('ibada:q' + s, JSON.stringify({ ru })); } catch (e) {}
      return ru;
    } finally { clearTimeout(to); }
  }
  async function openSurah(s, a, mode) {
    s = clamp(+s || 1, 1, 114); a = clamp(+a || 1, 1, D.SURAH_AYAHS[s - 1]);
    mode = ['ar', 'tr', 'tf'].indexOf(mode) >= 0 ? mode : 'tr';
    if (mode === 'tf' && !sai()) mode = 'tr';
    qtMax = null;
    const RD = S.quran.reader = { s, a, cur: a, mode, loading: true, error: '', ar: null, pg: null, ru: null, tf: null, win: null, go: a > 1 ? a : 0, sel: 0 };
    S.quran.hid = false;
    if (mode !== 'tf') { S.set.qlast = { s, a, m: mode }; saveSettings(); }
    if (mode === 'tf') tfEnsure(RD);
    render(); $('#scroll').scrollTop = 0;
    let A;
    try { A = await qArabic(s); } catch (e) { if (S.quran.reader !== RD) return; RD.loading = false; RD.error = 'Проверьте подключение к интернету.'; render(); return; }
    if (S.quran.reader !== RD) return;
    RD.ar = A.t; RD.pg = A.p;
    let ru = null;
    try { ru = await qRussian(s); } catch (e) { ru = null; }
    if (S.quran.reader !== RD) return;
    RD.ru = ru; RD.loading = false;
    render(); readerScroll(RD);
  }

  function weekKeys() { const t = todayKey(); const wd = (weekday(t) + 6) % 7; const mon = addDays(t, -wd); return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(mon, i)); }
  function monthKeys() { const p = parseKey(todayKey()); const n = new Date(p.y, p.m, 0).getDate(); const out = []; for (let d = 1; d <= n; d++) out.push(keyOf(p.y, p.m, d)); return out; }
  /* ===== Ибада 2.0: «Прогресс» =====
     Неделя: итог с кольцом, сетка «день × намаз», цель недели, постоянство, план чтения, каза и посты.
     Пустые недели показываются как спокойная заготовка, а не нули. */
  const ST_COLOR = { mosque: 'var(--gold)', juma: 'var(--gold)', jamaat: 'var(--blue)', done: 'var(--emerald)', qada: 'var(--violet)', missed: 'var(--rose)' };
  function dueCount(k) { // сколько фард-намазов этого дня уже наступило
    const t = todayKey();
    if (k < t) return 5;
    if (k > t) return 0;
    const T = prayerTimes(k), now = new Date();
    return T ? PRAYERS.filter((p) => T[p.id] <= now).length : fardDoneCount(getDay(k));
  }
  const avgOf = (keys, f) => { const v = keys.map((k) => scores(k)).filter(Boolean).map(f).filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const firstMark = () => Object.keys(S.days).filter((k) => !isEmptyDay(S.days[k])).sort()[0] || '';
  function vPrGrid(keys, today) {
    const head = '<span></span>' + keys.map((k) => '<button class="pg-d' + (k === today ? ' on' : '') + '" data-a="' + (k <= today ? 'openDay' : '') + '" data-v="' + k + '"' + (k > today ? ' disabled' : '') + ' aria-label="' + WD_FULL[weekday(k)] + ', ' + fmtDate(k) + (k <= today ? ': открыть день' : '') + '">' + WD_SHORT[weekday(k)] + '</button>').join('');
    const T = prayerTimes(today), now = new Date();
    const rows = PRAYERS.map((pr) => '<span class="pg-n">' + pr.name + '</span>' + keys.map((k) => {
      const st = S.days[k] && S.days[k].f[pr.id], later = k > today || (k === today && T && T[pr.id] > now);
      return '<i class="' + (st ? 'st' : later ? 'fu' : 'em') + '"' + (st ? ' style="background:' + ST_COLOR[st] + '"' : '') + '></i>';
    }).join('')).join('');
    return '<div class="pg" role="img" aria-label="Сетка намазов по дням недели">' + head + rows + '</div>';
  }
  // возвращение — день по плану после тяжёлого дня (сам первый день учёта не в счёт)
  function returnsCount(days) {
    const t = todayKey(), first = firstMark(); let n = 0;
    for (let i = 0; i < days; i++) {
      const k = addDays(t, -i), y = addDays(k, -1);
      if (!first || y < first) break;
      const s = scores(k), sy = scores(y);
      if (s && s.plan.complete && lowDay(y)) n++;
    }
    return n;
  }
  function vProgress() {
    const P = S.prog, today = todayKey(), lvl = S.set.level;
    if ((P.period === 'path' || P.period === 'garden') && !gamOn()) P.period = 'week';
    const out = ['<h1 class="h1">Прогресс</h1>',
      '<div class="seg" role="group" aria-label="Период">' + [['week', 'Неделя'], ['month', 'Месяц']].concat(gamOn() ? [['path', 'Путь'], ['garden', 'Сад']] : []).map((x) => '<button class="' + (P.period === x[0] ? 'on' : '') + '" data-a="period" data-v="' + x[0] + '" aria-pressed="' + (P.period === x[0]) + '">' + x[1] + '</button>').join('') + '</div>'];
    if (P.period === 'path') return out.join('') + vPath();
    if (P.period === 'garden') return out.join('') + vGarden();
    if (P.period === 'month') return out.join('') + vProgMonth();
    const keys = weekKeys(), past = keys.filter((k) => k <= today), first = firstMark();
    const marked = past.filter((k) => S.days[k] && !isEmptyDay(S.days[k]));
    const k0 = parseKey(keys[0]), k6 = parseKey(keys[6]);
    const range = k0.m === k6.m ? k0.d + '–' + k6.d + ' ' + MONTHS_GEN[k0.m - 1] : fmtDate(keys[0]) + ' — ' + fmtDate(keys[6]);
    // итог недели
    let due = 0, onTime = 0;
    past.forEach((k) => { due += dueCount(k); const d = S.days[k]; if (d) PRAYERS.forEach((p) => { if (ON_TIME[d.f[p.id]]) onTime++; }); });
    if (!first) {
      out.push('<div class="card pr-empty"><div class="pr-empty-g">' + vPrGrid(keys, today) + '</div><span class="li-t">Ваша первая неделя</span><span class="li-m">Отмечайте намазы на экране «Сегодня» — здесь появится картина недели: какие намазы в мечети, какие джамаатом, какие вовремя.</span><button class="btn gold sm" data-a="tab" data-v="home">К намазам</button></div>');
      return out.join('');
    }
    const RW = runs();
    // v3.0: у недели нет процента — семь дней и их состояния
    const dps = {}; past.forEach((k) => { if (S.days[k]) dps[k] = dayPlan(k); });
    const nPlan = past.filter((k) => dps[k] && dps[k].complete).length, nSaved = past.filter((k) => dps[k] && dps[k].saved).length;
    const prevKeys = weekOf(addDays(keys[0], -7)), prevPlan = prevKeys.filter((k) => S.days[k] && dayPlan(k).complete).length;
    const prevAny = prevKeys.some((k) => S.days[k] && !isEmptyDay(S.days[k]));
    const cmp = range + (prevAny ? ' · прошлая неделя: ' + prevPlan + ' ' + plural(prevPlan, 'день', 'дня', 'дней') + ' по плану' : '');
    const kpi = [['Фард вовремя', onTime + ' из ' + due, 'var(--emerald)']];
    if (lvl !== 'start') {
      const span = past.filter((k) => k >= first), n = span.length;
      const az = span.reduce((a, k) => a + (S.days[k] && azDone(S.days[k], 'morning') ? 1 : 0) + (S.days[k] && azDone(S.days[k], 'evening') ? 1 : 0), 0);
      kpi.push(['Азкары', az + ' из ' + n * 2, 'var(--blue)']);
    }
    if (S.read && S.read.log) { const pg = keys.reduce((a, k) => a + (S.read.log[k] || 0), 0); kpi.push([S.read.book === 'saadi' ? 'Тафсир' : 'Чтение', pg + ' стр.', 'var(--violet)']); }
    kpi.unshift(['Дни сохранены', nSaved + ' из ' + past.length, 'var(--gold)']);
    const strip = keys.map((k) => { const fu = k > today, dp = dps[k]; return '<button class="pr-day' + (k === today ? ' on' : '') + '" data-a="' + (fu ? '' : 'openDay') + '" data-v="' + k + '"' + (fu ? ' disabled' : '') + ' aria-label="' + WD_FULL[weekday(k)] + ', ' + fmtDate(k) + ': ' + (fu ? 'впереди' : STATE_NAME[dp ? dp.state : 'none']) + '"><span class="td-ring db sm' + (dp && dp.complete ? ' done' : '') + (fu ? ' fu' : '') + '">' + (fu ? '<span class="db-fu"></span>' : dp ? dayBadge(dp, 36) : dayBadge({ fd: 0, saved: false, complete: false, ex: 0 }, 36)) + '</span><small>' + WD_SHORT[weekday(k)] + '</small></button>'; }).join('');
    out.push('<section class="card pr-sum" aria-label="Итог недели"><div class="pr-sum-h"><span class="col" style="gap:2px"><b class="pr-big num">' + nPlan + '<span class="sub" style="font-size:17px;font-weight:700"> ' + plural(nPlan, 'день', 'дня', 'дней') + ' по плану</span></b><span class="li-m">' + cmp + '</span></span></div>' +
      '<div class="pr-days">' + strip + '</div>' +
      '<span class="col" style="gap:9px">' + kpi.map((x) => '<span class="pr-kpi"><i style="background:' + x[2] + '"></i><span class="grow">' + x[0] + '</span><b class="num">' + x[1] + '</b></span>').join('') + '</span>' +
      '<button class="pr-st-row" data-a="sheet" data-v="streak"><span class="st-ico sm' + (RW.todayFard ? ' lit' : '') + '">' + I.sprout + '</span><span class="grow"><b>Постоянство · <span class="num">' + RW.fard + ' ' + dayWord(RW.fard) + '</span></b><span class="small sub">пять фардов подряд · лучшая серия ' + RW.best + '</span></span>' + I.chev + '</button></section>');
    // сетка намазов
    const cnt = { mosque: 0, jamaat: 0, done: 0, qada: 0, missed: 0 };
    past.forEach((k) => { const d = S.days[k]; if (!d) return; PRAYERS.forEach((p) => { let st = d.f[p.id]; if (st === 'juma') st = 'mosque'; if (st && cnt[st] !== undefined) cnt[st]++; }); });
    const legend = [['mosque', 'В мечети'], ['jamaat', 'Джамаатом'], ['done', 'Совершил'], ['qada', 'Каза'], ['missed', 'Пропущен']].filter((x) => lvl !== 'start' || x[0] === 'done' || x[0] === 'missed');
    out.push('<section class="card pad pr-week" aria-label="Намазы недели"><div class="sec-h in"><h2 class="h2">Намазы недели</h2><span class="sec-m num">' + onTime + ' из ' + due + ' вовремя</span></div>' + vPrGrid(keys, today) +
      '<div class="pg-leg">' + legend.map((x) => '<span><i style="background:' + ST_COLOR[x[0]] + '"></i>' + x[1] + (cnt[x[0]] ? ' <b class="num">' + cnt[x[0]] + '</b>' : '') + '</span>').join('') + '</div>' +
      (marked.length ? '' : '<span class="li-m">На этой неделе отметок пока нет. Нажмите на день, чтобы открыть его.</span>') + '</section>');
    // постоянство
    const last7 = [6, 5, 4, 3, 2, 1, 0].map((i) => addDays(today, -i));
    // вместо серий — «N из 7 дней»; первая строка — день по плану, дальше — каждая привычка, внизу — возвращения
    const st = [[(d, k) => dayPlan(k).complete, 'День по плану'], [(d) => PRAYERS.every((p) => ON_TIME[d.f[p.id]]), 'Все фарды вовремя']];
    // v3.0: постоянство по каждой привычке; дни, когда привычка не положена (пятница, пост), не считаются
    myHabits(planNow()).forEach((x) => {
      const ap = (k) => { const d = getDay(k); return !d.mn && d.t !== 's' && habitsOf(x.sel, k, d).length > 0; };
      st.push([(d, k) => { const hs = habitsOf(x.sel, k, d); return !d.mn && d.t !== 's' && hs.length > 0 && hs[0].ok; }, hbName(x), x.h.id, ap]);
    });
    if (st.length === 2 && lvl !== 'start') st.push([(d) => azDone(d, 'morning'), 'Утренние азкары'], [(d) => azDone(d, 'evening'), 'Вечерние азкары']);
    const ret = returnsCount(30);
    out.push('<section class="sec" aria-label="Цели за 7 дней"><div class="sec-h"><h2 class="h2">Цели за 7 дней</h2><span class="sec-m">сколько дней из семи</span></div><div class="card list">' + st.map((x) => {
      const ok = (k) => !!S.days[k] && x[0](S.days[k], k), ap = x[3] || (() => true), of = last7.filter(ap).length, n = last7.filter((k) => ap(k) && ok(k)).length;
      if (!of) return '';
      return '<div class="li"><span class="pr-st"><b class="num">' + n + '</b><small>из ' + of + '</small></span><span class="li-c" style="gap:7px"><span class="li-t">' + x[1] + '</span><span class="pr-dots">' + last7.map((k) => '<i class="' + (!ap(k) ? 'na' : ok(k) ? 'on' : '') + '"></i>').join('') + '</span></span></div>';
    }).join('') + (ret ? '<div class="li"><span class="pr-st"><b class="num">' + ret + '</b><small>' + plural(ret, 'раз', 'раза', 'раз') + '</small></span><span class="li-c"><span class="li-t">Возвращения</span><span class="li-m">За 30 дней вы ' + ret + ' ' + plural(ret, 'раз', 'раза', 'раз') + ' вернулись к основе после тяжёлых дней</span></span></div>' : '') + '</div><p class="sec-foot">' + STEADY_HADITH[0] + ' (' + STEADY_HADITH[1] + ').</p></section>');
    // план чтения
    const rs = rState();
    if (rs) {
      const R = rs.R, frac = rs.pos / rs.total, ahead = rs.ahead || 0;
      out.push('<button class="card pad pr-read" data-a="sheet" data-v="read"><span class="sec-h in"><span class="h2">' + esc(R.title) + '</span><span class="sec-m num" style="color:' + (rs.done ? 'var(--emerald-text)' : ahead >= 0 ? 'var(--emerald-text)' : 'var(--amber-text)') + '">' + (rs.done ? 'прочитан' : rs.before ? 'с ' + fmtDate(R.start) : ahead > 0 ? '+' + ahead + ' стр. к плану' : ahead === 0 ? 'по плану' : '−' + Math.abs(ahead) + ' стр. от плана') + '</span></span>' +
        '<span class="bar" style="height:8px"><span style="width:' + (frac * 100).toFixed(1) + '%"></span></span><span class="li-m num">' + rs.pos + ' из ' + rs.total + ' стр.' + (rs.before ? '' : ' · день ' + Math.min(rs.di, R.days) + ' из ' + R.days) + (isSaadi(R) && readG(R) >= 0 ? ' · сейчас ' + ayName(readG(R)) : '') + '</span></button>');
    }
    if (lvl === 'ihsan') out.push(vDebts(past));
    return out.join('');
  }
  function vDebts(keys) {
    const debt = qadaDebt(), fd = fastDebt(), nf = nextFasting(todayKey());
    let qadaMade = 0, fasts = 0;
    keys.forEach((k) => { const d = S.days[k]; if (!d) return; PRAYERS.forEach((p) => { if (d.f[p.id] === 'qada') qadaMade++; }); if (d.p === 'fast' || d.p === 'qada') fasts++; });
    return '<section class="sec" aria-label="Каза и посты"><div class="sec-h"><h2 class="h2">Каза и посты</h2></div>' +
      '<div class="card pad pr-debt"><div class="between"><span class="li-c"><span class="li-t">План восполнения</span><span class="li-m">' + (debt ? 'Пропущенные фард-намазы · восполнено за период: ' + qadaMade : 'Долга нет, альхамдулиллях') + '</span></span><b class="pr-big num" style="color:' + (debt ? 'var(--amber-text)' : 'var(--emerald-text)') + '">' + debt + '</b></div>' +
      '<div class="row" style="gap:8px">' + (debt ? '<button class="btn gold sm grow" data-a="qadaDone">Восполнил намаз</button>' : '') + '<button class="btn ghost sm grow" data-a="sheet" data-v="qada">Прошлые годы</button></div></div>' +
      '<div class="card list"><button class="li" data-a="sheet" data-v="fast"><span class="li-c"><span class="li-t">Посты за период</span><span class="li-m">' + (fd ? 'Долг по постам: ' + fd + ' ' + plural(fd, 'день', 'дня', 'дней') : 'Долга по постам нет') + '</span></span><b class="li-big num">' + fasts + '</b></button>' +
      (nf ? '<div class="li"><span class="li-c"><span class="li-t">Ближайший желательный пост</span><span class="li-m">' + WD_FULL[weekday(nf.key)] + ', ' + fmtDate(nf.key) + (nf.info.text !== WD_FULL[weekday(nf.key)] ? ' · ' + nf.info.text : '') + '</span></span></div>' : '') + '</div></section>';
  }
  function vProgMonth() {
    const P = S.prog, today = todayKey(), lvl = S.set.level, out = [];
    const keys = monthKeys(), past = keys.filter((k) => k <= today), first = firstMark();
    const selKey = P.day || today, selDp = S.days[selKey] ? dayPlan(selKey) : null;
    const lead = (weekday(keys[0]) + 6) % 7;
    let cells = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w) => '<span class="cal-w">' + w + '</span>').join('');
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    const MCLS = { none: 'h0', started: 'h1c', saved: 'h2c', plan: 'h4c' };
    keys.forEach((k) => { const dp = k <= today && S.days[k] ? dayPlan(k) : null, stt = dp ? dp.state : 'none'; const cls = k > today ? 'fu' : MCLS[stt] + (dp && dp.ex ? ' hst' : ''); cells += '<button class="' + cls + (k === selKey ? ' on' : '') + ' num" data-a="calDay" data-v="' + k + '" aria-label="' + fmtDate(k) + ': ' + (k > today ? 'ещё впереди' : STATE_NAME[stt] + (dp && dp.ex ? ', нафиль ' + dp.ex : '')) + '"' + (k === today ? ' style="font-weight:800"' : '') + '>' + parseKey(k).d + '</button>'; });
    out.push('<section class="card pad pr-month" aria-label="Месяц"><div class="between" style="align-items:flex-end"><span class="col" style="gap:4px"><span class="li-m">Дней по плану · ' + MONTHS_NOM[parseKey(today).m - 1] + '</span><b class="pr-big num" style="font-size:44px">' + past.filter((k) => S.days[k] && dayPlan(k).complete).length + '</b></span>' +
      '<span class="col pr-m-sel" style="align-items:flex-end;gap:6px"><span class="li-t" style="font-size:13px">' + WD_SHORT[weekday(selKey)] + ', ' + fmtDate(selKey) + ' · ' + (selKey > today ? 'впереди' : STATE_NAME[selDp ? selDp.state : 'none'].toLowerCase()) + '</span>' + (selKey <= today && selKey !== today ? '<button class="btn ghost sm" data-a="openDay" data-v="' + selKey + '" style="min-height:34px">Открыть день</button>' : '') + '</span></div>' +
      '<div class="cal">' + cells + '</div><div class="pg-leg">' + [['h1c', 'начат'], ['h2c', 'сохранён'], ['h4c', 'по плану'], ['h0 hst', 'нафиль']].map((l) => '<span><i class="' + l[0] + '"></i>' + l[1] + '</span>').join('') + '</div></section>');
    if (!first) { out.push('<div class="card pr-empty"><span class="li-t">Пока нет отметок</span><span class="li-m">Отмечайте намазы на экране «Сегодня» — здесь появятся итоги месяца.</span><button class="btn gold sm" data-a="tab" data-v="home">К намазам</button></div>'); return out.join(''); }
    // v3.0: месяц — дни по состояниям, постоянство каждой привычки и нафиль
    const span2 = past.filter((k) => k >= first), D2 = {}; span2.forEach((k) => { if (S.days[k]) D2[k] = dayPlan(k); });
    const done2 = span2.filter((k) => D2[k] && D2[k].complete).length, saved2 = span2.filter((k) => D2[k] && D2[k].saved).length;
    const exN = span2.reduce((a, k) => a + (D2[k] ? D2[k].ex : 0), 0), ret = returnsCount(span2.length);
    const L = Math.max(1, span2.length);
    const cats = [['Дни по плану', done2 / L, 'var(--gold)', done2 + ' из ' + span2.length], ['Дни сохранены', saved2 / L, 'var(--emerald)', saved2 + ' из ' + span2.length]];
    myHabits(planNow()).forEach((x) => {
      let ap = 0, ok = 0; span2.forEach((k) => { const d = getDay(k); if (d.mn || d.t === 's') return; const hs = habitsOf(x.sel, k, d); if (!hs.length) return; ap++; if (hs[0].ok) ok++; });
      if (ap) cats.push([hbName(x), ok / ap, 'var(--emerald)', ok + ' из ' + ap]);
    });
    out.push('<section class="sec" aria-label="Месяц по дням"><div class="sec-h"><h2 class="h2">Цели за месяц</h2></div><div class="card list">' + cats.map((c) => '<div class="li col-li"><span class="between"><span class="li-t">' + c[0] + '</span><b class="num">' + c[3] + '</b></span><span class="bar" style="height:6px"><span style="width:' + Math.round(Math.min(c[1] || 0, 1) * 100) + '%;background:' + c[2] + '"></span></span></div>').join('') +
      (exN ? '<div class="li"><span class="li-c"><span class="li-t">Нафиль</span><span class="li-m">Добрые дела вне ваших целей</span></span><b class="num" style="color:var(--gold-hi)">✦ ' + exN + '</b></div>' : '') +
      (ret ? '<div class="li"><span class="li-c"><span class="li-t">Возвращения</span><span class="li-m">После тяжёлых дней вы снова сохранили день</span></span><b class="num">' + ret + '</b></div>' : '') + '</div></section>');
    const cnt = { mosque: 0, jamaat: 0, done: 0, qada: 0, missed: 0 };
    past.forEach((k) => { const d = S.days[k]; if (!d) return; PRAYERS.forEach((p) => { let st = d.f[p.id]; if (st === 'juma') st = 'mosque'; if (st && cnt[st] !== undefined) cnt[st]++; }); });
    const tot = Object.keys(cnt).reduce((a, x) => a + cnt[x], 0);
    out.push('<section class="sec" aria-label="Фард-намазы"><div class="sec-h"><h2 class="h2">Фард-намазы</h2>' + (tot && lvl !== 'start' ? '<span class="sec-m num">джамаатом ' + Math.round((cnt.mosque + cnt.jamaat) / tot * 100) + '%</span>' : '') + '</div><div class="card list">' +
      [['mosque', 'В мечети'], ['jamaat', 'Джамаатом'], ['done', 'Совершил'], ['qada', 'Каза'], ['missed', 'Пропущено']].filter((x) => lvl !== 'start' || x[0] === 'done' || x[0] === 'missed').map((x) => '<div class="li"><span class="dot" style="width:10px;height:10px;background:' + ST_COLOR[x[0]] + '"></span><span class="li-c"><span class="li-t">' + x[1] + '</span></span><b class="num">' + cnt[x[0]] + '</b></div>').join('') + '</div></section>');
    if (lvl !== 'start') {
      const span = past.filter((k) => k >= first), n = span.length;
      const m = span.filter((k) => S.days[k] && azDone(S.days[k], 'morning')).length, e = span.filter((k) => S.days[k] && azDone(S.days[k], 'evening')).length, sn = span.filter((k) => S.days[k] && slProgress(S.days[k]).all).length;
      const pc = (a, b) => (b ? Math.round(a / b * 100) : 0);
      const row = (label, got, of, color) => '<div class="li col-li"><span class="between"><span class="li-t">' + label + '</span><b class="num">' + got + ' из ' + of + '</b></span><span class="bar" style="height:6px"><span style="width:' + pc(got, of) + '%;background:' + color + '"></span></span></div>';
      if (n) out.push('<section class="sec" aria-label="Азкары"><div class="sec-h"><h2 class="h2">Азкары</h2>' + (first > past[0] ? '<span class="sec-m">с ' + fmtDate(first) + '</span>' : '') + '</div><div class="card list">' + row('Утренние', m, n, 'var(--gold)') + row('Вечерние', e, n, 'var(--blue)') + row('Перед сном', sn, n, 'var(--emerald)') + '</div></section>');
    }
    if (lvl === 'ihsan') out.push(vDebts(past));
    return out.join('');
  }

  /* ===== путь, знаки, цели недели, летопись =====
     Всё считается из ваших отметок и видно только вам. Хранится в облаке Telegram под ключом «gam»:
     дата получения знаков, цель недели и история целей. */
  const gamOn = () => S.set.gam !== false;
  const LVL_N = { start: 0, effort: 1, ihsan: 2 };
  const lvlOk = (need) => LVL_N[S.set.level || 'ihsan'] >= LVL_N[need || 'start'];
  const fullDay = (d) => PRAYERS.every((p) => ON_TIME[d.f[p.id]]);
  // день постоянства (v3.0) — день по плану (в том числе «только основа»)
  const planFull = (k) => { const s = S.days[k] ? scores(k) : null; return !!s && s.plan.complete; };
  const jamaatSt = (st) => st === 'mosque' || st === 'jamaat' || st === 'juma';
  const STAGES = [1, 7, 14, 21, 30, 40, 60, 90, 120, 180, 270, 365];
  const CAT = {
    namaz: ['Намаз', 'var(--gold)', 'var(--gold-soft)'],
    sunna: ['Сунна', 'var(--emerald)', 'var(--emerald-soft)'],
    zikr: ['Азкары и зикр', 'var(--blue)', 'var(--blue-soft)'],
    fast: ['Пост и пятница', 'var(--amber)', 'var(--amber-soft)'],
    goal: ['Цели', 'var(--violet-text)', 'rgba(195,166,238,0.16)']
  };
  const BADGES = [
    { id: 'first', cat: 'namaz', t: 'Первый день по плану', d: 'Впервые за день — все пять фардов и все цели', m: '1', v: (G) => G.fullDays, n: 1 },
    { id: 'week', cat: 'namaz', t: 'Семь дней по плану', d: 'Семь дней по плану — не обязательно подряд', m: '7', v: (G) => G.fullDays, n: 7 },
    { id: 'run30', cat: 'namaz', t: 'Тридцать дней', d: 'Тридцать дней по плану — не обязательно подряд', m: '30', v: (G) => G.fullDays, n: 30 },
    { id: 'cleanMonth', cat: 'namaz', t: 'Возвращение', d: 'Снова сохранили день после тяжёлых дней. Вернуться важнее, чем не оступаться', m: '☾', v: (G) => G.returns, n: 1 },
    { id: 'fajr40', cat: 'namaz', lvl: 'effort', t: 'Фаджр джамаатом', d: '40 раз Фаджр в мечети или джамаатом', m: '40', v: (G) => G.fajrJ, n: 40 },
    { id: 'mosque100', cat: 'namaz', lvl: 'effort', t: 'Сто намазов в мечети', d: '100 фард-намазов в мечети, включая джуму', m: '100', v: (G) => G.mosque, n: 100 },
    { id: 'juma4', cat: 'namaz', lvl: 'effort', t: 'Четыре джумы', d: 'Пятничный намаз в четыре пятницы', m: '4', v: (G) => G.juma, n: 4 },
    { id: 'qada50', cat: 'namaz', lvl: 'effort', t: 'Восполнение', d: '50 восполненных намазов (каза)', m: '50', v: (G) => G.qada, n: 50 },
    { id: 'sunnaWeek', cat: 'sunna', lvl: 'effort', t: 'Семь дней сунны', d: 'Семь дней вся сунна по вашему плану — не обязательно подряд', m: '7', v: (G) => G.sunnaDays, n: 7 },
    { id: 'witr30', cat: 'sunna', lvl: 'ihsan', t: 'Витр', d: 'Витр-намаз 30 раз', m: '30', v: (G) => G.witr, n: 30 },
    { id: 'duha30', cat: 'sunna', lvl: 'ihsan', t: 'Духа', d: 'Духа-намаз 30 раз', m: '30', v: (G) => G.duha, n: 30 },
    { id: 'qiyam100', cat: 'sunna', lvl: 'ihsan', t: 'Ночной намаз', d: '100 ракаатов кияма в сумме', m: '100', v: (G) => G.qiyam, n: 100 },
    { id: 'azkar7', cat: 'zikr', lvl: 'effort', t: 'Семь дней азкаров', d: 'Утренние и вечерние азкары за семь дней', m: '7', v: (G) => G.azBoth, n: 7 },
    { id: 'azkar40', cat: 'zikr', lvl: 'effort', t: 'Сорок дней азкаров', d: 'Утренние и вечерние азкары за 40 дней', m: '40', v: (G) => G.azBoth, n: 40 },
    { id: 'zikrDay', cat: 'zikr', lvl: 'effort', t: 'Полный тасбих', d: 'Все восемь зикров по 100 за один день', m: '8', v: (G) => G.zikrAllDays, n: 1 },
    { id: 'zikr1k', cat: 'zikr', lvl: 'effort', t: 'Тысяча зикров', d: '1 000 зикров в сумме', m: '1к', v: (G) => G.zikr, n: 1000 },
    { id: 'zikr10k', cat: 'zikr', lvl: 'effort', t: 'Десять тысяч', d: '10 000 зикров в сумме', m: '10к', v: (G) => G.zikr, n: 10000 },
    { id: 'zikr100k', cat: 'zikr', lvl: 'effort', t: 'Сто тысяч', d: '100 000 зикров в сумме', m: '100к', v: (G) => G.zikr, n: 100000 },
    { id: 'kahf4', cat: 'fast', lvl: 'ihsan', t: 'Сура аль-Кахф', d: 'Читали суру аль-Кахф в четыре пятницы', m: '4', v: (G) => G.kahf, n: 4 },
    { id: 'monThu', cat: 'fast', lvl: 'ihsan', t: 'Понедельник и четверг', d: 'Постились в понедельник и четверг одной недели', m: '2', v: (G) => G.monThu, n: 1 },
    { id: 'white', cat: 'fast', lvl: 'ihsan', t: 'Белые дни', d: 'Постились 13, 14 и 15 числа одного месяца по хиджре', m: '3', v: (G) => G.white, n: 1 },
    { id: 'arafa', cat: 'fast', lvl: 'ihsan', t: 'День Арафа', d: 'Постились 9 зуль-хиджжа', m: '9', v: (G) => G.arafa, n: 1 },
    { id: 'ashura', cat: 'fast', lvl: 'ihsan', t: 'Ашура', d: 'Постились 10 мухаррама', m: '10', v: (G) => G.ashura, n: 1 },
    { id: 'tafsir', cat: 'goal', t: 'Тафсир прочитан', d: 'Прочитали тафсир ас-Саади целиком по плану чтения', m: '114', v: () => (S.read && S.read.book === 'saadi' ? Math.min(S.read.pos || 0, 2304) : 0), n: 2304 },
    { id: 'goals5', cat: 'goal', t: 'Пять целей', d: 'Выполнили пять целей недели', m: '5', v: (G) => G.goalsDone, n: 5 }
  ];

  let dataVer = 0, gMemo = null;
  function gameStats() {
    const t = todayKey();
    if (gMemo && gMemo.v === dataVer && gMemo.t === t && gMemo.l === S.set.level && gMemo.g === (S.gam.goals || []).length + (S.gam.goal && S.gam.goal.done ? 1 : 0)) return gMemo.G;
    const G = { fullDays: 0, fullRun: 0, returns: 0, juma: 0, kahf: 0, sunnaDays: 0, fajrJ: 0, mosque: 0, qada: S.gam.qadaMade || 0, witr: 0, duha: 0, qiyam: 0, azBoth: 0, azRun: 0, sunnaRun: 0, zikr: 0, zikrAllDays: 0, jumaRun: 0, kahfRun: 0, monThu: 0, white: 0, arafa: 0, ashura: 0, cleanMonths: 0, goalsDone: 0 };
    const ks = Object.keys(S.days).filter((k) => k <= t).sort();
    let runFull = 0, runAz = 0, runSun = 0, runJ = 0, runK = 0;
    const whiteMap = {}, weekMap = {}, monthFull = {};
    if (ks.length) {
      for (let k = ks[0], i = 0; k <= t && i < 3000; k = addDays(k, 1), i++) {
        const d = S.days[k], isT = k === t;
        const full = !!d && planFull(k);
        if (full) { G.fullDays++; runFull++; if (i > 0 && lowDay(addDays(k, -1))) G.returns++; } else if (!isT) runFull = 0;
        G.fullRun = Math.max(G.fullRun, runFull);
        const ym = k.slice(0, 6); monthFull[ym] = (monthFull[ym] || 0) + (full ? 1 : 0);
        const az = !!d && azDone(d, 'morning') && azDone(d, 'evening');
        if (az) { G.azBoth++; runAz++; } else if (!isT) runAz = 0;
        G.azRun = Math.max(G.azRun, runAz);
        const sc = d ? scores(k) : null, sun = !!sc && sc.sunna !== null && sc.sunna >= 0.999;
        if (sun) { runSun++; G.sunnaDays++; } else if (!isT) runSun = 0;
        G.sunnaRun = Math.max(G.sunnaRun, runSun);
        if (isFriday(k)) {
          const j = !!d && d.f.dhuhr === 'juma', kf = !!d && !!d.s.kahf;
          if (j) { runJ++; G.juma++; } else if (!isT) runJ = 0;
          if (kf) { runK++; G.kahf++; } else if (!isT) runK = 0;
          G.jumaRun = Math.max(G.jumaRun, runJ); G.kahfRun = Math.max(G.kahfRun, runK);
        }
        if (!d) continue;
        if (jamaatSt(d.f.fajr)) G.fajrJ++;
        PRAYERS.forEach((p) => { const st = d.f[p.id]; if (st === 'mosque' || st === 'juma') G.mosque++; if (st === 'qada') G.qada++; });
        if (d.s.witr) G.witr++;
        if (d.s.duha) G.duha++;
        G.qiyam += d.q || 0;
        const zs = (d.z || []).reduce((a, b) => a + (b || 0), 0); G.zikr += zs;
        if (D.ZIKRS.slice(0, 8).every((z, i2) => (d.z[i2] || 0) >= 100)) G.zikrAllDays++;
        if (d.p === 'fast') {
          const h = hijri(k), wd = weekday(k);
          if (h.d >= 13 && h.d <= 15) { const hk = h.y + '-' + h.m; whiteMap[hk] = (whiteMap[hk] || 0) + 1; }
          if (h.m === 12 && h.d === 9) G.arafa = 1;
          if (h.m === 1 && h.d === 10) G.ashura = 1;
          if (wd === 1 || wd === 4) { const wk = addDays(k, -((wd + 6) % 7)); weekMap[wk] = (weekMap[wk] || 0) | (wd === 1 ? 1 : 2); }
        }
      }
      G.white = Object.keys(whiteMap).filter((x) => whiteMap[x] >= 3).length;
      G.monThu = Object.keys(weekMap).filter((x) => weekMap[x] === 3).length;
      const curYm = t.slice(0, 6);
      Object.keys(monthFull).forEach((ym) => { if (ym < curYm && monthFull[ym] === new Date(+ym.slice(0, 4), +ym.slice(4, 6), 0).getDate()) G.cleanMonths++; });
    }
    G.goalsDone = (S.gam.goals || []).filter((g) => g.done).length + (S.gam.goal && S.gam.goal.done ? 1 : 0);
    gMemo = { v: dataVer, t, l: S.set.level, g: (S.gam.goals || []).length + (S.gam.goal && S.gam.goal.done ? 1 : 0), G };
    return G;
  }
  const visibleBadges = () => BADGES.filter((b) => lvlOk(b.lvl));
  const badgeEarned = (b, G) => !!S.gam.seen[b.id] || b.v(G) >= b.n;
  function stageOf(n) {
    let i = 0; while (i < STAGES.length && n >= STAGES[i]) i++;
    return { stage: i, next: STAGES[i] || null, prev: i ? STAGES[i - 1] : 0 };
  }

  /* --- цель недели --- */
  const weekStart = (k) => addDays(k, -((weekday(k) + 6) % 7));
  const weekOf = (mon) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(mon, i));
  const countDays = (keys, f) => keys.reduce((a, k) => a + (S.days[k] && f(S.days[k], k) ? 1 : 0), 0);
  const GOALS = [
    { id: 'fajr', tier: 1, t: 'Фаджр вовремя', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => ON_TIME[d.f.fajr]) },
    { id: 'full', tier: 1, t: 'Дни по плану', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d, k) => planFull(k)) },
    { id: 'fajrJ', tier: 2, lvl: 'effort', t: 'Фаджр в мечети или джамаатом', u: 'раз', max: 7, c: (ks) => countDays(ks, (d) => jamaatSt(d.f.fajr)) },
    { id: 'jamaat', tier: 2, lvl: 'effort', t: 'Намазы в мечети или джамаатом', u: 'нам.', max: 35, step: 3, c: (ks) => ks.reduce((a, k) => a + (S.days[k] ? PRAYERS.filter((p) => jamaatSt(S.days[k].f[p.id])).length : 0), 0) },
    { id: 'azM', tier: 2, lvl: 'effort', t: 'Утренние азкары', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => azDone(d, 'morning')) },
    { id: 'azE', tier: 2, lvl: 'effort', t: 'Вечерние азкары', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => azDone(d, 'evening')) },
    { id: 'witr', tier: 3, lvl: 'ihsan', t: 'Витр-намаз', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => d.s.witr) },
    { id: 'duha', tier: 3, lvl: 'ihsan', t: 'Духа-намаз', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => d.s.duha) },
    { id: 'zikr', tier: 3, lvl: 'effort', t: 'Зикры по плану', u: 'дн.', max: 7, c: (ks) => countDays(ks, (d) => zikrOk(d)) },
    { id: 'fastMT', tier: 3, lvl: 'ihsan', t: 'Пост в понедельник или четверг', u: 'дн.', max: 2, step: 1, c: (ks) => countDays(ks, (d, k) => d.p === 'fast' && (weekday(k) === 1 || weekday(k) === 4)) },
    { id: 'qada', tier: 3, lvl: 'effort', t: 'Восполнить намазы (каза)', u: 'нам.', max: 35, step: 5, need: () => qadaDebt() > 0, c: (ks) => ks.reduce((a, k) => a + (S.days[k] ? PRAYERS.filter((p) => S.days[k].f[p.id] === 'qada').length : 0), 0) + ((S.gam.qw || {})[ks[0]] || 0) }
  ];
  function goalCandidates(mon) {
    const last = weekOf(addDays(mon, -7));
    return GOALS.filter((g) => lvlOk(g.lvl) && (!g.need || g.need())).map((g) => {
      const l = g.c(last), step = g.step || 2;
      let target = l === 0 ? Math.min(3, g.max) : Math.min(g.max, l + step);
      if (g.id === 'qada') target = Math.max(1, Math.min(target, qadaDebt() + l));
      return { id: g.id, tier: g.tier, last: l, target, r: l / g.max };
    }).filter((x) => x.last < GOALS.find((g) => g.id === x.id).max).sort((a, b) => (a.tier - b.tier) || (a.r - b.r));
  }
  function ensureGoal() {
    if (!gamOn()) return null;
    const mon = weekStart(todayKey());
    let g = S.gam.goal;
    if (g && g.wk === mon) return g;
    if (g && g.st === 'on') {
      const def = GOALS.find((x) => x.id === g.id);
      const got = def ? def.c(weekOf(g.wk)) : 0;
      S.gam.goals = (S.gam.goals || []).concat([{ wk: g.wk, id: g.id, target: g.target, got, done: !!g.done || got >= g.target }]).slice(-20);
    }
    const c = goalCandidates(mon);
    S.gam.goal = c.length ? { wk: mon, id: c[0].id, target: c[0].target, st: 'new', alt: 0 } : { wk: mon, id: '', st: 'none' };
    saveGam();
    return S.gam.goal;
  }
  function goalProgress(g) {
    const def = GOALS.find((x) => x.id === g.id); if (!def) return null;
    const got = def.c(weekOf(g.wk));
    const left = 7 - weekOf(g.wk).filter((k) => k < todayKey()).length;
    return { def, got, left };
  }
  function vGoalCard(compact) {
    const g = ensureGoal();
    if (!g || g.st === 'none' || g.st === 'skip') return compact ? '' : '<div class="card pad gm-goal"><span class="eyebrow" style="padding:0">Цель недели</span><span class="small sub" style="line-height:1.5">' + (g && g.st === 'skip' ? 'На этой неделе без цели. Новая появится в понедельник.' : 'Пока нечего предложить — у вас всё ровно. Новая цель появится в понедельник.') + '</span>' + (g && g.st === 'skip' ? '<button class="btn ghost sm" data-a="goalBack">Вернуть цель</button>' : '') + '</div>';
    const P = goalProgress(g); if (!P) return '';
    const done = P.got >= g.target;
    const dots = g.target <= 7 ? '<span class="gm-dots">' + Array.from({ length: g.target }, (_, i) => '<i class="' + (i < P.got ? 'on' : '') + '"></i>').join('') + '</span>' : '<span class="bar" style="height:6px"><span style="width:' + Math.round(Math.min(P.got / g.target, 1) * 100) + '%;background:var(--violet-text)"></span></span>';
    if (g.st === 'new') {
      return '<div class="card pad gm-goal"><div class="between"><span class="eyebrow" style="padding:0">Цель недели</span><button class="icon-btn sm" data-a="goalSkip" aria-label="Без цели на этой неделе">' + I.close + '</button></div>' +
        '<span class="gm-goal-t">' + P.def.t + ' — <span class="num">' + g.target + ' ' + P.def.u + '</span></span>' +
        '<span class="small sub" style="line-height:1.5">' + (goalCandidates(g.wk).find((x) => x.id === g.id) || {}).last + ' на прошлой неделе. Небольшой шаг вперёд — и это станет постоянным.</span>' +
        '<div class="row" style="gap:8px"><button class="btn gold sm grow" data-a="goalAccept">Принимаю</button><button class="btn ghost sm" data-a="goalOther">Другую</button></div></div>';
    }
    return '<div class="card pad gm-goal' + (done ? ' done' : '') + '"' + (compact ? ' data-a="tab" data-v="progress:path" role="button"' : '') + '><div class="between"><span class="eyebrow" style="padding:0">Цель недели</span><span class="small num" style="font-weight:800;color:' + (done ? 'var(--emerald-text)' : 'var(--violet-text)') + '">' + (done ? 'выполнено' : P.got + ' из ' + g.target) + '</span></div>' +
      '<span class="gm-goal-t">' + P.def.t + '</span>' + dots +
      '<span class="small sub">' + (done ? 'Альхамдулиллях! Цель недели достигнута.' : 'Осталось ' + (g.target - P.got) + ' · до конца недели ' + P.left + ' ' + plural(P.left, 'день', 'дня', 'дней')) + '</span></div>';
  }

  /* --- проверка новых знаков и цели (после каждой отметки) --- */
  let gamTimer = null;
  function gamCheckSoon() { if (!gamOn() || !S.gam.init) return; clearTimeout(gamTimer); gamTimer = setTimeout(gamCheck, 500); }
  function gamCheck() {
    if (!gamOn() || !S.loaded || !S.set.level) return;
    const G = gameStats(), t = todayKey(), fresh = [];
    if (!S.gam.init) {
      visibleBadges().forEach((b) => { if (b.v(G) >= b.n) S.gam.seen[b.id] = t; });
      S.gam.init = 1; saveGam();
      S.sheet = { type: 'gamIntro' }; render(); return;
    }
    const g = S.gam.goal;
    if (g && g.st === 'on' && !g.done && g.wk === weekStart(t)) { const P = goalProgress(g); if (P && P.got >= g.target) { g.done = 1; fresh.push('goal'); gMemo = null; } }
    const G2 = fresh.length ? gameStats() : G;
    visibleBadges().forEach((b) => { if (!S.gam.seen[b.id] && b.v(G2) >= b.n) { S.gam.seen[b.id] = t; fresh.push(b.id); } });
    if (!fresh.length) return;
    saveGam();
    if (!S.sheet || S.sheet.type === 'read') { S.sheet = { type: 'award', ids: fresh }; haptic('notify', 'success'); render(); }
    else if (S.sheet.type === 'cel') { S.sheet.badge = fresh[0] === 'goal' ? 'Цель недели выполнена' : 'Новый знак: ' + BADGES.find((b) => b.id === fresh[fresh.length - 1]).t; render(); }
    else toast(fresh[0] === 'goal' ? 'Цель недели выполнена!' : 'Новый знак: ' + BADGES.find((b) => b.id === fresh[fresh.length - 1]).t);
  }

  /* --- эмблема знака --- */
  function emblem(b, size, on) {
    const c = CAT[b.cat], s = size, h = s / 2, r = s * 0.31;
    const sq = (rot) => '<rect x="' + (h - r) + '" y="' + (h - r) + '" width="' + 2 * r + '" height="' + 2 * r + '" rx="' + (s * 0.03) + '" transform="rotate(' + rot + ' ' + h + ' ' + h + ')"/>';
    const fs = b.m.length > 2 ? s * 0.22 : s * 0.3;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '" aria-hidden="true" class="emb' + (on ? ' on' : '') + '">' +
      '<g fill="' + (on ? c[2] : 'none') + '" stroke="' + (on ? c[1] : 'var(--line2)') + '" stroke-width="' + (s * 0.025) + '">' + sq(0) + sq(45) + '</g>' +
      (on ? '<circle cx="' + h + '" cy="' + h + '" r="' + (s * 0.24) + '" fill="none" stroke="' + c[1] + '" stroke-opacity=".45" stroke-width="' + (s * 0.012) + '"/>' : '') +
      '<text x="' + h + '" y="' + (h + fs * 0.36) + '" text-anchor="middle" font-family="ui-rounded, SF Pro Rounded, -apple-system, system-ui, sans-serif" font-weight="800" font-size="' + fs + '" fill="' + (on ? c[1] : 'var(--muted)') + '">' + esc(b.m) + '</text></svg>';
  }
  function starsRow(n) {
    return '<div class="gm-stars" aria-hidden="true">' + STAGES.map((x, i) => '<svg width="18" height="18" viewBox="0 0 18 18" class="' + (i < n ? 'on' : '') + '"><g><rect x="4" y="4" width="10" height="10"/><rect x="4" y="4" width="10" height="10" transform="rotate(45 9 9)"/></g></svg>').join('') + '</div>';
  }

  /* --- экран «Путь» --- */
  function vPath() {
    const G = gameStats(), st = stageOf(G.fullDays), out = [];
    const toNext = st.next ? st.next - G.fullDays : 0, frac = st.next ? (G.fullDays - st.prev) / (st.next - st.prev) : 1;
    out.push('<div class="card gm-stage"><div class="between" style="align-items:flex-end"><span class="col" style="gap:2px"><span class="gm-eb"><span class="eyebrow" style="padding:0">Путь</span><button class="gm-info' + (S.pathInfo ? ' on' : '') + '" data-a="pathInfo" aria-expanded="' + !!S.pathInfo + '" aria-label="Как растут ступени"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/></svg></button></span><span class="big-serif" style="font-size:28px;line-height:1.05">' + (st.stage ? 'Ступень ' + st.stage : 'Начало пути') + '</span></span><span class="col" style="align-items:flex-end"><span class="num" style="font-family:var(--round);font-size:28px;font-weight:800;line-height:1;color:var(--gold-hi)">' + G.fullDays + '</span><span class="small sub">' + plural(G.fullDays, 'день', 'дня', 'дней') + ' по плану</span></span></div>' +
      starsRow(st.stage) +
      '<span class="bar" style="height:6px"><span style="width:' + Math.round(frac * 100) + '%"></span></span>' +
      '<span class="small sub" style="line-height:1.5">' + (st.next ? 'До ' + (st.stage + 1) + '-й ступени — ' + toNext + ' ' + plural(toNext, 'день', 'дня', 'дней') + '. ' : 'Все ступени пройдены, машаАллах. ') + '</span>' + (S.pathInfo ? '<span class="gm-rules">Ступени растут от дней по плану: пять фардов и все цели (в тяжёлый день — только основа). Пропуск не отнимает пройденного.</span>' : '') +
      '<span class="gm-hadith">«Самые любимые Аллаху дела — те, что совершаются постоянно, даже если их немного». <span class="sub">Аль-Бухари 6464, Муслим 783</span></span></div>');
    out.push(vGoalCard(false));
    const past = (S.gam.goals || []).slice(-4).reverse();
    if (past.length) out.push('<div class="card list">' + past.map((x) => { const def = GOALS.find((g) => g.id === x.id); return '<div class="x-row"><span style="width:28px;flex:none;color:' + (x.done ? 'var(--emerald-text)' : 'var(--muted)') + '">' + (x.done ? I.check : I.minus) + '</span><span class="col grow"><span style="font-size:15px;font-weight:700">' + (def ? def.t : x.id) + '</span><span class="small sub">неделя с ' + fmtDate(x.wk) + '</span></span><span class="small num" style="font-weight:800">' + x.got + ' / ' + x.target + '</span></div>'; }).join('') + '</div>');
    // летопись
    const t = todayKey(), ym = t.slice(0, 6), months = [ym];
    for (let i = 1; i <= 5; i++) { const p = parseKey(ym + '01'); const d = new Date(p.y, p.m - 1 - i, 1); const y2 = '' + d.getFullYear() + pad(d.getMonth() + 1); if (Object.keys(S.days).some((k) => k.slice(0, 6) === y2)) months.push(y2); }
    out.push('<h2 class="h2" style="padding:8px 4px 0">Летопись</h2><div class="card list">' + months.map((m) => '<button class="list-row" data-a="sheet" data-v="chron:' + m + '"><span class="star" style="width:32px;height:32px">' + I.star8.replace(/40/g, '32') + '</span><span class="col grow"><span style="font-size:15px;font-weight:800">' + MONTHS_NOM[+m.slice(4, 6) - 1] + ' ' + m.slice(0, 4) + '</span><span class="small sub">' + (m === ym ? 'текущий месяц, на сегодня' : 'итоги месяца') + '</span></span>' + I.chev + '</button>').join('') + '</div>');
    // знаки
    const vis = visibleBadges(), got = vis.filter((b) => badgeEarned(b, G)).length;
    out.push('<div class="between" style="padding:8px 4px 0"><h2 class="h2">Знаки</h2><span class="small sub num">' + got + ' из ' + vis.length + '</span></div>');
    Object.keys(CAT).forEach((c) => {
      const list = vis.filter((b) => b.cat === c); if (!list.length) return;
      out.push('<div class="eyebrow">' + CAT[c][0] + '</div><div class="gm-grid">' + list.map((b) => { const on = badgeEarned(b, G), v = Math.min(b.v(G), b.n); return '<button class="gm-cell' + (on ? ' on' : '') + '" data-a="sheet" data-v="badge:' + b.id + '">' + emblem(b, 64, on) + '<span class="gm-cell-t">' + b.t + '</span>' + (on ? '' : '<span class="bar" style="height:4px;width:70%"><span style="width:' + Math.round(v / b.n * 100) + '%;background:' + CAT[c][1] + '"></span></span>') + '</button>'; }).join('') + '</div>');
    });
    out.push('<div class="small sub" style="text-align:center;padding:6px 10px;line-height:1.5">Знаки видны только вам. Они отмечают постоянство, а не награду — её знает только Аллах.</div>');
    return out.join('');
  }

  /* --- летопись месяца --- */
  function monthStats(ym) {
    const t = todayKey(), y = +ym.slice(0, 4), m = +ym.slice(4, 6), n = new Date(y, m, 0).getDate();
    const keys = []; for (let d = 1; d <= n; d++) { const k = keyOf(y, m, d); if (k <= t) keys.push(k); }
    const R = { days: keys.length, marked: 0, cnt: { mosque: 0, jamaat: 0, done: 0, qada: 0, missed: 0 }, full: 0, saved: 0, nafl: 0, best: 0, azM: 0, azE: 0, zikr: 0, fasts: 0, avg: null, first: keys[0], last: keys[keys.length - 1] };
    let run = 0;
    keys.forEach((k) => {
      const d = S.days[k];
      const full = !!d && planFull(k);
      if (full) { R.full++; run++; R.best = Math.max(R.best, run); if (lowDay(addDays(k, -1)) && addDays(k, -1) >= (firstMark() || k)) R.ret = (R.ret || 0) + 1; } else if (k !== t) run = 0;
      if (!d) return;
      PRAYERS.forEach((p) => { let st = d.f[p.id]; if (!st) return; R.marked++; if (st === 'juma') st = 'mosque'; R.cnt[st]++; });
      if (azDone(d, 'morning')) R.azM++;
      if (azDone(d, 'evening')) R.azE++;
      R.zikr += (d.z || []).reduce((a, b) => a + (b || 0), 0);
      if (d.p === 'fast' || d.p === 'qada') R.fasts++;
      const dp = dayPlan(k); if (dp.saved) R.saved++; R.nafl += dp.ex;
    });
    R.badges = BADGES.filter((b) => (S.gam.seen[b.id] || '').slice(0, 6) === ym);
    return R;
  }
  function vChron(ym) {
    const R = monthStats(ym), y = +ym.slice(0, 4), m = +ym.slice(4, 6);
    const pd = new Date(y, m - 2, 1), pym = '' + pd.getFullYear() + pad(pd.getMonth() + 1);
    const P = Object.keys(S.days).some((k) => k.slice(0, 6) === pym) ? monthStats(pym) : null;
    const isCur = ym === todayKey().slice(0, 6);
    const hs = R.first ? hijri(R.first) : null, he = R.last ? hijri(R.last) : null;
    const hspan = hs ? (hs.m === he.m ? D.HIJRI_MONTHS_NOM[hs.m - 1] : D.HIJRI_MONTHS_NOM[hs.m - 1] + ' — ' + D.HIJRI_MONTHS_NOM[he.m - 1]) + ' ' + he.y : '';
    const tile = (v, l, c) => '<div class="stat"><b class="num"' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</b><span class="small sub" style="font-weight:700">' + l + '</span></div>';
    const jam = R.cnt.mosque + R.cnt.jamaat;
    const better = [];
    if (P && P.days) {
      const per = (x, days) => x / Math.max(days, 1);
      if (per(jam, R.days) - per(P.cnt.mosque + P.cnt.jamaat, P.days) > 0.15) better.push('больше намазов джамаатом');
      if (per(R.full, R.days) - per(P.full, P.days) > 0.08) better.push('больше дней по плану');
      if (per(R.saved, R.days) - per(P.saved || 0, P.days) > 0.08) better.push('больше сохранённых дней');
      if (per(R.azM + R.azE, R.days) - per(P.azM + P.azE, P.days) > 0.15) better.push('чаще азкары');
      if ((R.ret || 0) > 0) better.push('вы ' + R.ret + ' ' + plural(R.ret, 'раз', 'раза', 'раз') + ' вернулись после тяжёлых дней');
    }
    const lvl = S.set.level;
    let h = '<div class="grab"></div><div class="gm-chron-head"><span class="eyebrow" style="padding:0">Летопись' + (isCur ? ' · на сегодня' : '') + '</span><span class="big-serif" style="font-size:40px;line-height:1">' + MONTHS_NOM[m - 1] + ' ' + y + '</span><span class="small sub">' + hspan + '</span></div>';
    if (!R.marked && !R.zikr) return h + '<div class="card empty"><span style="font-size:15px;font-weight:800">В этом месяце пока нет отметок</span></div><button class="btn gold block" data-a="closeSheet">Закрыть</button>';
    h += '<div class="card gm-chron-hero"><span class="col" style="gap:4px"><span class="small sub" style="font-weight:700">Дней по плану</span><span class="big-serif num" style="font-size:54px;line-height:1">' + R.full + '</span></span><span class="col" style="align-items:flex-end;gap:2px"><span class="num" style="font-size:24px;font-weight:800">' + R.saved + '</span><span class="small sub" style="text-align:right">' + plural(R.saved, 'день сохранён', 'дня сохранено', 'дней сохранено') + (R.nafl ? '<br>нафиль ✦ ' + R.nafl : '') + (R.ret ? '<br>возвращений: ' + R.ret : '') + '</span></span></div>';
    h += '<div class="tiles3">' + tile(R.marked + '<span class="sub" style="font-size:15px"> / ' + R.days * 5 + '</span>', 'намазов отмечено') + (lvl !== 'start' ? tile(R.cnt.mosque, 'в мечети', 'var(--gold-hi)') + tile(R.cnt.jamaat, 'джамаатом', 'var(--blue-text)') : tile(R.cnt.missed, 'пропущено')) + '</div>';
    if (lvl !== 'start') h += '<div class="tiles3">' + tile(R.azM + R.azE, 'азкаров (утро и вечер)') + tile(R.zikr >= 10000 ? (R.zikr / 1000).toFixed(1).replace('.0', '').replace('.', ',') + 'к' : R.zikr, 'зикров') + tile(lvl === 'ihsan' ? R.fasts : R.cnt.qada, lvl === 'ihsan' ? 'дней поста' : 'восполнено') + '</div>';
    if (R.badges.length) h += '<div class="card pad" style="display:flex;flex-direction:column;gap:10px"><span style="font-size:15px;font-weight:800">Новые знаки</span><div class="row" style="flex-wrap:wrap;gap:10px">' + R.badges.map((b) => '<span class="col" style="align-items:center;width:72px;gap:4px">' + emblem(b, 52, true) + '<span class="small" style="text-align:center;font-weight:700;line-height:1.2">' + b.t + '</span></span>').join('') + '</div></div>';
    h += '<div class="card pad" style="display:flex;flex-direction:column;gap:6px"><span style="font-size:15px;font-weight:800">' + (better.length ? 'Лучше, чем в прошлом месяце' : P ? 'Каждый месяц — новая возможность' : 'Первый месяц летописи') + '</span><span class="small sub" style="line-height:1.5">' + (better.length ? better.join(' · ') : P ? 'Не сравнивайте себя с другими — только с собой вчерашним.' : 'Со следующего месяца здесь появится сравнение.') + '</span></div>';
    h += '<div class="gm-dua"><p class="ar" lang="ar">اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ</p><p class="small">«О Аллах, помоги мне поминать Тебя, благодарить Тебя и наилучшим образом поклоняться Тебе»</p><p class="small sub">Абу Дауд 1522, ан-Насаи 1303</p></div>';
    return h + '<button class="btn gold block" data-a="closeSheet">Закрыть</button>';
  }

  function gamStart() {
    if (!gamOn() || !S.set.level) return;
    ensureGoal();
    if (!S.gam.init) { gamCheck(); return; }
    // летопись прошлого месяца — один раз при первом открытии в новом месяце
    const t = todayKey(), p = parseKey(t), pd = new Date(p.y, p.m - 2, 1), pym = '' + pd.getFullYear() + pad(pd.getMonth() + 1);
    if (S.gam.chron !== pym && !S.sheet && Object.keys(S.days).some((k) => k.slice(0, 6) === pym)) { S.gam.chron = pym; saveGam(); S.sheet = { type: 'chron', id: pym }; render(); return; }
    if (S.gam.chron !== pym) { S.gam.chron = pym; saveGam(); }
    gamCheck();
  }
  /* ===== план чтения: тафсир ас-Саади (и любая другая книга) =====
     Хранится в облаке Telegram под ключом «read»: книга, тома, начало, срок, позиция и сколько страниц прочитано по дням.
     Дневная норма пересчитывается сама: прочитали больше — завтра меньше, пропустили день — норма мягко растёт. */
  const BOOKS = { saadi: { title: 'Тафсир ас-Саади', ed: 'Эксмо, 3 тома', vols: [784, 784, 736] } };
  const dayNum = (k) => { const p = parseKey(k); return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 864e5); };
  const rTotal = (R) => R.vols.reduce((a, b) => a + b, 0);
  function rWhere(R, p) {
    p = clamp(Math.round(p), 1, rTotal(R));
    let i = 0, acc = 0;
    while (i < R.vols.length - 1 && p > acc + R.vols[i]) { acc += R.vols[i]; i++; }
    return [i + 1, p - acc];
  }
  const rLabel = (R, p) => { const w = rWhere(R, p); return (R.vols.length > 1 ? 'т. ' + w[0] + ', ' : '') + 'с. ' + w[1]; };
  function rRange(R, a, b) {
    const A = rWhere(R, a), B = rWhere(R, b);
    if (A[0] === B[0]) return (R.vols.length > 1 ? 'т. ' + A[0] + ', ' : '') + 'с. ' + A[1] + (b > a ? '–' + B[1] : '');
    return rLabel(R, a) + ' — ' + rLabel(R, b);
  }
  function rState() {
    const R = S.read;
    if (!R || !R.vols || !R.start) return null;
    const t = todayKey(), total = rTotal(R), di = dayNum(t) - dayNum(R.start) + 1;
    const end = addDays(R.start, R.days - 1);
    const pos = clamp(R.pos || 0, 0, total);
    const readToday = Math.max(0, (R.log || {})[t] || 0);
    const base = Math.ceil(total / R.days);
    if (di < 1) return { R, total, pos, before: true, end, di, readToday: 0, norm: base, left: base, base };
    const posStart = Math.max(0, pos - readToday);
    const remDays = Math.max(1, R.days - di + 1);
    const norm = Math.max(0, Math.ceil((total - posStart) / remDays));
    const planned = Math.min(total, Math.round(total * Math.min(di, R.days) / R.days));
    return { R, total, pos, posStart, di, end, base, norm, left: Math.max(0, norm - readToday), readToday, planned, ahead: pos - planned, done: pos >= total, over: di > R.days };
  }
  function saveRead() { if (S.read) S.read.u = nowSec(); dirty.read = true; dataVer++; schedule(); gamCheckSoon(); }
  function readApply(delta, note, soft) {
    const R = S.read, st = rState();
    if (!R || !st || st.before) { toast('План начнётся ' + fmtDate(R.start)); return; }
    const t = todayKey(), total = st.total, was = st.readToday, wasNorm = st.norm;
    const np = clamp(st.pos + delta, 0, total);
    delta = np - st.pos;
    if (!delta) return;
    R.pos = np;
    R.log = R.log || {};
    R.log[t] = Math.max(0, (R.log[t] || 0) + delta);
    if (!R.log[t]) delete R.log[t];
    let keys = Object.keys(R.log).sort();
    while (JSON.stringify(R).length > 3800 && keys.length > 1) { delete R.log[keys.shift()]; }
    if (np >= total && !R.done) { R.done = t; haptic('notify', 'success'); toast('Тафсир прочитан целиком — машаАллах!'); }
    else if (was < wasNorm && R.log[t] >= wasNorm) { haptic('notify', 'success'); toast('Норма на сегодня выполнена — машаАллах'); }
    else if (note) { haptic('impact', 'light'); toast(note); }
    saveRead(); if (soft) qPillRefresh(); else render();
  }
  const READ_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/></svg>';
  // срок плана чтения: 40/60/90 дней или своя дата окончания (от недели до 10 лет)
  const kIso = (k) => k.slice(0, 4) + '-' + k.slice(4, 6) + '-' + k.slice(6, 8);
  const rDays = (sh, start) => sh.dl ? clamp(diffDays(start, sh.dl) + 1, 7, 3651) : (sh.days || 90);
  function vReadSheet(sh, head) {
    const st = rState();
    if (!st) {
      const when = sh.when || (new Date().getHours() >= 18 ? 'tomorrow' : 'today');
      const bk = sh.book || 'saadi';
      const start = when === 'tomorrow' ? addDays(todayKey(), 1) : todayKey();
      const days = rDays(sh, start);
      const total = bk === 'saadi' ? rTotal(BOOKS.saadi) : (sh.pages || 300);
      return head('План чтения', 'Чтение по силам каждый день — постоянство важнее скорости') +
        '<div class="seg mini" role="group" aria-label="Книга"><button class="' + (bk === 'saadi' ? 'on' : '') + '" data-a="readBook" data-v="saadi">Тафсир ас-Саади</button><button class="' + (bk === 'custom' ? 'on' : '') + '" data-a="readBook" data-v="custom">Другая книга</button></div>' +
        (bk === 'saadi' ? '<div class="small sub" style="padding:0 6px;line-height:1.5">«Тайсир аль-Карим ар-Рахман», издание «Эксмо» в 3 томах: 784 + 784 + 736 = 2 304 страницы. Если у вас другое издание — выберите «Другая книга» и укажите число страниц.</div>'
          : '<label class="search" style="gap:8px"><span class="sr">Название</span><input data-in="rdTitle" placeholder="Название книги" value="' + esc(sh.title || '') + '"></label><label class="search" style="gap:8px"><span class="sr">Страниц</span><input data-in="rdPages" type="number" inputmode="numeric" min="10" max="20000" placeholder="Сколько страниц" value="' + (sh.pages || '') + '"></label>') +
        '<div class="col" style="gap:8px;padding:4px 6px"><span style="font-size:15px;font-weight:700">Срок</span><div class="seg mini" role="group" aria-label="Срок">' + [40, 60, 90].map((n) => '<button class="' + (!sh.dl && days === n ? 'on' : '') + '" data-a="readDays" data-v="' + n + '">' + n + ' дней</button>').join('') + '<button class="' + (sh.dl ? 'on' : '') + '" data-a="readDays" data-v="date">Дата</button></div>' +
          (sh.dl ? '<label class="search rd-date"><span class="sr">Дата окончания</span><span class="small sub">Закончить к</span><input type="date" data-in="rdDate" min="' + kIso(addDays(start, 6)) + '" max="' + kIso(addDays(start, 3650)) + '" value="' + kIso(sh.dl) + '"></label>' : '') + '</div>' +
        '<div class="col" style="gap:8px;padding:4px 6px"><span style="font-size:15px;font-weight:700">Начало</span><div class="seg mini" role="group" aria-label="Начало"><button class="' + (when === 'today' ? 'on' : '') + '" data-a="readWhen" data-v="today">Сегодня</button><button class="' + (when === 'tomorrow' ? 'on' : '') + '" data-a="readWhen" data-v="tomorrow">Завтра</button></div></div>' +
        '<div class="card pad" style="display:flex;flex-direction:column;gap:4px"><span class="num" style="font-family:var(--round);font-size:34px;font-weight:800;letter-spacing:-0.02em;color:var(--gold-hi);line-height:1">' + Math.ceil(total / days) + ' стр. в день</span><span class="small sub">с ' + fmtDate(start) + ' по ' + fmtDate(addDays(start, days - 1)) + (addDays(start, days - 1).slice(0, 4) !== start.slice(0, 4) ? ' ' + addDays(start, days - 1).slice(0, 4) : '') + ' · удобно разделить на 5 частей — после каждого намаза</span></div>' +
        '<button class="btn gold block" data-a="readStart">Начать с намерением</button><button class="btn ghost block" data-a="closeSheet">Не сейчас</button>';
    }
    const R = st.R, t = todayKey();
    const days14 = st.before ? [] : Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
    const mx = Math.max(st.base * 1.5, ...days14.map((k) => (R.log || {})[k] || 0), 1);
    const bars = days14.length ? '<div class="rd-bars" aria-label="Страниц по дням">' + days14.map((k) => { const v = (R.log || {})[k] || 0; return '<span class="rd-bar' + (k === t ? ' on' : '') + (k < R.start ? ' off' : '') + '" title=""' + fmtDate(k) + ': ' + v + '"><i style="height:' + Math.round(v / mx * 100) + '%"></i><b class="num">' + (v || '') + '</b></span>'; }).join('') + '</div><div class="between small sub"><span>' + fmtDate(days14[0]) + '</span><span>сегодня</span></div>' : '';
    const status = st.done ? 'Прочитан целиком ' + fmtDate(R.done) + '. Пусть Аллах сделает это знание полезным.'
      : st.before ? 'План начнётся ' + fmtDate(R.start) + '. Первая норма — ' + rRange(R, 1, st.base) + '.'
      : st.ahead >= 0 ? (st.ahead > 0 ? 'Вы опережаете план на ' + st.ahead + ' стр., поэтому норма стала меньше.' : 'Вы точно по плану.')
      : 'Чтобы закончить к ' + fmtDate(st.end) + ', нужно ' + st.norm + ' стр. в день. Это нормально — главное продолжать.';
    const w = rWhere(R, Math.max(1, st.pos)), day = tfToday(st), sa = isSaadi(R), rg = sa ? readG(R) : -1;
    return head(esc(R.title), (R.ed ? esc(R.ed) + ' · ' : '') + R.days + ' дней · ' + fmtDate(R.start) + ' — ' + fmtDate(st.end)) +
      (st.done || st.before ? '' :
        '<div class="card pad" style="display:flex;flex-direction:column;gap:6px"><span class="small sub" style="font-weight:700">Сегодня · день ' + Math.min(st.di, R.days) + ' из ' + R.days + '</span>' +
        '<span class="num" style="font-family:var(--round);font-size:' + (st.left ? 40 : 28) + 'px;font-weight:800;letter-spacing:-0.02em;line-height:1;color:' + (st.left ? 'var(--gold-hi)' : 'var(--emerald-text)') + '">' + (st.left ? st.left + ' стр.' : 'Норма выполнена') + '</span>' +
        '<span class="small" style="font-weight:700">' + (st.left ? rRange(R, st.pos + 1, st.posStart + st.norm) : 'Прочитано сегодня ' + st.readToday + ' стр.') + '</span>' +
        (st.left && day && day.to >= 0 ? '<span class="small" style="font-weight:700">' + ayRange(day.from, day.to) + '</span>' : '') +
        (st.left ? '<span class="small sub">прочитано сегодня ' + st.readToday + ' из ' + st.norm + '</span>' : '') + '</div>' +
        (sa ? '<button class="btn gold block" data-a="readOpen">' + READ_ICON + (st.left ? 'Читать в приложении' : 'Читать дальше') + '</button><span class="small sub" style="padding:0 6px;line-height:1.5">В приложении отмечайте «Прочитал до сюда» — страницы посчитаются сами. Читаете по бумажной книге — отмечайте ниже.</span>' : '') +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' + (st.left ? '<button class="btn ' + (sa ? 'ghost' : 'gold') + ' grow" data-a="readAdd" data-v="norm">Прочитал норму</button>' : '') +
        [1, 5, 10].map((n) => '<button class="btn ghost" data-a="readAdd" data-v="' + n + '">+' + n + '</button>').join('') + '<button class="btn ghost" data-a="readAdd" data-v="-1" aria-label="Минус одна страница">−1</button></div>' +
        '<div class="col" style="gap:8px;padding:4px 2px"><span style="font-size:15px;font-weight:700">Или укажите, где вы сейчас</span>' +
        (R.vols.length > 1 ? '<div class="seg mini" role="group" aria-label="Том">' + R.vols.map((_, i) => '<button class="' + ((sh.vol || w[0]) === i + 1 ? 'on' : '') + '" data-a="readVol" data-v="' + (i + 1) + '">Том ' + (i + 1) + '</button>').join('') + '</div>' : '') + '<div class="row" style="gap:8px">' +
        '<label class="search" style="flex:1;min-width:96px"><span class="sr">Страница</span><input data-in="rdPage" type="number" inputmode="numeric" min="0" placeholder="стр. ' + w[1] + '"></label><button class="btn ghost" data-a="readSetPage">Готово</button></div></div>') +
      '<div class="card pad" style="display:flex;flex-direction:column;gap:8px"><div class="between"><span style="font-size:15px;font-weight:800">Весь путь</span><span class="small num" style="font-weight:800">' + Math.floor(st.pos / st.total * 100) + '%</span></div><span class="bar" style="height:8px"><span style="width:' + (st.pos / st.total * 100).toFixed(1) + '%"></span></span><span class="small sub num">Прочитано ' + st.pos + ' из ' + st.total + (st.pos ? ' · сейчас ' + rLabel(R, st.pos) + (rg >= 0 ? ' · ' + ayName(rg) : '') : '') + '</span><span class="small" style="line-height:1.5">' + status + '</span>' + bars + '</div>' +
      '<div class="small sub" style="padding:2px 6px;line-height:1.5">Совет: разделите норму на 5 частей и читайте понемногу после каждого намаза.</div>' +
      (sh.stop ? '<button class="btn block" style="background:var(--rose-soft);color:var(--rose)" data-a="readStop" data-v="yes">Точно завершить план?</button>' : '<button class="btn ghost block" data-a="readStop">Завершить план</button>') +
      '<button class="btn gold block" data-a="closeSheet">Готово</button>';
  }

  /* ===== тафсир ас-Саади внутри приложения =====
     Толкование (перевод Э. Кулиева) загружается по сурам из открытого набора spa5k/tafsir_api (ресурс 36 библиотеки QUL / Tarteel),
     закреплённого на одной версии, и сохраняется на устройстве. В репозитории приложения сам текст тафсира не хранится.
     saadi-index.js — только объём чтения по аятам: по нему аяты пересчитываются в страницы книги «Эксмо» и обратно. */
  const TF_REV = 'eb82bb6294efe30ad5c135c03b1864afaa70e855';
  const TF_SRC = ['https://raw.githubusercontent.com/spa5k/tafsir_api/' + TF_REV + '/tafsir/ru-tafseer-al-saddi/', 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@' + TF_REV + '/tafsir/ru-tafseer-al-saddi/'];
  const TF_CHUNK = 14000; // одна порция чтения — около 6 страниц книги
  let SAI = null;
  function sai() {
    if (SAI) return SAI;
    const idx = window.SAADI_INDEX;
    if (!idx || idx.length !== 114) return null;
    const st = [], cum = [0];
    idx.forEach((arr) => { st.push(cum.length - 1); arr.forEach((w) => cum.push(cum[cum.length - 1] + w)); });
    SAI = { st, cum, n: cum.length - 1, W: cum[cum.length - 1] };
    return SAI;
  }
  const gOf = (s, a) => sai().st[s - 1] + a - 1; // сквозной номер аята 0…6235
  function gAyah(g) { const st = sai().st; let lo = 0, hi = 113; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (st[m] <= g) lo = m; else hi = m - 1; } return [lo + 1, g - st[lo] + 1]; }
  const isSaadi = (R) => !!(R && R.book === 'saadi' && R.vols && sai());
  const gPage = (R, g) => sai().cum[g + 1] / sai().W * rTotal(R); // страниц книги «закрыто» после аята g
  function gUpTo(R, p) { // последний аят, целиком прочитанный к странице p (−1 — ещё ничего)
    const X = sai();
    if (p >= rTotal(R)) return X.n - 1;
    const lim = p / rTotal(R) * X.W + 1e-6; let lo = -1, hi = X.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (X.cum[m + 1] <= lim) lo = m; else hi = m - 1; }
    return lo;
  }
  function gReach(R, p) { // аят, дочитав до которого, вы «закроете» страницу p
    const X = sai(), lim = (p - 0.49) / rTotal(R) * X.W; let lo = 0, hi = X.n - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (X.cum[m + 1] >= lim) hi = m; else lo = m + 1; }
    return lo;
  }
  function readG(R) { // последний прочитанный аят по плану
    if (!isSaadi(R) || !R.pos) return -1;
    if (R.at != null && R.at >= 0 && R.at < sai().n && Math.round(gPage(R, R.at)) === R.pos) return R.at;
    return gUpTo(R, R.pos);
  }
  const ayName = (g) => { const x = gAyah(g); return D.SURAH_RU[x[0] - 1] + ' ' + x[1]; };
  function ayRange(a, b) {
    if (b <= a) return ayName(a);
    const x = gAyah(a), y = gAyah(b);
    return x[0] === y[0] ? D.SURAH_RU[x[0] - 1] + ' ' + x[1] + '–' + y[1] : ayName(a) + ' — ' + ayName(b);
  }
  function tfToday(st) { // аяты сегодняшней нормы: { from, to }; to = −1, если норма выполнена
    if (!st || !isSaadi(st.R) || st.done) return null;
    const R = st.R, from = Math.min(readG(R) + 1, sai().n - 1);
    if (st.before) return { from: 0, to: gReach(R, st.base) };
    return { from, to: st.left > 0 ? Math.max(from, gReach(R, st.posStart + st.norm)) : -1 };
  }
  let tfConfirm = null;
  function readTo(g, quiet) { // отметить «прочитал до аята g»; false — ждём подтверждения; quiet = 'auto' — засчитано само по ходу чтения
    const R = S.read, st = rState();
    if (!isSaadi(R) || !st) return true;
    if (st.before) { if (quiet !== 'auto') toast('План начнётся ' + fmtDate(R.start)); return false; }
    const cur = readG(R);
    if (quiet === 'auto') {
      if (g <= cur) return true;
      const np = clamp(Math.round(gPage(R, g)), 0, st.total);
      R.at = g; tfConfirm = null;
      if (np <= st.pos) { saveRead(); qPillRefresh(); return true; }
      readApply(np - st.pos, '', true);
      return true;
    }
    if (g === cur) { if (!quiet) toast('Вы остановились здесь'); return true; }
    const np = clamp(Math.round(gPage(R, g)), 0, st.total), jump = np - st.pos;
    if (g < cur || jump > Math.max(60, st.norm * 2)) {
      if (!(tfConfirm && tfConfirm.g === g && Date.now() - tfConfirm.t < 6000)) {
        tfConfirm = { g, t: Date.now() };
        haptic('notify', 'warning');
        toast(g < cur ? 'Нажмите ещё раз, чтобы вернуть отметку на ' + ayName(g) : 'Это сразу +' + jump + ' стр. к плану. Нажмите ещё раз, чтобы подтвердить');
        return false;
      }
    }
    tfConfirm = null;
    R.at = g;
    if (!jump) { saveRead(); haptic('select'); if (!quiet) toast('Отмечено: ' + ayName(g)); else render(); return true; }
    readApply(jump, quiet ? '' : 'Отмечено до ' + ayName(g) + (jump > 0 ? ' · +' + jump + ' стр.' : ''));
    return true;
  }
  /* загрузка и разбор текста суры */
  const tfMem = {}, tfOrder = [];
  function tfParse(arr, s) {
    const n = D.SURAH_AYAHS[s - 1], by = {};
    (Array.isArray(arr) ? arr : (arr && arr.ayahs) || []).forEach((x) => { if (x && x.ayah) by[+x.ayah] = String(x.text || '').trim(); });
    const groups = [], gi = new Array(n + 1).fill(0);
    for (let a = 1; a <= n;) {
      const t = by[a] || ''; let b = a;
      while (b < n && t && by[b + 1] === t) b++;
      for (let k = a; k <= b; k++) gi[k] = groups.length;
      groups.push({ f: a, t: b, text: t });
      a = b + 1;
    }
    return { groups, gi };
  }
  async function tfFetch(s) {
    if (tfMem[s]) return tfMem[s];
    const data = await cachedJson(TF_SRC.map((u) => u + s + '.json'), TF_SRC[0] + s + '.json', 25000, 'ibada-tafsir-v1');
    const tf = tfParse(data, s);
    if (!tf.groups.some((x) => x.text)) throw new Error('empty');
    tfMem[s] = tf; tfOrder.push(s);
    while (tfOrder.length > 4) delete tfMem[tfOrder.shift()];
    return tf;
  }
  const tfSize = (g) => g.text.length + 150 * (g.t - g.f + 1);
  function tfSpanFwd(tf, k) { const G = tf.groups; let acc = 0; for (; k < G.length - 1; k++) { acc += tfSize(G[k]); if (acc >= TF_CHUNK) break; } return Math.min(k, G.length - 1); }
  function tfSpanBack(tf, k) { const G = tf.groups; let acc = 0; for (; k > 0; k--) { acc += tfSize(G[k]); if (acc >= TF_CHUNK) break; } return Math.max(k, 0); }
  function tfInitWin(R) { const tf = R.tf, k0 = tf.gi[clamp(R.a || 1, 1, tf.gi.length - 1)] || 0; R.win = [k0, tfSpanFwd(tf, k0)]; }
  function tfExtend(R) {
    const G = R.tf.groups;
    if (R.win[1] >= G.length - 1) return;
    const k1 = tfSpanFwd(R.tf, R.win[1] + 1);
    let k0 = R.win[0], tot = 0;
    for (let k = k0; k <= k1; k++) tot += tfSize(G[k]);
    while (tot > 3 * TF_CHUNK && k0 < R.win[1]) { tot -= tfSize(G[k0]); k0++; } // держим на экране не больше ~3 порций
    R.win = [k0, k1];
  }
  function tfEnsure(R) {
    if (!R || R.tf === 'loading' || (R.tf && R.tf.groups)) return;
    R.tf = 'loading';
    tfFetch(R.s).then((tf) => {
      if (S.quran.reader !== R) return;
      R.tf = tf; tfInitWin(R); render(); readerScroll(R);
    }, () => { if (S.quran.reader !== R) return; R.tf = 'error'; render(); });
  }
  function readerScroll(R) { // прокрутить к нужному аяту, когда всё загружено
    if (!R || !R.go || R.loading || (R.mode === 'tf' && !(R.tf && R.tf.groups))) return;
    const el = document.getElementById('ay' + R.go); R.go = 0; rdJump = Date.now();
    if (el) el.scrollIntoView({ block: 'start' });
  }
  function keepAnchor(id, fn) { // перерисовать, не сдвигая то, что человек сейчас видит
    rdJump = Date.now();
    const sc = $('#scroll'), el = id ? document.getElementById(id) : null, y = el ? el.getBoundingClientRect().top : null;
    fn();
    const el2 = id ? document.getElementById(id) : null;
    if (y !== null && el2) sc.scrollTop += el2.getBoundingClientRect().top - y;
  }
  function tfParas(t) { // длинное толкование — на абзацы по ~500 знаков, по границам предложений
    const out = [], re = /[.!?…][»")]*\s+(?=[«"(А-ЯЁA-Z0-9—–-])/g; let last = 0, m;
    while ((m = re.exec(t))) { const end = m.index + m[0].length; if (end - last >= 480) { out.push(t.slice(last, end).trim()); last = end; } }
    if (last < t.length) out.push(t.slice(last).trim());
    return out.filter(Boolean);
  }
  function vTafsir(R) {
    const s = R.s, r = rd();
    if (R.tf === 'error') return '<div class="qpad"><div class="card pad" style="display:flex;flex-direction:column;gap:10px;margin-top:16px"><span style="font-weight:800">Не удалось загрузить тафсир</span><span class="small sub">Проверьте подключение к интернету. Сура, которую вы уже открывали, потом читается и без сети.</span><button class="btn gold sm" data-a="tfRetry">Попробовать снова</button><button class="btn ghost sm" data-a="qMode" data-v="tr">Читать перевод</button></div></div>';
    if (!R.tf || !R.tf.groups || !R.win) return '<div class="qload">Загружаю тафсир…</div>';
    const G = R.tf.groups, k0 = R.win[0], k1 = R.win[1], base = gOf(s, 1) - 1, out = [];
    const tp = tfPlan(), plan = tp && !tp.st.done ? tp : null, manual = !r.auto, cur = plan ? tp.cur : -1;
    const ne = plan && !plan.st.before ? gReach(plan.P, plan.st.posStart + plan.st.norm) : -1, normOk = !!(plan && !plan.st.before && plan.st.left === 0);
    const showRu = r.ru && !!R.ru, showAr = r.ar || !showRu, marks = S.set.qmarks || [];
    if (k0 > 0) out.push('<div class="qpad" style="margin-top:12px"><button class="btn ghost sm block" data-a="tfPrev">↑ Аяты ' + G[tfSpanBack(R.tf, k0 - 1)].f + '–' + G[k0 - 1].t + '</button></div>');
    else out.push(vSurahHead(s));
    out.push(qRuNote(R));
    for (let k = k0; k <= k1; k++) {
      const g = G[k], gEnd = base + g.t;
      let h = '<section class="qg" id="tfg' + k + '" data-k="' + k + '">';
      for (let a = g.f; a <= g.t; a++) h += qAyah(R, a, showAr, showRu, marks);
      if (g.text) h += '<div class="qtf"><div class="qtf-l">' + (g.t > g.f ? 'Толкование аятов ' + g.f + '–' + g.t : 'Толкование') + '</div>' + tfParas(tfTypo(g.text)).map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>';
      if (plan && manual && !plan.st.before) {
        const done = gEnd <= cur;
        h += '<div class="qtf-foot"><button class="tf-mark' + (done ? ' on' : '') + '" data-a="tfMark" data-v="' + s + ':' + g.t + '" data-nohap aria-pressed="' + done + '">' + (done ? I.check + 'Прочитано' : 'Прочитал до сюда') + '</button></div>';
      }
      out.push(h + '</section>');
      if (plan && manual && cur >= base + g.f && cur <= gEnd && cur < sai().n - 1) out.push('<div class="tf-line qpad">здесь вы остановились</div>');
      if (ne >= base + g.f && ne <= gEnd) out.push('<div class="qnorm' + (normOk ? ' done' : '') + '">' + I.check + '<span><b>' + (normOk ? 'Норма на сегодня выполнена' : 'Норма на сегодня — до сюда') + '</b><small>' + (normOk ? 'МашаАллах. Можно читать дальше — завтра будет меньше' : 'Можно остановиться здесь или читать дальше') + '</small></span></div>');
    }
    const last = G[k1], atEnd = k1 >= G.length - 1, unread = !!(plan && !plan.st.before && base + last.t > cur), btns = [];
    if (!atEnd) btns.push(manual && unread ? '<button class="btn gold block" data-a="tfNext" data-nohap>Прочитал до аята ' + last.t + ' — дальше</button><button class="btn ghost block" data-a="tfMore">Дальше без отметки</button>' : '<button class="btn ghost block" data-a="tfMore">Читать дальше</button>');
    else if (manual && unread) btns.push('<button class="btn gold block" data-a="tfNext" data-nohap>' + (s < 114 ? 'Прочитал суру — к следующей' : 'Прочитал до конца') + '</button>');
    if (btns.length) out.push('<div class="qpad col" style="gap:8px;margin-top:14px">' + btns.join('') + '</div>');
    if (atEnd) out.push(vQNext(R));
    if (!S.read) out.push('<div class="qpad" style="margin-top:12px"><button class="card pad tf-cont" data-a="sheet" data-v="read"><span class="rd-ico">' + READ_ICON + '</span><span class="col grow" style="gap:3px"><span style="font-size:15px;font-weight:800">Читать по плану</span><span class="small sub">Поведёт по аятам и посчитает страницы</span></span>' + I.chev + '</button></div>');
    out.push('<div class="small sub tf-src qpad">Тафсир ас-Саади «Тайсир аль-Карим ар-Рахман», перевод Э. Кулиева. Текст загружается из открытой библиотеки QUL (Tarteel) и сохраняется на телефоне.</div>');
    return out.join('');
  }

  /* ===== цели по Корану и заучивание наизусть (v13) =====
     Цель считается сурами: «прочитать» (на арабском, в переводе или с тафсиром) или «выучить наизусть». Целей может быть несколько сразу.
     Отмечать суры можно в читалке (в конце суры) и вручную — например, когда читаете по бумажному мусхафу.
     Срок необязателен. Если он есть, план распределяется по объёму сур (числу букв), а не поровну по сурам: аль-Бакара больше ан-Нас.
     Выученные суры возвращаются на повторение через растущие промежутки (1, 3, 7, 14, 30, 60 дней); если были ошибки — снова завтра.
     Данные — ключи qg (цели) и hz (суры наизусть) в облаке Telegram. В таблицу и бота пока не передаются. */
  // объём каждой суры: число арабских букв / 10 (посчитано по тексту мусхафа в папке quran/)
  const QW = [14,2590,1475,1608,1203,1256,1424,535,1094,751,772,720,349,349,283,771,656,649,387,533,498,524,440,566,383,556,474,586,425,343,213,154,567,354,318,302,382,302,478,504,333,347,355,145,205,263,239,248,151,149,152,130,142,146,166,172,250,201,193,154,95,76,79,107,118,107,133,126,111,95,95,110,85,103,67,108,82,78,77,55,43,33,75,44,46,25,30,38,58,34,25,31,16,10,16,29,11,40,16,16,16,13,7,14,10,8,11,4,10,8,8,5,7,8];
  const QW_PAGE = 54; // столько единиц объёма в одной странице мусхафа (≈ 540 букв)
  const HZ_INT = [1, 3, 7, 14, 30, 60];
  const QG_MODE = { ar: 'на арабском', tr: 'в переводе', tf: 'с тафсиром' };
  const QG_MAX = 12;
  const diffDays = (a, b) => Math.round((dateOfKey(b) - dateOfKey(a)) / 864e5);
  const fmtDateY = (k) => fmtDate(k) + (k.slice(0, 4) !== todayKey().slice(0, 4) ? ' ' + k.slice(0, 4) : '');
  const surahsLabel = (n) => n + ' ' + plural(n, 'сура', 'суры', 'сур');
  const ofSurahs = (n) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'суры' : 'сур'); // «3 из 37 сур», «1 из 1 суры»
  const qgList = () => (S.qg && S.qg.g) || [];
  // поиск суры без учёта дефисов, пробелов и «йа/я»: «ясин» находит «Йа Син», «мульк» — «Аль-Мульк»
  const sNorm = (x) => String(x || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9]/g, '').replace(/йа/g, 'я').replace(/йу/g, 'ю');
  const qgById = (id) => qgList().find((g) => g.id === id);
  const qgNewId = () => { let id; do { id = 'g' + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 4); } while (qgById(id)); return id; };
  const qgShown = () => qgList().filter((g) => !g.fin || g.fin === todayKey());
  const qgOld = () => qgList().filter((g) => g.fin && g.fin !== todayKey());
  const qgMode = (g) => (g.m === 'tf' && !sai() ? 'tr' : g.m || 'ar');
  const hzOf = (s) => (S.hz && S.hz.s[s]) || [0, 0, 0, ''];
  const qgDone = (g, s) => (g.k === 'hifz' ? hzOf(s)[0] === 2 : bitHas(g.d, s));
  function bitHas(h, s) { const i = s - 1, c = parseInt((h || '').charAt(i >> 2) || '0', 16); return !!(c & (1 << (i & 3))); }
  function bitPut(h, s, on) {
    h = (h || '').padEnd(29, '0');
    const i = s - 1, j = i >> 2, c = parseInt(h.charAt(j), 16) || 0, n = on ? c | (1 << (i & 3)) : c & ~(1 << (i & 3));
    return h.slice(0, j) + n.toString(16) + h.slice(j + 1);
  }
  function saveQg() {
    S.qg.u = nowSec();
    // в облаке Telegram на ключ — до 4 096 знаков: если не помещается, убираем самые старые выполненные цели
    while (JSON.stringify(S.qg).length > 3900) {
      const i = S.qg.g.findIndex((g) => g.fin);
      if (i < 0) break;
      S.qg.g.splice(i, 1);
    }
    dirty.qg = true; dataVer++; schedule();
  }
  function saveHz() { S.hz.u = nowSec(); dirty.hz = true; dataVer++; schedule(); }
  function qgSurahs(g) {
    const sc = g.sc || 'all'; let out = [];
    if (sc === 'all') for (let s = 1; s <= 114; s++) out.push(s);
    else if (sc.slice(0, 2) === 'r:') { const p = sc.slice(2).split('-'), a = clamp(+p[0] || 1, 1, 114), b = clamp(+p[1] || 114, a, 114); for (let s = a; s <= b; s++) out.push(s); }
    else out = Array.from(new Set(sc.slice(2).split(',').map(Number).filter((s) => s >= 1 && s <= 114))).sort((x, y) => x - y);
    if (g.rev) out.reverse();
    return out;
  }
  function qgScopeLabel(g) {
    const sc = g.sc || 'all';
    if (sc === 'all') return 'весь Коран';
    if (sc === 'r:78-114') return 'джуз Амма';
    const L = qgSurahs({ sc });
    if (L.length === 1) return D.SURAH_RU[L[0] - 1];
    if (sc.slice(0, 2) === 'r:') return 'суры ' + L[0] + '–' + L[L.length - 1];
    if (L.length <= 3) return L.map((s) => D.SURAH_RU[s - 1]).join(', ');
    return surahsLabel(L.length);
  }
  function qgTitle(g) {
    if (g.t) return g.t;
    if (g.k === 'hifz') return 'Наизусть: ' + qgScopeLabel(g);
    if ((g.sc || 'all') === 'all') return { ar: 'Хатм Корана', tr: 'Весь Коран в переводе', tf: 'Весь Коран с тафсиром' }[g.m] || 'Хатм Корана';
    return 'Прочитать: ' + qgScopeLabel(g);
  }
  function qgStat(g) {
    const list = qgSurahs(g), t = todayKey();
    let wAll = 0, wDone = 0, n = 0, next = 0, learn = 0;
    list.forEach((s) => {
      const w = QW[s - 1]; wAll += w;
      if (qgDone(g, s)) { wDone += w; n++; return; }
      if (g.k === 'hifz') { const h = hzOf(s); if (h[0] === 1) { wDone += w * clamp(h[1] / D.SURAH_AYAHS[s - 1], 0, 0.99); if (!learn) learn = s; } }
      if (!next) next = s;
    });
    const st = { list, total: list.length, n, wAll, wDone, frac: wAll ? wDone / wAll : 0, next, learn, done: list.length > 0 && n === list.length };
    if (g.dl && !st.done) {
      // план идёт от ps (начало плана или день смены срока) и делит только то, что оставалось на тот день (b)
      const ps = g.ps || g.st, b = Math.min(g.b || 0, wAll);
      const days = Math.max(1, diffDays(ps, g.dl) + 1), el = clamp(diffDays(ps, t) + 1, 0, days);
      st.days = days; st.di = el; st.over = t > g.dl; st.left = Math.max(1, diffDays(t, g.dl) + 1);
      st.target = b + (wAll - b) * el / days; st.prev = b + (wAll - b) * Math.max(0, el - 1) / days;
      let cum = 0; st.plan = list[list.length - 1];
      for (const s of list) { cum += QW[s - 1]; if (cum >= st.target - 0.5) { st.plan = s; break; } }
      st.ok = wDone >= st.target - 0.5;
      st.ahead = wDone - st.target;
      if (g.k === 'hifz') {
        let ay = 0; list.forEach((s) => { const h = hzOf(s); if (h[0] !== 2) ay += D.SURAH_AYAHS[s - 1] - (h[0] === 1 ? h[1] : 0); });
        st.ayDay = Math.max(1, Math.ceil(ay / st.left));
      } else st.pgDay = (wAll - wDone) / st.left / QW_PAGE;
    }
    return st;
  }
  const pagesApprox = (w) => { const p = w / QW_PAGE; return p < 0.75 ? 'меньше страницы' : '≈ ' + Math.max(1, Math.round(p)) + ' стр.'; };
  const pgDayLabel = (p) => '≈ ' + (p < 3 ? String(Math.max(0.1, Math.round(p * 10) / 10)).replace('.', ',') : Math.round(p)) + ' стр. в день';
  function qgPlanLine(g, st) {
    if (!st.days) return '';
    const name = '«' + D.SURAH_RU[st.plan - 1] + '»';
    if (st.over) return 'Срок прошёл ' + fmtDateY(g.dl) + '. Можно продлить его — главное продолжать.';
    if (st.ahead > (st.target - st.prev)) return 'Вы опережаете план. МашаАллах — можно идти в своём темпе.';
    if (st.ok) return 'Сегодня вы по плану.';
    if (st.wDone >= st.prev - 0.5) return 'Сегодня по плану — ' + (g.k === 'hifz' ? 'выучить до ' : 'дочитать до ') + name + ' включительно.';
    return 'Чтобы успеть к ' + fmtDateY(g.dl) + ', ' + (g.k === 'hifz' ? 'нужно ' + st.ayDay + ' ' + plural(st.ayDay, 'аят', 'аята', 'аятов') + ' в день' : 'нужно ' + pgDayLabel(st.pgDay)) + '. Это нормально — главное продолжать.';
  }
  function qgCheckFin(g) {
    const st = qgStat(g);
    if (st.done && !g.fin) { g.fin = todayKey(); return 1; }
    if (!st.done && g.fin) g.fin = '';
    return 0;
  }
  function qgFinished(n) { if (!n) return; haptic('notify', 'success'); toast(n > 1 ? 'Цели выполнены — МашаАллах!' : 'Цель выполнена — МашаАллах! Пусть Аллах примет'); }
  /* наизусть: [состояние 0 — не начата, 1 — учу, 2 — выучена; выучено аятов; ступень повторения; день последнего повторения] */
  const hzNext = (h) => (h[3] ? addDays(h[3], HZ_INT[clamp(h[2] || 0, 0, HZ_INT.length - 1)]) : todayKey());
  function hzDue() {
    const t = todayKey(), out = [];
    Object.keys((S.hz && S.hz.s) || {}).forEach((k) => { const h = S.hz.s[k]; if (h[0] === 2 && hzNext(h) <= t) out.push(+k); });
    return out.sort((a, b) => (hzNext(hzOf(a)) < hzNext(hzOf(b)) ? -1 : hzNext(hzOf(a)) > hzNext(hzOf(b)) ? 1 : a - b));
  }
  const hzRevToday = () => (S.hz && S.hz.rv && S.hz.rv.k === todayKey() ? S.hz.rv.n : 0);
  function hzPut(s, h) {
    const was = hzOf(s)[0];
    if (!h || !h[0]) delete S.hz.s[s]; else S.hz.s[s] = h;
    saveHz();
    let fin = 0, ch = false;
    qgList().forEach((g) => { if (g.k !== 'hifz') return; const f = g.fin; fin += qgCheckFin(g); if (f !== g.fin) ch = true; });
    if (ch) saveQg();
    if (h && h[0] === 2 && was !== 2 && !fin) { haptic('notify', 'success'); toast('Сура выучена — МашаАллах! Повторение — завтра'); }
    qgFinished(fin);
  }
  const hzOkIn = (h) => { const d = HZ_INT[Math.min(HZ_INT.length - 1, (h[2] || 0) + 1)]; return '«Помню» — снова через ' + d + ' ' + plural(d, 'день', 'дня', 'дней'); };
  function hzNames(list, max) { const n = list.slice(0, max || 2).map((s) => D.SURAH_RU[s - 1]).join(', '); return list.length > (max || 2) ? n + ' и ещё ' + (list.length - (max || 2)) : n; }

  /* ----- раздел «Мои цели» во вкладке «Коран» ----- */
  function vQGoals() {
    const shown = qgShown(), old = qgOld(), due = hzDue();
    if (!shown.length && !old.length && !due.length) {
      return '';
    }
    const rows = [];
    if (due.length) rows.push('<button class="li" data-a="sheet" data-v="hzRev"><span class="qg-ic rev">' + HZ_ICON + '</span><span class="li-c"><span class="li-t">Повторить наизусть</span><span class="li-m">' + surahsLabel(due.length) + ': ' + hzNames(due) + '</span></span>' + I.chev + '</button>');
    shown.forEach((g) => {
      const st = qgStat(g), fin = !!g.fin;
      let m;
      if (fin) m = 'Выполнена сегодня · ' + surahsLabel(st.total);
      else if (g.k === 'hifz') { const h = st.learn ? hzOf(st.learn) : null; m = 'Выучено ' + st.n + ' из ' + st.total + (h ? ' · учу ' + D.SURAH_RU[st.learn - 1] + ', ' + h[1] + ' из ' + D.SURAH_AYAHS[st.learn - 1] : st.next ? ' · дальше ' + D.SURAH_RU[st.next - 1] : ''); }
      else m = st.n + ' из ' + ofSurahs(st.total) + (st.next ? ' · дальше ' + D.SURAH_RU[st.next - 1] : '');
      if (!fin && g.dl) m += ' · до ' + fmtDateY(g.dl);
      rows.push('<button class="li" data-a="sheet" data-v="qg:' + g.id + '">' + ringSvg(44, fin ? 1 : st.frac, fin, fin ? I.check : '') + '<span class="li-c"><span class="li-t">' + esc(qgTitle(g)) + '</span><span class="li-m">' + m + '</span></span>' + I.chev + '</button>');
    });
    if (old.length) rows.push('<button class="li" data-a="sheet" data-v="qgDone"><span class="qg-ic done">' + I.check + '</span><span class="li-c"><span class="li-t">Выполненные цели</span></span><span class="li-val num">' + old.length + '</span>' + I.chev + '</button>');
    return '<section class="sec" aria-label="Мои цели"><div class="sec-h ctr"><h2 class="h2">Мои цели</h2>' + (qgList().filter((g) => !g.fin).length < QG_MAX ? '<button class="sec-a" data-a="sheet" data-v="qgNew">' + I.plus + 'Новая</button>' : '') + '</div><div class="card list">' + rows.join('') + '</div></section>';
  }
  const QG_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/></svg>';
  const HZ_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.2h3.2"/><path d="M12 8.5V12l2.5 1.6"/></svg>';

  /* ----- новая цель ----- */
  function qgDraft(sh) {
    const k = sh.k || 'read', sc = sh.sc || 'all';
    let scope = 'all';
    if (sc === 'amma') scope = 'r:78-114';
    else if (sc === 'range') { let a = clamp(+sh.from || 1, 1, 114), b = clamp(+sh.to || 114, 1, 114); if (a > b) { const x = a; a = b; b = x; } scope = a === 1 && b === 114 ? 'all' : 'r:' + a + '-' + b; }
    else if (sc === 'pick') scope = 'l:' + (sh.pick || []).slice().sort((x, y) => x - y).join(',');
    const t = todayKey();
    let dl = '';
    if (sh.dl === 'days') dl = addDays(t, (+sh.days || 90) - 1);
    else if (sh.dl === 'date' && /^\d{8}$/.test(sh.date || '') && sh.date > t) dl = sh.date;
    const rev = k === 'hifz' ? (sh.rev == null ? sc === 'amma' : !!sh.rev) : false;
    return { k, m: k === 'read' ? (sh.m || 'ar') : '', sc: scope, rev: rev ? 1 : 0, st: t, dl, d: '', fin: '', t: (sh.t || '').trim().slice(0, 50) };
  }
  function vQgDl(sh) {
    const dl = sh.dl || 'none', days = +sh.days || 90, t = todayKey();
    return '<div class="sh-sec">Срок</div><div class="seg mini" role="group" aria-label="Срок">' + [['none', 'Без срока'], ['days', 'За N дней'], ['date', 'До даты']].map((x) => '<button class="' + (dl === x[0] ? 'on' : '') + '" data-a="qgSet" data-v="dl:' + x[0] + '" aria-pressed="' + (dl === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' +
      (dl === 'days' ? '<div class="qg-chips" role="group" aria-label="Сколько дней">' + [[30, '30 дней'], [60, '60 дней'], [90, '90 дней'], [180, 'полгода'], [365, 'год']].map((x) => '<button class="qg-chip' + (days === x[0] ? ' on' : '') + '" data-a="qgSet" data-v="days:' + x[0] + '" aria-pressed="' + (days === x[0]) + '">' + x[1] + '</button>').join('') + '</div>' : '') +
      (dl === 'date' ? '<label class="search"><span class="sr">Дата окончания</span><input type="date" data-in="qgDate" min="' + addDays(t, 1).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') + '" value="' + (sh.date ? sh.date.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : '') + '"></label>' : '');
  }
  function vQgNew(sh, head, opt) {
    const k = sh.k || 'read', sc = sh.sc || 'all', m = sh.m || 'ar', g = qgDraft(sh), st = qgStat(g), t = todayKey();
    const out = [head('Новая цель', 'Цель считается сурами. Можно поставить несколько целей сразу')];
    out.push('<div class="seg" role="group" aria-label="Что сделать"><button class="' + (k === 'read' ? 'on' : '') + '" data-a="qgSet" data-v="k:read" aria-pressed="' + (k === 'read') + '">Прочитать</button><button class="' + (k === 'hifz' ? 'on' : '') + '" data-a="qgSet" data-v="k:hifz" aria-pressed="' + (k === 'hifz') + '">Выучить наизусть</button></div>');
    if (k === 'read') out.push('<div class="sh-sec">Как читать</div><div class="seg mini" role="group" aria-label="Как читать">' + [['ar', 'Арабский'], ['tr', 'Перевод'], ['tf', 'Тафсир']].filter((x) => x[0] !== 'tf' || sai()).map((x) => '<button class="' + (m === x[0] ? 'on' : '') + '" data-a="qgSet" data-v="m:' + x[0] + '" aria-pressed="' + (m === x[0]) + '">' + x[1] + '</button>').join('') + '</div>');
    out.push('<div class="sh-sec">Какие суры</div>');
    out.push(opt('qgSet', 'sc:all', sc === 'all', 'Весь Коран', '114 сур · 604 страницы'));
    out.push(opt('qgSet', 'sc:amma', sc === 'amma', 'Джуз Амма', 'Суры 78–114 · 37 сур, короткие — с них обычно начинают'));
    out.push(opt('qgSet', 'sc:range', sc === 'range', 'Подряд: с суры по суру', 'Например, первые пять сур или весь второй джуз'));
    if (sc === 'range') {
      const sel = (key, val) => '<select data-in="' + key + '" aria-label="' + (key === 'qgFrom' ? 'С суры' : 'По суру') + '">' + D.SURAH_RU.map((ru, i) => '<option value="' + (i + 1) + '"' + (val === i + 1 ? ' selected' : '') + '>' + (i + 1) + '. ' + ru + '</option>').join('') + '</select>';
      out.push('<div class="qg-range"><label><span>с</span>' + sel('qgFrom', clamp(+sh.from || 1, 1, 114)) + '</label><label><span>по</span>' + sel('qgTo', clamp(+sh.to || 114, 1, 114)) + '</label></div>');
    }
    out.push(opt('qgSet', 'sc:pick', sc === 'pick', 'Выбрать суры', (sh.pick || []).length ? 'Выбрано: ' + hzNames((sh.pick || []).slice().sort((a, b) => a - b), 3) : 'Например, Йа Син, Аль-Мульк и Аль-Кахф'));
    if (sc === 'pick') {
      const f = sNorm(sh.q), pick = sh.pick || [];
      const rows = D.SURAH_RU.map((ru, i) => {
        const s = i + 1;
        if (f && String(s) !== f && sNorm(ru).indexOf(f) < 0) return '';
        const on = pick.indexOf(s) >= 0;
        return '<button class="li qg-s" data-a="qgPick" data-v="' + s + '" aria-pressed="' + on + '"><span class="qg-n num">' + s + '</span><span class="li-c"><span class="li-t">' + ru + '</span><span class="li-m">' + ayahsLabel(D.SURAH_AYAHS[i]) + ' · ' + pagesLabel(s) + '</span></span><span class="ck2' + (on ? ' st-done' : '') + '">' + (on ? I.st.done : '') + '</span></button>';
      }).join('');
      out.push('<label class="search">' + I.search + '<span class="sr">Найти суру</span><input type="search" data-in="qgPickQ" placeholder="Найти суру" value="' + esc(sh.q || '') + '" autocomplete="off"></label>');
      out.push('<div class="card list qg-pick">' + (rows || '<div class="li"><span class="li-m">Ничего не нашлось</span></div>') + '</div>');
    }
    if (k === 'hifz') {
      const rev = !!g.rev;
      out.push('<div class="x-row qg-x"><span class="col grow"><span style="font-size:15px;font-weight:700">Учить с конца</span><span class="small sub">От ан-Нас к началу — сначала короткие суры</span></span><button class="switch" role="switch" aria-checked="' + rev + '" aria-label="Учить с конца" data-a="qgSet" data-v="rev:' + (rev ? 0 : 1) + '"><i></i></button></div>');
    }
    out.push(vQgDl(sh));
    const pre = k === 'hifz' ? st.list.filter((s) => hzOf(s)[0] === 2).length : 0;
    const big = st.total ? surahsLabel(st.total) : 'Выберите суры';
    const line = !st.total ? 'Отметьте хотя бы одну суру' : sh.dl === 'date' && !g.dl ? pagesApprox(st.wAll) + ' · выберите дату окончания' : pagesApprox(st.wAll) + (g.dl ? ' · до ' + fmtDateY(g.dl) + ' · ' + (k === 'hifz' ? '≈ ' + st.ayDay + ' ' + plural(st.ayDay, 'аят', 'аята', 'аятов') + ' в день' : pgDayLabel(st.pgDay)) : ' · без срока, в своём темпе');
    out.push('<div class="card pad qg-sum"><span class="qg-big num">' + big + '</span><span class="small sub">' + line + '</span>' + (pre ? '<span class="small" style="color:var(--emerald-text);font-weight:700">' + surahsLabel(pre) + ' вы уже знаете — они засчитаются сразу</span>' : '') + '</div>');
    out.push('<label class="search"><span class="sr">Название цели</span><input data-in="qgTitle" maxlength="50" placeholder="Название: ' + esc(qgTitle(Object.assign({}, g, { t: '' }))) + '" value="' + esc(sh.t || '') + '"></label>');
    out.push('<button class="btn gold block" data-a="qgCreate"' + (st.total ? '' : ' disabled') + '>Поставить цель с намерением</button><button class="btn ghost block" data-a="closeSheet">Не сейчас</button>');
    return out.join('');
  }

  /* ----- шторка цели ----- */
  function vQgSheet(sh, head, opt) {
    const g = qgById(sh.id);
    if (!g) return head('Цель удалена', '') + '<button class="btn gold block" data-a="closeSheet">Готово</button>';
    const st = qgStat(g), hz = g.k === 'hifz', out = [];
    out.push(head(esc(qgTitle(g)), (hz ? 'наизусть' : 'чтение ' + QG_MODE[qgMode(g)]) + ' · ' + qgScopeLabel(g) + (g.dl ? ' · до ' + fmtDateY(g.dl) : '') + ' · с ' + fmtDateY(g.st)));
    const plan = qgPlanLine(g, st);
    out.push('<div class="card pad qg-sum">' +
      '<div class="between" style="align-items:flex-end"><span class="qg-big num' + (st.done ? ' ok' : '') + '">' + (st.done ? 'Цель выполнена' : (hz ? 'Выучено ' : '') + st.n + ' из ' + ofSurahs(st.total)) + '</span><span class="small num" style="font-weight:800">' + Math.floor(st.frac * 100) + '%</span></div>' +
      '<span class="bar" style="height:8px"><span style="width:' + (st.frac * 100).toFixed(1) + '%' + (st.done ? ';background:var(--emerald)' : '') + '"></span></span>' +
      '<span class="small sub">' + (st.done ? (g.fin ? fmtDateY(g.fin) + ' · ' : '') + surahsLabel(st.total) + ' · ' + pagesApprox(st.wAll) + '. Пусть Аллах примет и сделает Коран свидетелем за вас.' : 'Процент — по объёму: длинные суры весят больше коротких · осталось ' + pagesApprox(st.wAll - st.wDone)) + '</span>' +
      (plan && !st.done ? '<span class="small" style="font-weight:700;line-height:1.45">' + plan + '</span>' : '') + '</div>');
    if (st.done) {
      out.push(hz ? '<button class="btn ghost block" data-a="sheet" data-v="hzRev">' + HZ_ICON + 'Повторение наизусть</button>' : '<button class="btn gold block" data-a="qgAgain" data-v="' + g.id + '">Начать заново</button>');
    } else if (hz) {
      const learning = st.list.filter((s) => hzOf(s)[0] === 1), due = hzDue().filter((s) => st.list.indexOf(s) >= 0);
      if (learning.length) out.push('<div class="sh-sec">Сейчас учу</div><div class="card list">' + learning.map((s) => hzRow(s, g.id)).join('') + '</div>');
      else if (st.next) out.push('<button class="btn gold block" data-a="hzStart" data-v="' + st.next + ':' + g.id + '">' + HZ_ICON + 'Начать учить «' + D.SURAH_RU[st.next - 1] + '»</button>');
      if (due.length) out.push('<button class="btn ghost block" data-a="sheet" data-v="hzRev">' + HZ_ICON + 'Повторить сегодня: ' + surahsLabel(due.length) + '</button>');
    } else if (st.next) {
      out.push('<button class="btn gold block" data-a="qgOpen" data-v="' + g.id + '">' + READ_ICON + 'Читать «' + D.SURAH_RU[st.next - 1] + '»</button>');
      out.push('<span class="small sub" style="padding:0 6px;line-height:1.5">В приложении в конце суры нажмите «Сура прочитана». Читаете по бумажному мусхафу — отмечайте суры ниже.</span>');
      if (st.total > 3) {
        out.push('<label class="qg-upto"><span>Прочитал по мусхафу до суры</span><select data-in="qgUpTo" data-g="' + g.id + '" aria-label="Отметить прочитанными все суры до выбранной"><option value="">выбрать…</option>' + st.list.map((s) => '<option value="' + s + '">' + s + '. ' + D.SURAH_RU[s - 1] + '</option>').join('') + '</select></label>');
      }
    }
    out.push('<div class="sh-sec">' + (hz ? 'Суры цели' : 'Суры') + ' · ' + st.n + ' из ' + ofSurahs(st.total) + '</div>');
    out.push('<div class="card list">' + st.list.map((s) => hz ? hzRow(s, g.id) : '<button class="li qg-s" data-a="qgTog" data-v="' + g.id + ':' + s + '" aria-pressed="' + bitHas(g.d, s) + '"><span class="qg-n num">' + s + '</span><span class="li-c"><span class="li-t">' + D.SURAH_RU[s - 1] + '</span><span class="li-m">' + ayahsLabel(D.SURAH_AYAHS[s - 1]) + ' · ' + pagesLabel(s) + '</span></span><span class="ck2' + (bitHas(g.d, s) ? ' st-done' : '') + '">' + (bitHas(g.d, s) ? I.st.done : '') + '</span></button>').join('') + '</div>');
    if (sh.edit) {
      out.push(vQgDl(sh) + '<button class="btn gold block" data-a="qgSaveDl" data-v="' + g.id + '">Сохранить срок</button>');
    } else if (!st.done) out.push('<button class="btn ghost block" data-a="qgEdit" data-v="' + g.id + '">' + (g.dl ? 'Изменить срок' : 'Поставить срок') + '</button>');
    out.push(sh.del ? '<button class="btn block" style="background:var(--rose-soft);color:var(--rose)" data-a="qgDel" data-v="' + g.id + '">Точно удалить цель?' + (hz ? ' Выученные суры останутся' : '') + '</button>' : '<button class="btn quiet block" data-a="qgDel" data-v="' + g.id + '">Удалить цель</button>');
    out.push('<button class="btn gold block" data-a="closeSheet">Готово</button>');
    return out.join('');
  }
  function hzRow(s, gid) {
    const h = hzOf(s), n = D.SURAH_AYAHS[s - 1];
    const right = h[0] === 2 ? '<span class="ck2 st-done">' + I.st.done + '</span>' : h[0] === 1 ? '<span class="li-v"><b class="num">' + h[1] + ' из ' + n + '</b><i><s style="width:' + Math.round(h[1] / n * 100) + '%"></s></i></span>' : '<span class="ck2"></span>';
    const m = h[0] === 2 ? 'выучена · повторение ' + (hzNext(h) <= todayKey() ? 'сегодня' : fmtDate(hzNext(h))) : h[0] === 1 ? 'учу сейчас · ' + ayahsLabel(n) : ayahsLabel(n) + ' · ' + pagesLabel(s);
    return '<button class="li qg-s" data-a="sheet" data-v="hzS:' + s + (gid ? '@' + gid : '') + '"><span class="qg-n num">' + s + '</span><span class="li-c"><span class="li-t">' + D.SURAH_RU[s - 1] + '</span><span class="li-m">' + m + '</span></span>' + right + '</button>';
  }

  /* ----- шторка суры наизусть ----- */
  function vHzSheet(sh, head, opt) {
    const p = String(sh.id || '').split('@'), s = clamp(+p[0] || 1, 1, 114), gid = p[1] || '', h = hzOf(s), n = D.SURAH_AYAHS[s - 1], t = todayKey();
    const out = [head(s + '. ' + D.SURAH_RU[s - 1], 'наизусть · ' + ayahsLabel(n) + ' · ' + pagesLabel(s))];
    out.push(opt('hzSet', s + ':0', h[0] === 0, 'Не начата', ''));
    out.push(opt('hzSet', s + ':1', h[0] === 1, 'Учу сейчас', 'Отмечайте, сколько аятов уже выучили'));
    out.push(opt('hzSet', s + ':2', h[0] === 2, 'Выучена', 'Сура вернётся на повторение через 1, 3, 7, 14, 30 и 60 дней'));
    if (h[0] === 1) {
      out.push('<div class="card pad qg-sum"><span class="small sub" style="font-weight:700">Выучено аятов</span><span class="qg-big num">' + h[1] + ' из ' + n + '</span><span class="bar" style="height:8px"><span style="width:' + (h[1] / n * 100).toFixed(1) + '%"></span></span>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' + [[1, '+1 аят'], [5, '+5']].filter((x) => x[0] === 1 || n >= 10).map((x) => '<button class="btn gold grow" data-a="hzStep" data-v="' + s + ':' + x[0] + '">' + x[1] + '</button>').join('') + '<button class="btn ghost" data-a="hzStep" data-v="' + s + ':-1" aria-label="Минус один аят">−1</button></div>' +
        '<span class="small sub" style="line-height:1.45">Когда выучите последний аят, сура перейдёт в «Выученные».</span></div>');
    }
    if (h[0] === 2) {
      const nx = hzNext(h), due = nx <= t;
      out.push('<div class="card pad qg-sum"><span class="small sub" style="font-weight:700">Повторение</span><span class="qg-big">' + (due ? 'Сегодня' : fmtDateY(nx)) + '</span><span class="small sub">' + (h[3] ? 'последний раз ' + (h[3] === t ? 'сегодня' : fmtDateY(h[3])) + ' · ' : '') + hzOkIn(h) + '</span>' +
        '<div class="row" style="gap:8px"><button class="btn gold grow" data-a="hzRev" data-v="' + s + ':ok">Повторил — помню</button><button class="btn ghost grow" data-a="hzRev" data-v="' + s + ':err">Есть ошибки</button></div></div>');
    }
    out.push('<button class="btn ghost block" data-a="qRd" data-v="' + s + ':' + (h[0] === 1 ? clamp(h[1] + 1, 1, n) : 1) + ':ar">' + READ_ICON + 'Открыть суру в мусхафе</button>');
    const inG = qgList().filter((g) => g.k === 'hifz' && !g.fin && qgSurahs(g).indexOf(s) >= 0);
    if (inG.length) out.push('<span class="small sub" style="padding:0 6px">В цели: ' + inG.map((g) => '«' + esc(qgTitle(g)) + '»').join(', ') + '</span>');
    out.push(gid && qgById(gid) ? '<button class="btn ghost block" data-a="sheet" data-v="qg:' + gid + '">К цели</button>' : '<button class="btn ghost block" data-a="closeSheet">Готово</button>');
    return out.join('');
  }
  function vHzRev(sh, head) {
    const due = hzDue(), rv = hzRevToday(), out = [head('Повторение наизусть', 'Выученное нужно повторять, чтобы оно не забылось')];
    if (!due.length) {
      const all = Object.keys(S.hz.s).map(Number).filter((s) => hzOf(s)[0] === 2).sort((a, b) => (hzNext(hzOf(a)) < hzNext(hzOf(b)) ? -1 : 1));
      out.push('<div class="card pad qg-sum"><span class="qg-big ok">' + (rv ? 'На сегодня всё' : 'Пока нечего повторять') + '</span><span class="small sub">' + (rv ? 'Повторено сегодня: ' + surahsLabel(rv) + '. ' : '') + (all.length ? 'Следующее: ' + D.SURAH_RU[all[0] - 1] + ' — ' + fmtDateY(hzNext(hzOf(all[0]))) : 'Когда отметите суру выученной, она появится здесь на следующий день') + '</span></div>');
    } else {
      if (rv) out.push('<span class="small sub" style="padding:0 6px">Повторено сегодня: ' + surahsLabel(rv) + '</span>');
      out.push('<div class="card list">' + due.map((s) => {
        const h = hzOf(s);
        return '<div class="li col-li hz-rv"><div class="row" style="gap:12px;align-items:center"><span class="qg-n num">' + s + '</span><span class="li-c"><span class="li-t">' + D.SURAH_RU[s - 1] + '</span><span class="li-m">' + ayahsLabel(D.SURAH_AYAHS[s - 1]) + ' · ' + hzOkIn(h) + (hzNext(h) < todayKey() ? ' · ждёт с ' + fmtDate(hzNext(h)) : '') + '</span></span><button class="qg-open" data-a="qRd" data-v="' + s + ':1:ar" aria-label="Открыть суру ' + D.SURAH_RU[s - 1] + '">' + READ_ICON + '</button></div>' +
          '<div class="row" style="gap:8px"><button class="btn gold sm grow" data-a="hzRev" data-v="' + s + ':ok">Помню</button><button class="btn ghost sm grow" data-a="hzRev" data-v="' + s + ':err">Есть ошибки</button></div></div>';
      }).join('') + '</div>');
    }
    out.push('<span class="small sub" style="padding:2px 6px;line-height:1.5">«Помню» — следующий раз позже: через 1, 3, 7, 14, 30, затем 60 дней. «Есть ошибки» — сура вернётся завтра.</span>');
    out.push('<button class="btn gold block" data-a="closeSheet">Готово</button>');
    return out.join('');
  }
  function vQgDoneSheet(sh, head) {
    const old = qgOld().slice().sort((a, b) => (a.fin < b.fin ? 1 : -1));
    return head('Выполненные цели', 'Пусть Аллах примет') + (old.length ? '<div class="card list">' + old.map((g) => '<button class="li" data-a="sheet" data-v="qg:' + g.id + '"><span class="qg-ic done">' + I.check + '</span><span class="li-c"><span class="li-t">' + esc(qgTitle(g)) + '</span><span class="li-m">' + fmtDateY(g.fin) + ' · ' + surahsLabel(qgSurahs(g).length) + (diffDays(g.st, g.fin) > 0 ? ' · за ' + (diffDays(g.st, g.fin) + 1) + ' ' + plural(diffDays(g.st, g.fin) + 1, 'день', 'дня', 'дней') : '') + '</span></span>' + I.chev + '</button>').join('') + '</div>' : '<div class="small sub">Пока нет</div>') +
      '<button class="btn gold block" data-a="closeSheet">Готово</button>';
  }
  const QG_SHEETS = { qgNew: vQgNew, qg: vQgSheet, hzS: vHzSheet, hzRev: vHzRev, qgDone: vQgDoneSheet };

  /* ----- в читалке: в конце суры ----- */
  // цели чтения, к которым относится открытая сура: тот же способ чтения (арабский текст в «Переводе» тоже считается арабским)
  function qgForReader(R) {
    const s = R.s, r = rd();
    return qgList().filter((g) => g.k === 'read' && (!g.fin || bitHas(g.d, s)) && qgSurahs(g).indexOf(s) >= 0 && (qgMode(g) === R.mode || (qgMode(g) === 'ar' && R.mode === 'tr' && r.ar)));
  }
  function vQgReader(R) {
    const s = R.s, out = [], gs = qgForReader(R);
    if (gs.length) {
      const all = gs.every((g) => bitHas(g.d, s)), names = gs.map((g) => '«' + esc(qgTitle(g)) + '»').join(', ');
      out.push(all ? '<button class="qg-mk on" data-a="qgRead" data-v="' + s + '" aria-pressed="true"><span class="ck2 st-done">' + I.st.done + '</span><span class="li-c"><span class="li-t">Сура отмечена прочитанной</span><span class="li-m">' + names + ' · нажмите, чтобы снять</span></span></button>'
        : '<button class="qg-mk" data-a="qgRead" data-v="' + s + '" aria-pressed="false"><span class="ck2"></span><span class="li-c"><span class="li-t">Сура прочитана</span><span class="li-m">отметить в ' + (gs.length > 1 ? 'целях ' : 'цели ') + names + '</span></span></button>');
    }
    const h = hzOf(s);
    if (h[0] === 1) out.push('<button class="qg-mk" data-a="sheet" data-v="hzS:' + s + '"><span class="qg-ic rev">' + HZ_ICON + '</span><span class="li-c"><span class="li-t">Наизусть: учу</span><span class="li-m">выучено ' + h[1] + ' из ' + ayahsLabel(D.SURAH_AYAHS[s - 1]) + '</span></span></button>');
    else if (h[0] === 2 && hzNext(h) <= todayKey()) out.push('<button class="qg-mk" data-a="sheet" data-v="hzS:' + s + '"><span class="qg-ic rev">' + HZ_ICON + '</span><span class="li-c"><span class="li-t">Повторение наизусть</span><span class="li-m">сегодня пора повторить эту суру</span></span></button>');
    if (S.slBack && S.slBack.i >= 0) out.unshift('<button class="qg-mk" data-a="slReadDone"><span class="qg-ic rev">' + SL_MOON + '</span><span class="li-c"><span class="li-t">Прочитано — к азкарам перед сном</span><span class="li-m">отметить и вернуться</span></span></button>');
    return out.length ? '<div class="qg-rd">' + out.join('') + '</div>' : '';
  }

  /* ----- на главной, в «Сегодня ещё» ----- */
  function qgTodayItems(add, item, ck, meter) {
    let n = 0, done = 0;
    const due = hzDue(), rv = hzRevToday();
    if (due.length || rv) {
      n++; if (!due.length) done++;
      add(21, item('sheet', 'hzRev', 'Повторение наизусть', due.length ? hzNames(due) : 'Повторено ' + surahsLabel(rv) + ' · МашаАллах', due.length ? meter(rv + ' из ' + (rv + due.length), rv / (rv + due.length)) : ck(true)));
    }
    const withDl = qgList().filter((g) => !g.fin && g.dl).map((g) => ({ g, st: qgStat(g) })).filter((x) => !x.st.done).sort((a, b) => (a.g.dl < b.g.dl ? -1 : 1));
    const x = withDl[0];
    if (x) {
      const g = x.g, st = x.st, ok = st.ok && !st.over; n++; if (ok) done++;
      const m = st.over ? 'Срок прошёл ' + fmtDate(g.dl) + ' · ' + st.n + ' из ' + ofSurahs(st.total) : ok ? 'Сегодня по плану · ' + st.n + ' из ' + ofSurahs(st.total) : (g.k === 'hifz' ? 'По плану — выучить до ' : 'По плану — дочитать до ') + '«' + D.SURAH_RU[st.plan - 1] + '»';
      add(28, item('sheet', 'qg:' + g.id, esc(qgTitle(g)), m, ok ? ck(true) : meter(st.n + ' из ' + st.total, st.frac)));
    }
    return [n, done];
  }

  // v3.0.6: кибла — лист с компасом, открывается с главного экрана
  // v3.17.5: кибла в четырёх видах. «Классика» — основная; «Поиск», «Луч» и «Дорога» выпадают изредка, по очереди, без повторов подряд
  const KAABA = [21.4225, 39.8262];
  function qiblaPick() {
    let st = null; try { st = JSON.parse(localStorage.getItem('ibada:qbl') || 'null'); } catch (e) {}
    if (!st || typeof st !== 'object') st = { n: 3 + Math.floor(Math.random() * 3), bag: [] };
    st.n = (st.n || 0) - 1; let v = 'classic';
    if (st.n <= 0) {
      if (!Array.isArray(st.bag) || !st.bag.length) { st.bag = ['find', 'ray', 'road']; for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [st.bag[i], st.bag[j]] = [st.bag[j], st.bag[i]]; } }
      v = st.bag.shift(); st.n = 3 + Math.floor(Math.random() * 3);
    }
    try { localStorage.setItem('ibada:qbl', JSON.stringify(st)); } catch (e) {}
    return v;
  }
  function qiblaKm() {
    const R = Math.PI / 180, a = [S.set.lat, S.set.lng], dl = (KAABA[0] - a[0]) * R, dg = (KAABA[1] - a[1]) * R;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(KAABA[0] * R) * Math.sin(dg / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }
  const Q_KAABA = '<path d="M-12 -7 L0 -12 L12 -7 L0 -2.5 Z" fill="#2A2418"/><path d="M-12 -7 L0 -2.5 L0 14 L-12 9 Z" fill="#0B0B0F" stroke="rgba(230,190,110,.5)" stroke-width=".6"/><path d="M12 -7 L0 -2.5 L0 14 L12 9 Z" fill="#16161C" stroke="rgba(230,190,110,.5)" stroke-width=".6"/><path d="M-12 -3.5 L0 1 L0 3.6 L-12 -1 Z" fill="#E6BE6E"/><path d="M12 -3.5 L0 1 L0 3.6 L12 -1 Z" fill="#C9A253"/>';
  function qiblaHtml() {
    const qb = S.set.lat != null ? qiblaBearing() : null;
    if (qb == null) return '<div class="card pad" style="display:flex;flex-direction:column;gap:10px"><span style="font-size:17px;font-weight:800">Кибла</span><span class="small sub">Укажите город или разрешите геолокацию, чтобы найти направление на Каабу.</span><button class="btn gold sm" data-a="locate">Определить автоматически</button></div>';
    const qv = (S.sheet && S.sheet.qv) || 'classic', R = Math.PI / 180;
    let mid = '', cap = 'Кибла · <span class="num">' + Math.round(qb) + '°</span> от севера';
    if (qv === 'classic') {
      let tk = '', lb = '';
      for (let a = 0; a < 360; a += 2) { const big = a % 30 === 0, md = a % 10 === 0, r2 = 132 - (big ? 14 : md ? 10 : 6), s = Math.sin(a * R), c = Math.cos(a * R);
        tk += '<line class="tk' + (big ? ' b' : md ? ' m' : '') + '" data-d="' + a + '" x1="' + (160 + s * 132).toFixed(1) + '" y1="' + (160 - c * 132).toFixed(1) + '" x2="' + (160 + s * r2).toFixed(1) + '" y2="' + (160 - c * r2).toFixed(1) + '"/>'; }
      const at = (a, r) => [(160 + Math.sin(a * R) * r).toFixed(1), (160 - Math.cos(a * R) * r).toFixed(1)];
      // буквы и числа стоят прямо при любом повороте шкалы, как в компасе iPhone
      [['С', 0], ['В', 90], ['Ю', 180], ['З', 270]].forEach(([t, a]) => { const p = at(a, 98); lb += '<text class="ql" data-x="' + p[0] + '" data-y="' + p[1] + '" x="' + p[0] + '" y="' + (+p[1] + 5) + '" text-anchor="middle" font-size="15" font-weight="800" fill="' + (a ? '#A7AEC0' : '#F4EFE6') + '">' + t + '</text>'; });
      for (let a = 30; a < 360; a += 30) if (a % 90) { const p = at(a, 102); lb += '<text class="ql" data-x="' + p[0] + '" data-y="' + p[1] + '" x="' + p[0] + '" y="' + (+p[1] + 4) + '" text-anchor="middle" font-size="10" font-weight="600" fill="rgba(255,255,255,.45)">' + a + '</text>'; }
      mid = '<div class="q-warm"></div><svg class="compass q-c4" viewBox="0 0 320 320" aria-hidden="true" style="font-family:var(--sans)"><defs><radialGradient id="qdg" cx="50%" cy="38%" r="65%"><stop offset="0" stop-color="#2A3D6E"/><stop offset=".7" stop-color="#16213F"/><stop offset="1" stop-color="#0D1426"/></radialGradient></defs>' +
        '<circle cx="160" cy="160" r="146" fill="url(#qdg)" stroke="rgba(170,195,255,.22)"/><circle class="q-ring" cx="160" cy="160" r="146"/><circle class="q-ring r2" cx="160" cy="160" r="146"/>' +
        '<g id="qDial">' + tk + lb + '</g><path id="qArc" fill="none" stroke="#F6C453" stroke-width="5" stroke-linecap="round" opacity=".9"/>' +
        '<path d="M160 6 L160 26" stroke="#F4EFE6" stroke-width="3" stroke-linecap="round"/><path d="M152 160h16M160 152v16" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>' +
        '<text class="q-hd" id="qHd" x="160" y="190" text-anchor="middle" font-size="46"></text><text id="qHdn" x="160" y="214" text-anchor="middle" font-size="13" font-weight="800" letter-spacing="1" fill="#A7AEC0"></text>' +
        '<g class="q-kb" id="qKb">' + Q_KAABA + '</g></svg>';
    } else if (qv === 'find') {
      mid = '<div class="q-warm" id="qWarm"></div><div class="q-fill"></div><svg class="q-big" viewBox="0 0 170 170" aria-hidden="true"><g class="q-arrow"><g id="qArr"><circle cx="85" cy="85" r="78" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="1.5"/><path d="M85 22 L118 92 Q120 97 115 96 L91 90 Q85 89 79 90 L55 96 Q50 97 52 92 Z" fill="#F4EFE6"/><path d="M85 22 L85 89.4 Q82 89.6 79 90 L55 96 Q50 97 52 92 Z" fill="rgba(0,0,0,.12)"/></g></g>' +
        '<g class="q-kaaba"><g transform="translate(85 88) scale(3.1)">' + Q_KAABA + '</g></g></svg><div class="q-num num" id="qNum"></div>';
    } else if (qv === 'ray') {
      const px = Math.round(320 * Math.min(3, window.devicePixelRatio || 1));
      mid = '<canvas class="q-rays" id="qCv" width="' + px + '" height="' + px + '" aria-hidden="true"></canvas><div class="q-col"></div>';
    } else {
      mid = '<div class="q-dist num">до Мекки ≈ ' + (Math.round(qiblaKm() / 10) * 10).toLocaleString('ru-RU') + ' км</div><div class="q-glow"></div><canvas class="q-road" id="qCv" aria-hidden="true"></canvas>';
    }
    return '<div class="qibla q-' + qv + (S.qiblaAligned && S.compassOn ? ' lock' : '') + '" data-qv="' + qv + '"><div class="qibla-t">' + cap + '</div>' + mid +
        '<div class="q-foot"><span id="qiblaHint">' + (S.compassOn ? 'Поворачивайте телефон, держа его ровно' : 'Компас показывает направление от севера') + '</span>' + (S.compassOn ? '<span id="qiblaDeg" class="small num">Ждём данные компаса…</span>' : '<button class="btn gold sm" data-a="compass">Включить компас</button>') + '</div></div>';
  }
  // рисуем киблу каждый кадр, пока она на экране: компас присылает направление, а кадр плавно догоняет его
  let qRaf = 0, qLockT = 0, qRoadT = 0, qFont = '';
  const qStars = Array.from({ length: 46 }, (_, i) => [Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1), Math.abs(Math.sin(i * 78.233) * 12345.678 % 1), (i % 3) * 0.4 + 0.6]);
  function qKaaba(g, x, y, s, glow) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (glow > 0) { const r = g.createRadialGradient(0, 0, 0, 0, 0, 70); r.addColorStop(0, 'rgba(246,196,83,' + (0.55 * glow) + ')'); r.addColorStop(1, 'rgba(246,196,83,0)'); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 70, 0, 7); g.fill(); }
    const P = (pts, c) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = c; g.fill(); };
    P([[-19, -11], [0, -19], [19, -11], [0, -4]], '#2A2418'); P([[-19, -11], [0, -4], [0, 22], [-19, 14]], '#0B0B0F'); P([[19, -11], [0, -4], [0, 22], [19, 14]], '#16161C');
    P([[-19, -6], [0, 1], [0, 5], [-19, -2]], '#E6BE6E'); P([[19, -6], [0, 1], [0, 5], [19, -2]], '#C9A253'); g.restore();
  }
  function qLoop() { if (!qRaf) qRaf = requestAnimationFrame(qFrame); }
  function qFrame(t) {
    qRaf = 0;
    const el = document.querySelector('.qibla[data-qv]'), Q = el && S.set.lat != null ? qiblaBearing() : null; if (Q == null) return;
    const R = Math.PI / 180, has = S.compassOn && S.heading != null, L = has && S.qiblaAligned, h = L ? Q : has ? S.heading : 0;
    const d = ((Q - h + 540) % 360) - 180, ad = Math.abs(d), close = has ? Math.max(0, 1 - ad / 60) : 0, qv = el.dataset.qv;
    // рисуем только когда что-то изменилось: телефон лежит — кадров нет, батарея цела. «Дорога» живёт сама — 30 кадров в секунду
    const key = h.toFixed(1) + '|' + L + '|' + has, road = qv === 'road' && !REDUCE;
    if (el.dataset.k === key && !(road && t - qRoadT >= 33)) { if (road) qRaf = requestAnimationFrame(qFrame); return; }
    el.dataset.k = key; if (road) qRoadT = t;
    if (qv === 'classic') {
      const dial = el.querySelector('#qDial'); if (!dial) return;
      dial.setAttribute('transform', 'rotate(' + (-h).toFixed(2) + ' 160 160)');
      dial.querySelectorAll('.ql').forEach((e) => e.setAttribute('transform', 'rotate(' + h.toFixed(2) + ' ' + e.dataset.x + ' ' + e.dataset.y + ')'));
      el.querySelector('#qKb').setAttribute('transform', 'translate(' + (160 + Math.sin(d * R) * 152).toFixed(1) + ' ' + (160 - Math.cos(d * R) * 152).toFixed(1) + ')');
      const pt = (a) => (160 + Math.sin(a) * 140).toFixed(1) + ' ' + (160 - Math.cos(a) * 140).toFixed(1);
      el.querySelector('#qArc').setAttribute('d', !has || L || ad < 0.8 ? '' : 'M' + pt(0) + ' A140 140 0 0 ' + (d > 0 ? 1 : 0) + ' ' + pt(d * R));
      const hn = ((Math.round(has ? h : Q) % 360) + 360) % 360;
      el.querySelector('#qHd').textContent = hn + '°'; el.querySelector('#qHdn').textContent = has ? ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'][Math.round(hn / 45) % 8] : 'КИБЛА';
      // золото по шкале — один раз на попадание: после перерисовки анимация продолжается с того же места, а не начинается заново
      if (L && !el.classList.contains('sweep')) { el.style.setProperty('--age', Math.max(0, performance.now() - qLockT) + 'ms'); el.querySelectorAll('.tk').forEach((e) => { const x = Math.abs((((+e.dataset.d - Q) % 360) + 540) % 360 - 180); e.style.setProperty('--dl', Math.round(x / 180 * 700) + 'ms'); }); void el.offsetWidth; el.classList.add('sweep'); }
      if (!L) el.classList.remove('sweep');
    } else if (qv === 'find') {
      const arr = el.querySelector('#qArr'); if (!arr) return;
      arr.setAttribute('transform', 'rotate(' + d.toFixed(1) + ' 85 85)');
      el.querySelector('#qWarm').style.opacity = (close * 0.9).toFixed(2);
      el.querySelector('#qNum').textContent = L ? '' : (has ? Math.round(ad) : Math.round(Q)) + '°';
    } else {
      const cv = el.querySelector('#qCv'); if (!cv) return; const g = cv.getContext('2d');
      if (qv === 'ray') {
        const W = 680, C = 340, sc0 = cv.width / W; g.setTransform(sc0, 0, 0, sc0, 0, 0); g.clearRect(0, 0, W, W);
        g.save(); g.beginPath(); g.arc(C, C, 330, 0, 7); g.clip();
        qStars.forEach((s) => { g.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.3 * Math.abs(Math.sin(s[0] * 9))) + ')'; g.beginPath(); g.arc(s[0] * W, s[1] * W, s[2] * 1.6, 0, 7); g.fill(); });
        const a = (d - 90) * R, wd = (L ? 4 : 6 + Math.min(ad, 90) * 0.55) * R, br = L ? 1 : 0.35 + close * 0.55;
        const gr = g.createRadialGradient(C, C, 10, C, C, 330); gr.addColorStop(0, 'rgba(255,226,150,' + br + ')'); gr.addColorStop(0.6, 'rgba(246,196,83,' + br * 0.45 + ')'); gr.addColorStop(1, 'rgba(246,196,83,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(C, C); g.arc(C, C, 330, a - wd, a + wd); g.closePath(); g.fill(); g.restore();
        g.strokeStyle = L ? 'rgba(246,196,83,.9)' : 'rgba(255,255,255,.12)'; g.lineWidth = L ? 3 : 2; g.beginPath(); g.arc(C, C, 300, 0, 7); g.stroke();
        g.strokeStyle = 'rgba(230,190,110,.25)'; g.setLineDash([2, 14]); g.beginPath(); g.arc(C, C, 250, 0, 7); g.stroke(); g.setLineDash([]);
        g.fillStyle = L ? '#F6C453' : 'rgba(255,255,255,.7)'; g.beginPath(); g.moveTo(C - 12, 22); g.lineTo(C + 12, 22); g.lineTo(C, 42); g.closePath(); g.fill();
        qKaaba(g, C + Math.cos(a) * 280, C + Math.sin(a) * 280, 1.35, L ? 1 : close * 0.6);
        g.fillStyle = '#F4EFE6'; g.beginPath(); g.arc(C, C, 9, 0, 7); g.fill();
      } else {
        const dpr = Math.min(3, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
        if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
        if (!qFont) qFont = getComputedStyle(document.body).fontFamily;
        const cx = W / 2, cy = H * 0.56, RX = Math.min(150, W / 2 - 30), k = 0.36, P = (an, r) => { const z = Math.cos(an) * r; return [cx + Math.sin(an) * r, cy - z * k, 1 - z / RX * 0.35]; };
        for (let i = 1; i <= 4; i++) { g.strokeStyle = 'rgba(170,185,235,' + (0.05 + i * 0.03) + ')'; g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cy, RX * i / 4, RX * k * i / 4, 0, 0, 7); g.stroke(); }
        for (let i = 0; i < 72; i++) { const an = (i * 5 - h) * R, p1 = P(an, RX), p2 = P(an, RX - (i % 18 === 0 ? 14 : 6)); g.strokeStyle = 'rgba(255,255,255,' + (i % 18 === 0 ? 0.5 : 0.18) + ')'; g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke(); }
        g.textAlign = 'center'; g.textBaseline = 'middle';
        [['С', 0], ['В', 90], ['Ю', 180], ['З', 270]].forEach(([s, deg]) => { const p = P((deg - h) * R, RX + 16); g.fillStyle = s === 'С' ? '#F4EFE6' : '#A7AEC0'; g.font = '700 ' + Math.round(11 * p[2] + 1) + 'px ' + qFont; g.fillText(s, p[0], p[1]); });
        const an = d * R;
        for (let i = 0; i < 26; i++) { const f = ((i / 26) + (road ? t / 2600 : 0)) % 1, p = P(an, 12 + f * (RX - 26)), al = (L ? 0.95 : 0.45 + close * 0.4) * Math.sin(f * Math.PI); g.fillStyle = 'rgba(246,196,83,' + al.toFixed(2) + ')'; g.beginPath(); g.arc(p[0], p[1], 2.6 * p[2] + (L ? 1 : 0), 0, 7); g.fill(); }
        const e = P(an, RX - 8), lg = g.createLinearGradient(cx, cy, e[0], e[1]); lg.addColorStop(0, 'rgba(246,196,83,0)'); lg.addColorStop(1, 'rgba(246,196,83,' + (L ? 0.5 : 0.15 + close * 0.2) + ')');
        g.strokeStyle = lg; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(e[0], e[1]); g.stroke();
        g.fillStyle = '#F4EFE6'; g.beginPath(); g.ellipse(cx, cy, 8, 8 * k + 2, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(244,239,230,.7)'; g.font = '700 11px ' + qFont; g.fillText('вы', cx, cy + 20);
        qKaaba(g, e[0], e[1] - 24 * e[2], 1.6 * e[2] + (L ? 0.3 : 0), L ? 1 : close * 0.5);
      }
    }
    if (road) qRaf = requestAnimationFrame(qFrame);
  }

  function vMore() {
    const out = ['<h1 class="h1">Ещё</h1>'];

    // календарь хиджры
    const t = todayKey(), events = [], seen = {};
    for (let i = 0; i < 400 && events.length < 4; i++) {
      const k = addDays(t, i), h = hijri(k);
      const ev = h.d === 1 && h.m === 9 ? ['Начало Рамадана', 'Обязательный пост весь месяц'] : h.d === 1 && h.m === 10 ? ['Ид аль-Фитр', 'Праздник разговения, пост запрещён'] : h.d === 9 && h.m === 12 ? ['День Арафа', 'Желательный пост'] : h.d === 10 && h.m === 12 ? ['Ид аль-Адха', 'Праздник жертвоприношения'] : h.d === 1 && h.m === 1 ? ['Новый год по хиджре', D.HIJRI_MONTHS_NOM[0] + ' ' + h.y] : h.d === 1 && h.m === 7 ? ['Начало Раджаба', 'Один из запретных месяцев'] : h.d === 10 && h.m === 1 ? ['Ашура', 'Желательный пост'] : null;
      // v3.0.8: начало Рамадана, Ид и день Арафа окончательно объявляют по луне — может сдвинуться на день
      if (ev && !seen[ev[0]]) { seen[ev[0]] = 1; events.push([k, ev, (h.m === 9 && h.d === 1) || (h.m === 10 && h.d === 1) || h.m === 12]); }
    }
    out.push('<section class="sec" aria-label="Календарь хиджры"><div class="sec-h"><h2 class="h2">Календарь хиджры</h2><span class="sec-m">Умм аль-Кура</span></div><div class="card pad cal-ev"><div class="li-m">Сегодня ' + hijriText(t) + '</div>' +
      events.map((e) => { const p = parseKey(e[0]); return '<div class="row"><span class="date-t"><b class="num">' + p.d + '</b><small>' + MONTHS_GEN[p.m - 1].slice(0, 3) + '</small></span><span class="li-c"><span class="li-t">' + e[1][0] + '</span><span class="li-m">' + WD_FULL[weekday(e[0])] + (p.y !== parseKey(t).y ? ' · ' + p.y : '') + ' · ' + e[1][1] + '</span>' + (e[2] ? '<span class="li-m cal-moon">по луне ± 1 день</span>' : '') + '</span></div>'; }).join('') +
      '<p class="small sub cal-note">Даты — по официальному календарю Умм аль-Кура, с ним совпадают прогнозы астрономов ОАЭ. Начало месяца объявляют по наблюдению луны; если у вас месяц начался на день раньше или позже, поправьте в «Дата хиджры» ниже.</p></div></section>');

    if (canHS()) out.push('<button class="card list-row hs-row" data-a="hsAdd"><span class="hs-ic">' + I.home + '</span><span class="col grow" style="gap:2px"><span class="li-t">Значок на экране «Домой»</span><span class="li-m">Открывать «Ибаду» одним касанием</span></span>' + I.chev + '</button>');
    // настройки
    const m = METHODS.find((x) => x[0] === S.set.method);
    const lvlName = { start: 'Начало', effort: 'Усердие', ihsan: 'Ихсан' }[S.set.level] || '—';
    const tadjTxt = (() => { const a = Object.keys(S.set.tadj || {}).some((x) => +S.set.tadj[x]); const q = hasIqama(); return a && q ? 'Поправки · икама' : a ? 'Свои поправки' : q ? 'Икама' : 'По расчёту'; })();
    const groups = [
      ['Время намазов', [
        ['city', 'Город', S.set.city || (S.set.lat != null ? 'Моё местоположение' : 'Не выбран')],
        ['method', 'Метод расчёта', m ? m[1] : ''],
        ['madhab', 'Время Асра', S.set.madhab === 'Hanafi' ? 'Ханафитское' : 'Стандартное'],
        ['times', 'Поправки и икама', tadjTxt]]],
      ['Учёт', [
        ['plan', 'Мои цели на день', (() => { const n = myHabits(planNow()).length; return n ? n + ' ' + plural(n, 'цель', 'цели', 'целей') : 'только пять фардов'; })()],
        ['level', 'Подробность', lvlName],
        ['mode', 'Отметка намазов', S.set.level === 'start' ? 'Просто' : S.set.detailed !== false ? 'Подробно' : 'Просто'],
        ['read', 'План чтения', S.read ? S.read.title : 'Нет'],
        ['gam', 'Путь и знаки', gamOn() ? 'Включены' : 'Выключены'],
        ['qada', 'Пропуски прошлых лет', (S.set.qadaBase || 0) + ' нам. · ' + (S.set.fastBase || 0) + ' пост.'],
        ['women', 'Женский режим', S.set.fem ? 'Включён' : 'Выключен']]],
      ['Вид и отклик', [
        ['theme', 'Тема', { auto: 'Как в Telegram', dark: 'Тёмная', light: 'Светлая' }[S.set.theme]],
        ['sky', 'Небо в карточке намаза', { live: 'Живое', night: 'Всегда ночь', day: 'Всегда день' }[S.set.sky || 'live']],
        ['vib', 'Вибрация и звук', (S.set.vib === false ? 'Без вибрации' : { soft: 'Мягкая', medium: 'Средняя', heavy: 'Сильная' }[S.set.vibT || 'medium']) + (S.set.snd ? ' · звук' : '')],
        ['hijri', 'Дата хиджры', S.set.hijriAdj ? (S.set.hijriAdj > 0 ? '+' : '') + S.set.hijriAdj + ' дн.' : 'Без сдвига']]]
    ];
    groups.forEach((g) => out.push('<section class="sec" aria-label="' + g[0] + '"><div class="sec-h"><h2 class="h2">' + g[0] + '</h2></div><div class="card list">' + g[1].filter((r) => r[0] !== 'mode' || S.set.level !== 'start').map((r) => '<button class="li" data-a="sheet" data-v="' + r[0] + '"><span class="li-c"><span class="li-t">' + r[1] + '</span></span><span class="li-val">' + esc(r[2]) + '</span>' + I.chev + '</button>').join('') + '</div></section>'));
    const connected = !!S.set.syncUrl;
    const stLabel = !connected ? 'Не подключено' : sync.busy ? 'Синхронизация…' : sync.status && sync.status !== 'ok' ? 'Ошибка' : 'Подключено';
    const stColor = !connected ? 'var(--sub)' : sync.status && sync.status !== 'ok' && !sync.busy ? 'var(--red-text)' : 'var(--emerald-text)';
    const secName = BOT ? 'Напоминания и таблица' : 'Таблица и бот';
    let tb = '<section class="sec" aria-label="' + secName + '"><div class="sec-h"><h2 class="h2">' + secName + '</h2></div><div class="card list"><button class="li" data-a="sheet" data-v="sync"><span class="li-c"><span class="li-t">' + (BOT ? 'Google-таблица' : 'Google-таблица и напоминания') + '</span>' + (connected && S.set.lastSync ? '<span class="li-m">синхронизировано ' + fmtTime(new Date(S.set.lastSync)) + ((S.set.pending || []).length ? ' · ждут отправки: ' + S.set.pending.length : '') + '</span>' : '') + '</span><span class="li-val" style="color:' + stColor + '">' + stLabel + '</span>' + I.chev + '</button>';
    if (connected || BOT) {
      const R = S.set.remind || {};
      const sw = (key, label, hint) => '<div class="x-row"><span class="col grow"><span style="font-size:15px;font-weight:700">' + label + '</span><span class="small sub">' + hint + '</span></span><button class="switch" role="switch" aria-checked="' + (R[key] !== false) + '" aria-label="' + label + '" data-a="remind" data-v="' + key + '"><i></i></button></div>';
      if (BOT) {
        const hint = bot.status === 'closed' ? 'Бот пока в закрытом тестировании.' : bot.chat === false ? 'Бот не может написать вам: откройте его и нажмите «Запустить».' : bot.status === 'offline' || bot.status === 'error' ? 'Нет связи с сервером бота — повторим позже.' : 'Бот присылает напоминания и даёт отметить намаз прямо в чате.';
        tb += '<div class="x-row"><span class="col grow"><span style="font-size:15px;font-weight:700">Напоминания в Telegram</span><span class="small sub">' + hint + '</span></span><button class="switch" role="switch" aria-checked="' + (R.off !== true) + '" aria-label="Напоминания в Telegram" data-a="remindAll"><i></i></button></div>';
      }
    }
    if ((connected || BOT) && !(S.set.remind || {}).off) {
      const R = S.set.remind || {};
      const sw = (key, label, hint) => '<div class="x-row"><span class="col grow"><span style="font-size:15px;font-weight:700">' + label + '</span><span class="small sub">' + hint + '</span></span><button class="switch" role="switch" aria-checked="' + (R[key] !== false) + '" aria-label="' + label + '" data-a="remind" data-v="' + key + '"><i></i></button></div>';
      const toIq = R.target === 'iqama' && hasIqama();
      tb += sw('before', 'Перед намазом', 'За ' + (R.offset || 15) + ' минут до ' + (toIq ? 'икамы' : 'начала')) +
        (R.before !== false ? '<div style="padding:0 16px 12px;display:flex;flex-direction:column;gap:8px"><div class="seg mini" role="group" aria-label="За сколько минут">' + [5, 10, 15, 30].map((m) => '<button class="' + ((R.offset || 15) === m ? 'on' : '') + '" data-a="remindOffset" data-v="' + m + '">' + m + ' мин</button>').join('') + '</div>' +
          (hasIqama() ? '<div class="seg mini" role="group" aria-label="До чего напоминать"><button class="' + (!toIq ? 'on' : '') + '" data-a="remindTarget" data-v="adhan">до азана</button><button class="' + (toIq ? 'on' : '') + '" data-a="remindTarget" data-v="iqama">до икамы</button></div>' : '') + '</div>' : '') +
        sw('unmarked', 'Если намаз не отмечен', 'Через 45 минут, с кнопками ответа в чате') +
        sw('azkar', 'Утренние и вечерние азкары', 'После Фаджра и после Асра') +
        (BOT ? sw('sleep', 'Азкары перед сном', 'Через полтора часа после Иши') : '') +
        sw('fast', 'Желательные посты', 'Накануне вечером') +
        (!BOT ? sw('chron', 'Летопись месяца', '1-го числа — итоги прошлого месяца') : '') +
        sw('summary', 'Итог дня', 'В ' + (R.summaryTime || '21:30') + ' — что сделано и что осталось') +
        (R.summary !== false || R.fast !== false ? '<div style="padding:0 16px 12px"><div class="seg mini" role="group" aria-label="Время итога">' + ['20:00', '21:00', '21:30', '22:00', '23:00'].map((t) => '<button class="' + ((R.summaryTime || '21:30') === t ? 'on' : '') + '" data-a="remindTime" data-v="' + t + '">' + t + '</button>').join('') + '</div></div>' : '');
    }
    out.push(tb + '</div></section>');
    out.push('<div class="card pad more-sj"><span class="more-sj-t">Садака джария</span><span class="li-m" style="color:var(--text)">Приложение бесплатное и без рекламы. Поделитесь им с близкими — награда за каждого, кто будет пользоваться.</span>' + (SHARE_LINK ? '<button class="btn gold block" data-a="share">Поделиться</button>' : '') + '</div>');
    out.push('<div class="wipe">' + (S.wipeAsk ? '<span class="small sub" style="text-align:center">Удалятся все отметки, цели, настройки и знаки — в облаке Telegram и на сервере бота. Вернуть их будет нельзя.</span><button class="btn block wipe-yes" data-a="wipeAll" data-v="yes">Удалить всё навсегда</button><button class="btn ghost block" data-a="wipeAll" data-v="no">Отмена</button>' : '<button class="btn ghost block wipe-btn" data-a="wipeAll">Удалить все данные</button>') + '<a class="small sub priv-link" href="privacy.html" target="_blank" rel="noopener">Конфиденциальность</a></div>');
    out.push('<div class="foot-note">Ибада · версия ' + APP_VERSION + ' · данные хранятся в ' + (store.cloud ? 'облаке Telegram' : 'этом браузере') + '</div>');
    return out.join('');
  }

  /* ===== шторки ===== */
  const IQ_DEF = { fajr: 20, dhuhr: 15, asr: 15, maghrib: 5, isha: 15, juma: 15 };
  function vTimesBody() {
    const k = todayKey(), T = prayerTimes(k), adj = S.set.tadj || {}, Q = S.set.iq || {};
    if (!T) return '<div class="small sub" style="padding:6px">Сначала выберите город в настройках.</div>';
    const base = (() => { const sv = S.set.tadj; S.set.tadj = {}; const r = prayerTimes(k); S.set.tadj = sv; return r; })();
    const stepper = (act, id, txt, small) => '<span class="stepper"><button class="step" data-a="' + act + '" data-v="' + id + ':-' + (small ? 1 : 5) + '" aria-label="меньше">' + (small ? I.minus : '−5') + '</button>' + (small ? '' : '<button class="step" data-a="' + act + '" data-v="' + id + ':-1" aria-label="минус минута">' + I.minus + '</button>') + '<span class="num" style="min-width:64px;text-align:center;font-weight:800;font-size:15px">' + txt + '</span><button class="step plus" data-a="' + act + '" data-v="' + id + ':1" aria-label="плюс минута">' + I.plus + '</button>' + (small ? '' : '<button class="step plus" data-a="' + act + '" data-v="' + id + ':5" aria-label="больше">+5</button>') + '</span>';
    const iqBlock = (id, label) => {
      const r = Q[id], mode = r == null || r === '' ? 'off' : typeof r === 'number' ? 'after' : 'fixed';
      let h = '<div class="tm-line"><span class="tm-lbl">Икама</span><div class="seg mini" role="group" aria-label="Икама ' + label + '">' + [['off', id === 'juma' ? 'Как Зухр' : 'Нет'], ['after', 'Через'], ['fixed', 'Время']].map((x) => '<button class="' + (mode === x[0] ? 'on' : '') + '" data-a="iqMode" data-v="' + id + ':' + x[0] + '">' + x[1] + '</button>').join('') + '</div></div>';
      if (mode === 'after') h += '<div class="tm-line end">' + stepper('iqStep', id, 'через ' + r + ' мин') + '</div>';
      if (mode === 'fixed') h += '<div class="tm-line end"><label class="tm-time"><span class="sr">Время икамы ' + label + '</span><input type="time" data-in="iq:' + id + '" value="' + esc(r) + '"></label></div>';
      return h;
    };
    const rows = [['fajr', 'Фаджр'], ['sunrise', 'Восход'], ['dhuhr', 'Зухр'], ['asr', 'Аср'], ['maghrib', 'Магриб'], ['isha', 'Иша']].map((x) => {
      const id = x[0], a = +adj[id] || 0, iq = id !== 'sunrise' ? iqamaTime(k, id, T) : null;
      return '<div class="tm"><div class="between"><span class="col"><span style="font-size:17px;font-weight:800">' + x[1] + '</span>' + (a ? '<span class="small sub">по расчёту ' + fmtTime(base[id]) + '</span>' : '') + '</span><span class="col" style="align-items:flex-end"><span class="num tm-big">' + fmtTime(T[id]) + '</span>' + (iq ? '<span class="small num" style="color:var(--gold-hi);font-weight:700">икама ' + fmtTime(iq) + '</span>' : '') + '</span></div>' +
        '<div class="tm-line"><span class="tm-lbl">' + (id === 'sunrise' ? 'Время' : 'Азан') + '</span>' + stepper('tadj', id, a ? (a > 0 ? '+' : '−') + Math.abs(a) + ' мин' : 'по расчёту', true) + '</div>' +
        (id !== 'sunrise' ? iqBlock(id, x[1]) : '') + '</div>';
    });
    rows.push('<div class="tm"><div class="between"><span class="col"><span style="font-size:17px;font-weight:800">Джума</span><span class="small sub">пятничный намаз вместо Зухра</span></span></div>' + iqBlock('juma', 'Джумы') + '</div>');
    return '<div class="small sub" style="padding:0 6px;line-height:1.5">Сегодня, ' + fmtDate(k) + '. Поправка «Азан» сдвигает время начала. Икама показывается рядом с намазом, и бот может напоминать до неё.</div>' + rows.join('') +
      '<button class="btn ghost block" data-a="timesReset">Сбросить к расчёту</button><button class="btn gold block" data-a="closeSheet">Готово</button>';
  }
  function vSheet(enter) {
    const sh = S.sheet; if (!sh) return '';
    let body = '';
    const head = (title, sub) => '<div class="grab"></div><div class="col" style="padding:6px 6px 4px"><div style="font-family:var(--serif);font-size:28px;font-weight:600;line-height:1.1">' + title + '</div>' + (sub ? '<div class="small sub" style="font-size:13px">' + sub + '</div>' : '') + '</div>';
    const opt = (act, val, on, title, desc, badge, badgeCls) => '<button class="opt' + (on ? ' on' : '') + '" data-a="' + act + '" data-v="' + val + '">' + (badge ? '<span class="opt-pct ' + (badgeCls || '') + '">' + badge + '</span>' : '') + '<span class="col grow"><span style="font-size:15px;font-weight:800">' + title + '</span>' + (desc ? '<span class="small sub">' + desc + '</span>' : '') + '</span>' + (on ? '<span style="color:var(--gold)">' + I.check + '</span>' : '') + '</button>';
    if (QG_SHEETS[sh.type]) {
      body = QG_SHEETS[sh.type](sh, head, opt);
    } else if (sh.type === 'status') {
      const k = viewKey(), pr = PRAYERS.find((p) => p.id === sh.id), cur = getDay(k).f[sh.id], T = prayerTimes(k);
      // джамаат вне привычек — нафиль (v3.0); проценты у статусов убраны: все пункты плана равны
      const jmIn = !!dayPlan(k).inPlan['jm_' + sh.id], jmTag = '', jmCls = '';
      const opts = [['mosque', 'В мечети', 'С имамом, джамаатом', jmTag], ['jamaat', 'Джамаатом', 'Вместе с другими: дома, на работе, в пути', jmTag]];
      const fri = sh.id === 'dhuhr' && isFriday(k);
      if (fri) {
        // в пятницу «Джума» и есть намаз в мечети с имамом: «В мечети» не дублируем (кроме старой отметки)
        opts.splice(0, 2, ['juma', 'Джума', 'Пятничный намаз в мечети с имамом', jmTag]);
        if (cur === 'mosque') opts.push(['mosque', 'В мечети', 'Зухр в мечети', jmTag]);
        opts.push(['jamaat', 'Зухр джамаатом', 'Если джума не получилась: вместе с другими', jmTag]);
      }
      opts.push(['done', fri ? 'Зухр в одиночку' : 'Совершил', fri ? 'Без джамаата, в отведённое время' : 'Без джамаата, в отведённое время', ''], ['qada', 'Восполнил (каза)', 'После окончания времени', ''], ['missed', 'Пропустил', 'Добавится в план восполнения', '']);
      // сунна при этом намазе — здесь же, а не чипами на главном экране
      const d = getDay(k), subs = prayerSunna(sh.id, k), first = !!cur && cur !== 'missed' && subs.some((x) => x[2]);
      const subsHtml = subs.length ? '<div class="sh-sec">' + (first ? 'Сунна при намазе — отметьте, что совершили' : 'Сунна при намазе') + '</div><div class="card list">' + subs.map((x) => { const on = !!d.s[x[0]], fs = friS(x[0], k), L = fs ? [fs[0], fs[1]] : SUNNA_FULL[x[0]] || [x[1], '']; return '<button class="li" data-a="sunna" data-v="' + x[0] + '" aria-pressed="' + on + '"><span class="li-c"><span class="li-t">' + L[0] + '</span>' + '<span class="li-m">' + [L[1], x[2] ? 'цель' : ''].filter(Boolean).join(' · ') + '</span></span><span class="ck2' + (on ? ' st-done' : '') + '">' + (on ? I.st.done : '') + '</span></button>'; }).join('') + '</div>' : '';
      const title = sh.id === 'dhuhr' && isFriday(k) ? 'Зухр / Джума' : pr.name, curName = cur && (opts.find((o) => o[0] === cur) || [])[1];
      const optsHtml = opts.map((o) => opt('setStatus', sh.id + ':' + o[0], cur === o[0], o[1], o[2], o[3], jmCls)).join('') + (jmIn ? '' : '<p class="small sub st-note">' + (sh.id === 'fajr' || sh.id === 'isha' ? PIX['jm_' + sh.id].h + ' (' + PIX['jm_' + sh.id].src + ')' : PG[0][2] + ' (' + PG[0][3] + ')') + '. Награду знает только Аллах. <button class="hd-link" data-a="hdOpen" data-v="' + HD_OF['jm_' + sh.id] + '">Читать хадис полностью</button></p>');
      // уже отмечен и есть сунна: сунна наверху, под ней «Готово», статус можно изменить ниже
      body = first
        ? head(title, timeLine(k, pr, T) + ' · отмечено: ' + curName) + (() => { const age = sh.rise ? Date.now() - sh.rise : 1e9; return '<div class="sun-blk' + (age < 900 ? ' sun-rise" style="--fx:' + -age + 'ms' : '') + '">'; })() + subsHtml + '<button class="btn gold block st-done-btn" data-a="closeSheet">Готово</button></div><div class="sh-sec">Изменить статус</div>' + optsHtml + '<button class="btn block quiet" data-a="setStatus" data-v="' + sh.id + ':">Снять отметку</button>'
        : head(title, timeLine(k, pr, T) + ' · как вы совершили?') + optsHtml + subsHtml + (cur ? '<button class="btn block quiet" data-a="setStatus" data-v="' + sh.id + ':">Снять отметку</button>' : '');
    } else if (sh.type === 'hadith') {
      const h = HD[sh.id] || HD.fard, blk = (x) => '<figure class="hd-card"><figcaption class="hd-n">' + (/^(Аиш|Умм)/.test(x.n) ? 'Передала' : 'Передал') + ' ' + x.n + '</figcaption><blockquote class="hd-t">' + x.x + '</blockquote><p class="hd-s">' + x.s + (x.g ? ' · ' + x.g : '') + '</p></figure>';
      body = head(h.t, 'Хадис · смысловой перевод') + blk(h) + (h.more || []).map((id) => HD[id] ? '<div class="sh-sec">' + HD[id].t + '</div>' + blk(HD[id]) : '').join('') +
        '<p class="small sub pl-foot">Награду знает только Аллах. Перевод смыслов передаёт значение, но не заменяет арабский оригинал.</p>' +
        '<div class="pl-presets two"><button class="btn ghost" data-a="hdCopy" data-v="' + sh.id + '">Скопировать</button><button class="btn gold" data-a="hdBack">' + (S.hdPrev ? 'Назад' : 'Готово') + '</button></div>';
    } else if (sh.type === 'learn') {
      body = vLearnSheet(sh);
    } else if (sh.type === 'women') {
      // v3.5: женский режим — дни, когда намаз не совершается (хайд, нифас)
      body = head('Женский режим', 'Для сестёр') +
        opt('fem', '1', !!S.set.fem, 'Включён', 'В «Режиме дня» появится «Без намаза» — для дней месячных (хайд) и после родов (нифас)') +
        opt('fem', '0', !S.set.fem, 'Выключен', 'Обычный учёт') +
        '<div class="card pad st-rules" style="margin-top:10px"><b>Что даёт «Без намаза»</b><span>Нажимаете один раз в первый день — и пока не нажмёте «Завершить», приложение не ждёт намазов.</span><span>Ваш счёт дней подряд в эти дни не сгорает: было 12 — останется 12, а потом пойдёт дальше.</span><span>Бот не напоминает о намазах и посте. Азкары, зикры и дуа — как обычно.</span></div>' +
        '<p class="small sub pl-foot">Видно только вам. Приложение хранит лишь дни, которые вы сами отметите.</p>';
    } else if (sh.type === 'task') {
      // v3.10: задание дня
      const k = todayKey(), T = dailyTask(k), pr = taskProg(T, k, getDay(k)), done = pr[0] >= pr[1];
      body = head('Задание дня', 'Одно маленькое дело. Завтра будет другое') +
        '<div class="card pad tk-card"><span class="tk-t">' + esc(T.t) + '</span><p class="tk-hd">' + esc(T.hd) + ' <span class="sub">' + esc(T.src) + '</span></p>' + (T.z ? '<span class="small sub num">Сегодня: ' + pr[0] + ' из ' + pr[1] + '</span>' : '') + '</div>' +
        '<div style="margin-top:12px">' + (T.z && !done ? '<button class="btn gold block" data-a="tkGo">Открыть тасбих</button>' : T.learn && !done ? '<button class="btn gold block" data-a="tkGo">Открыть «Учить»</button>' : !T.z && !T.learn ? '<button class="btn ' + (done ? 'ghost' : 'gold') + ' block" data-a="tkDone" data-v="sheet">' + (done ? 'Снять отметку' : 'Сделано') + '</button>' : '<button class="btn gold block" data-a="closeSheet">Готово</button>') + '</div>' +
        '<p class="small sub" style="text-align:center;margin:10px 8px 0;line-height:1.5">Задание не входит в цели и не влияет на постоянство — это просто подсказка на сегодня.</p>';
    } else if (sh.type === 'season') {
      const se = seasonOf(todayKey());
      if (!se) { S.sheet = null; return ''; }
      const X = D.SEASONS[se.id];
      body = head(X.t, X.eb + ' · ' + se.info) +
        '<div class="card pad ss-hd"><p>' + esc(X.hd) + '</p><span class="sub small">' + esc(X.src) + '</span></div>' +
        '<div class="eyebrow" style="margin-top:12px">Что делать</div><div class="card list">' + X.dd.map((x) => '<div class="li"><span class="ss-n" aria-hidden="true">' + I.spark + '</span><span class="li-c"><span class="li-t">' + esc(x[0]) + '</span><span class="li-m">' + esc(x[1]) + '</span></span></div>').join('') + '</div>' +
        '<p class="small sub" style="margin:10px 8px 0;line-height:1.5">Даты — по календарю Умм аль-Кура. Начало месяца объявляют по луне — у вас может отличаться на день («Ещё → Дата хиджры»).</p>' +
        '<div class="pl-presets" style="margin-top:12px"><button class="btn gold block" data-a="closeSheet">Готово</button></div>';
    } else if (sh.type === 'streak') {
      // v3.5: постоянство — две серии и правила
      const R = runs();
      body = head('Постоянство', 'Видно только вам') +
        '<div class="st-big"><span class="st-ico' + (R.todayFard ? ' lit' : '') + '">' + I.sprout + '</span><span class="col" style="gap:2px"><b class="num st-n">' + R.fard + ' ' + dayWord(R.fard) + '</b><span class="small sub">подряд — все пять фардов' + (R.todayFard ? ', сегодня тоже' : ' · сегодня ещё впереди') + '</span></span></div>' +
        '<div class="card list"><div class="li"><span class="li-c"><span class="li-t">По плану</span><span class="li-m">Дни подряд, когда выполнены и фарды, и цели</span></span><span class="li-tag num">' + R.plan + ' ' + dayWord(R.plan) + '</span></div>' +
        '<div class="li"><span class="li-c"><span class="li-t">Передышки на этой неделе</span><span class="li-m">Фарды совершены, а цели не успели — серия «по плану» не прерывается. Две в неделю, тратятся сами</span></span><span class="li-tag num">' + R.frz + ' из 2</span></div>' +
        '<div class="li"><span class="li-c"><span class="li-t">Лучшая серия фардов</span></span><span class="li-tag num">' + R.best + ' ' + dayWord(R.best) + '</span></div></div>' +
        '<div class="card pad st-rules"><b>Как считается</b><span>Пропущенный фард начинает серию заново — восполните его казой и продолжайте: «Лучшие из ошибающихся — кающиеся» (ат-Тирмизи 2499).</span>' + (S.set.fem ? '<span>Дни «Без намаза» (месячные, после родов) счёт не сбрасывают.</span>' : '') + '<span>Передышки — только для целей, не для фардов.</span></div>' +
        '<p class="gm-hadith" style="margin:12px 4px 0">«Самые любимые Аллаху дела — те, что совершаются постоянно, даже если их немного». <span class="sub">аль-Бухари 6464, Муслим 783</span></p>' +
        '<div class="pl-presets" style="margin-top:12px"><button class="btn gold block" data-a="closeSheet">Готово</button></div>';
    } else if (sh.type === 'cel') {
      // v3.5: праздник выполненного дня — один раз за день
      const R = runs(), plan = sh.id === 'plan', dp = dayPlan(todayKey()), left = dp.hn - dp.hd;
      const W = CEL_WORDS[(+todayKey()) % CEL_WORDS.length];
      body = '<div class="cel">' +
        '<div class="cel-burst' + (REDUCE || LOWFX ? ' still' : '') + '" aria-hidden="true">' + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => '<i style="--a:' + (i * 45) + 'deg"></i>').join('') + '<span class="cel-ok">' + I.check + '</span></div>' +
        '<h2 class="cel-t">Альхамдулиллях!</h2>' +
        '<p class="cel-s">' + (plan ? 'День по плану: пять фардов и все цели' : 'Все пять намазов совершены — день сохранён') + '</p>' +
        '<div class="cel-run">' + I.sprout + '<span><b class="num">' + R.fard + ' ' + dayWord(R.fard) + '</b> постоянства' + (R.fard > 1 && R.fard >= R.best ? ' · <span class="cel-rec">лучшая серия</span>' : '') + '</span></div>' +
        (!plan && left > 0 ? '<p class="small sub" style="margin:0">До дня по плану — ' + left + ' ' + plural(left, 'цель', 'цели', 'целей') + '. Ещё можно успеть, а можно и отдохнуть.</p>' : '') +
        (sh.badge ? '<button class="cel-badge" data-a="tabProgPath">' + I.spark + esc(sh.badge) + '</button>' : '') +
        '<p class="cel-q">' + W[0] + ' <span class="sub">' + W[1] + '</span></p>' +
        '<p class="cel-d"><span lang="ar" class="ar">تَقَبَّلَ اللَّهُ مِنَّا وَمِنْكُمْ</span><span>Такаббаля-Ллаху минна ва минкум — да примет Аллах от нас и от вас</span></p>' +
        '<button class="btn gold block" data-a="closeSheet">Альхамдулиллях</button></div>';
    } else if (sh.type === 'zpick') {
      // v3.17.14: зикр выбирается листом поверх тасбиха; тут же — вид счёта и план
      const d = getDay(viewKey()), L = zikrList(), got = L.filter((x) => ((d.z || [])[x.i] || 0) >= x.n).length, bd = tbBeads();
      body = head('Все зикры', 'Из плана — первыми') + '<div class="card zl">' + zRows(d) + '</div>' +
        '<button class="btn ghost block" style="margin-top:12px" data-a="sheet" data-v="zplan">' + (L.length ? 'План зикров · ' + got + ' из ' + L.length : 'Составить план зикров') + '</button>';
    } else if (sh.type === 'tbmenu') {
      const d = getDay(viewKey()), c = d.z[S.zSel] || 0, bd = tbBeads();
      body = head('Тасбих', D.ZIKRS[S.zSel].short) + '<div class="card list">' +
        '<button class="li" data-a="blindOn"><span class="li-ic">' + I.eyeOff + '</span><span class="li-c"><span class="li-t">Не глядя</span><span class="li-m">Тёмный экран, счёт касаниями в любом месте</span></span></button>' +
        '<button class="li" data-a="tapReset"' + (c ? '' : ' disabled') + '><span class="li-ic">' + I.reset + '</span><span class="li-c"><span class="li-t">Сбросить счёт</span><span class="li-m">' + (c ? 'Сейчас ' + c + '. «Отменить» вернёт его' : 'Счёт уже 0') + '</span></span></button></div>' +
        '<div class="col" style="gap:8px;padding:14px 6px 4px"><span style="font-size:15px;font-weight:700">Вид счёта</span><div class="seg" role="group" aria-label="Вид счёта">' +
        '<button class="' + (bd ? 'on' : '') + '" data-a="tbView" data-v="beads">Чётки</button><button class="' + (bd ? '' : 'on') + '" data-a="tbView" data-v="ring">Кольцо</button></div></div>';
    } else if (sh.type === 'zplan') {
      // v3.4: план зикров на день — сам человек выбирает зикры и количество
      const L = zikrList(), tot = L.reduce((x, y) => x + y.n, 0), hOn = planNow().indexOf('zikr') >= 0;
      body = head('План зикров на день', L.length ? L.length + ' ' + plural(L.length, 'зикр', 'зикра', 'зикров') + ' · ' + tot + ' ' + plural(tot, 'раз', 'раза', 'раз') + ' в день' : 'Плана нет — у каждого зикра счёт до 100') +
        '<p class="small sub" style="margin:0 4px 10px">Нажмите на зикр и выберите, сколько раз. План повторяется каждый день, пока вы его не поменяете.</p>' +
        '<div class="card list zg-list">' + zgEditor() + '</div>' +
        '<div class="card list" style="margin-top:10px"><button class="li pl-row" role="switch" aria-checked="' + hOn + '" data-a="habitTog" data-v="zikr"><span class="li-c"><span class="li-t">Показывать в целях дня</span><span class="li-m">На главной — в «Моих целях на день»</span></span><span class="switch" aria-checked="' + hOn + '"><i></i></span></button></div>' +
        '<div class="pl-presets two" style="margin-top:12px"><button class="btn ghost" data-a="zgClear"' + (L.length ? '' : ' disabled') + '>Очистить план</button><button class="btn gold" data-a="closeSheet">Готово</button></div>';
    } else if (sh.type === 'plan') {
      // v3.1: «Мои цели на день» — главная настройка: что человек хочет делать каждый день и сколько
      const cur = planNow(), tr = trialSt(), k = todayKey();
      const act = HB.filter((h) => h.parts.some((p) => cur.indexOf(p) >= 0)), n = act.length;
      const chips = (h) => h.parts.length < 2 ? '' : '<div class="hb-chips">' + h.parts.map((p) => { const on = cur.indexOf(p) >= 0; return '<button class="chip' + (on ? ' on' : '') + '" data-a="partTog" data-v="' + p + '" aria-pressed="' + on + '">' + (PIX[p].pr ? NM(k, PIX[p].pr) + (p === 'dhuhrBefore' ? ' · до' : p === 'dhuhrAfter' ? ' · после' : '') : PIX[p].t) + '</button>'; }).join('') + '</div>';
      // количество — прямо у цели: тахаджуд, дуа после омовения, зикры; Коран — норма в плане чтения
      const AMT = { qiyam: ['qiyam', 'ракаатов за ночь, по два'], quran: ['quran', 'аятов в день'] };
      // зикры: какие и сколько раз; новичку — короткий набор
      const zikrAmt = () => '<div class="gl-row"><span class="small sub">Нажмите на зикр, чтобы выбрать количество. Без плана — 100 любых зикров</span><div class="zg-list in">' + zgEditor() + '</div></div>';
      // v3.10: у включённой цели — одна строка-итог; выбор намазов и количества раскрывается по нажатию
      const sumOf = (h) => { if (h.id === 'zikr') { const L = zikrList(); return L.length ? L.length + ' ' + plural(L.length, 'зикр', 'зикра', 'зикров') + ' · ' + L.reduce((x, y) => x + y.n, 0) + ' раз в день' : '100 любых зикров в день'; }
        const a = AMT[h.id]; if (a) return goalOf(a[0]) + ' ' + a[1];
        if (h.parts.length < 2) return '';
        const on = h.parts.filter((p) => cur.indexOf(p) >= 0); return on.length === h.parts.length ? 'Все: ' + h.parts.map((p) => PIX[p].pr ? NM(k, PIX[p].pr) : PIX[p].t).filter((x, i, A) => A.indexOf(x) === i).join(' · ') : on.map((p) => PIX[p].pr ? NM(k, PIX[p].pr) + (p === 'dhuhrBefore' ? ' до' : p === 'dhuhrAfter' ? ' после' : '') : PIX[p].t).join(' · '); };
      const amount = (h) => { if (h.id === 'zikr') return zikrAmt(); const a = AMT[h.id]; if (a) return '<div class="gl-row"><span class="small sub">' + a[1] + '</span><div class="hb-chips gl-chips">' + DGOAL[a[0]].opts.map((o) => '<button class="chip' + (o === goalOf(a[0]) ? ' on' : '') + '" data-a="goalSet" data-v="' + a[0] + ':' + o + '" aria-pressed="' + (o === goalOf(a[0])) + '">' + o + '</button>').join('') + '</div></div>';
        return h.id === 'wudu' ? '<div class="gl-row"><span class="small sub">Пять раз в день — после каждого омовения</span></div>' : ''; };
      const row = (h) => { const on = act.indexOf(h) >= 0, x = PIX[h.parts[0]]; return '<div class="hb-row">' + withHd('<button class="li pl-row" role="switch" aria-checked="' + on + '" data-a="habitTog" data-v="' + h.id + '"><span class="li-c"><span class="li-t">' + h.t + '</span>' + (x.m && h.parts.length === 1 ? '<span class="li-m">' + x.m + '</span>' : '') + '</span><span class="switch" aria-checked="' + on + '"><i></i></span></button>', h.hd || h.parts[0], h.t, DICON[h.id]) + (on ? (h.id === 'wudu' ? amount(h) : sumOf(h) ? '<button class="pl-sum' + (S.plOpen === h.id ? ' open' : '') + '" data-a="plOpen" data-v="' + h.id + '" aria-expanded="' + (S.plOpen === h.id) + '"><span class="pl-sum-t">' + sumOf(h) + '</span><span class="pl-edit">' + (S.plOpen === h.id ? 'Свернуть' : 'Изменить') + I.chev + '</span></button>' + (S.plOpen === h.id ? chips(h) + amount(h) : '') : '') : '') + '</div>'; };
      const trH = tr ? HBX[PIX[tr.ids[0]].hb] : null;
      const pre = [['none', 'Только фарды'], ['start', 'Начало'], ['effort', 'Усердие'], ['ihsan', 'Ихсан']];
      body = head('Мои цели на день', n ? n + ' ' + plural(n, 'цель', 'цели', 'целей') + ' · пять фардов — всегда' : 'Пока только пять фардов — выберите, что ещё хотите делать каждый день') +
        (sh.intro ? '<div class="pl-intro"><b>Цели на день.</b> Основа — пять фардов. Цели — то, что вы хотите делать каждый день, и сколько. Всё остальное отмечается в «Все нафиль». День сохранён, когда совершены фарды, и по плану, когда выполнены цели.</div>' : '') +
        '<div class="sh-sec">Быстрый старт</div><div class="hb-chips pl-pre">' + pre.map((x) => '<button class="chip" data-a="planPreset" data-v="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' +
        '<div class="sh-sec">Цели на каждый день</div><div class="card list"><div class="hb-row"><div class="li hx">' + hdBtn('fard', 'Фард', DICON.ratib) + '<div class="hx-main"><span class="li-c"><span class="li-t">Пять фардов</span><span class="li-m">Основа: все пять совершены — день сохранён</span></span><span class="li-tag">всегда</span></div></div></div>' + HB.map(row).join('') + '</div>' +
        '<div class="sh-sec">Пробую</div><div class="card list">' + (tr ? '<div class="li"><span class="li-c"><span class="li-t">' + esc(tr.ids.length === 1 ? PIX[tr.ids[0]].t : trH.t) + '</span><span class="li-m">День ' + Math.min(trialDay(tr), TRIAL_DAYS) + ' из ' + TRIAL_DAYS + ' · пропуск не портит день</span></span><span class="row" style="gap:6px"><button class="btn ghost sm" data-a="trialKeep">В цели</button><button class="btn ghost sm" data-a="trialStop">Убрать</button></span></div>'
          : '<button class="li" data-a="plTry" aria-expanded="' + !!S.plTry + '"><span class="li-c"><span class="li-t">Попробовать дело две недели</span><span class="li-m">Без давления — пропуск не портит день</span></span><span class="li-chev' + (S.plTry ? ' up' : '') + '">' + I.chev + '</span></button>') + '</div>' +
        (tr || !S.plTry ? '' : '<div class="hb-chips" style="margin-top:8px">' + HB.filter((h) => act.indexOf(h) < 0 && h.id !== 'fri' && h.id !== 'fast').map((h) => '<button class="chip" data-a="trialStart" data-v="' + (h.id === 'ratib' ? 'fajrSunna' : h.parts.join(',')) + '">' + (h.id === 'ratib' ? 'Сунна Фаджра' : h.t) + '</button>').join('') + '</div>') +
        '<p class="small sub pl-foot">' + STEADY_HADITH[0] + ' (' + STEADY_HADITH[1] + '). Начните с малого и добавляйте по одной цели. Изменения действуют с сегодняшнего дня.</p>' +
        '<button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'habit' && HBX[sh.id]) {
      // привычка из нескольких дел: отметить каждое
      const k = viewKey(), d = getDay(k), h = HBX[sh.id], dp = dayPlan(k);
      const H = dp.habits.find((x) => x.h === h) || (dp.trial && dp.trial.h === h ? dp.trial : null);
      body = head(h.t, H ? H.done + ' из ' + H.total + ' сегодня' : fmtDate(k)) + '<div class="card list">' + (H ? H.parts : h.parts.map((p) => PIX[p])).map((x) => naflRow(x.id, k, d, '')).join('') + '</div>' +
        (h.id === 'jm' ? '<p class="small sub pl-foot">Статус намаза меняется в его листе: «В мечети» или «Джамаатом».</p>' : '') +
        '<button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'nafl') {
      // все нафиль: любое добровольное поклонение, сгруппировано; привычки и проба помечены
      const k = viewKey(), d = getDay(k), dp = dayPlan(k);
      const tagOf = (id) => dp.inPlan[id] ? 'цель' : dp.inTrial[id] ? 'пробую' : '';
      body = head('Все нафиль', fmtDate(k) + (dp.ex ? ' · отмечено ' + dp.ex : '') + ' · добровольное поклонение') +
        PG.map((g) => { const xs = PI.filter((x) => x.g === g[0] && piApplies(x, k, d)); if (!xs.length) return ''; return '<div class="sh-sec">' + g[1] + '</div><div class="card list">' + xs.map((x) => naflRow(x.id, k, d, tagOf(x.id))).join('') + '</div>'; }).join('') +
        '<p class="small sub pl-foot">«И будет раб Мой приближаться ко Мне дополнительным, пока Я не полюблю его» (аль-Бухари 6502). Награду знает только Аллах.</p>' +
        '<button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'cnt' && DGOAL[sh.id] && sh.id !== 'zikr') {
      // тахаджуд / дуа после омовения / Коран: что это, сколько сегодня, цель на день
      const id = sh.id, G = DGOAL[id], k = viewKey(), d = getDay(k), v = (id === 'qiyam' ? d.q : id === 'quran' ? d.ay : d.w) || 0, goal = goalOf(id), x = PIX[id];
      const ql = S.set.qlast;
      const info = id === 'quran'
        ? '<p class="cnt-info">Аяты считаются сами, пока вы читаете в разделе «Коран»: прокрутили аят — он засчитан. Читали по бумажному мусхафу — добавьте кнопками ниже.</p>' + (ql ? '<p class="small sub cnt-src">Вы остановились: ' + D.SURAH_RU[ql.s - 1] + ', аят ' + ql.a + ' из ' + D.SURAH_AYAHS[ql.s - 1] + '.</p>' : '') + '<button class="btn ghost block" data-a="readQ">' + DICON.quran + ' ' + (ql ? 'Продолжить чтение' : 'Открыть Коран') + '</button>'
        : id === 'qiyam'
        ? '<p class="cnt-info">Ночной намаз совершают по два ракаата — после Иши и до Фаджра, лучше в последней трети ночи. Минимум — два ракаата. Пророк ﷺ обычно совершал восемь и завершал витром, всего одиннадцать. Поставьте цель, которая вам по силам: постоянное лучше большого.</p><p class="small sub cnt-src">«Ночной намаз — по два ракаата» (аль-Бухари 990, Муслим 749). Аиша: «Он не совершал больше одиннадцати ракаатов ни в Рамадан, ни в другое время» (аль-Бухари 1147, Муслим 738).</p>'
        : '<p class="cnt-info">После каждого омовения прочитайте это дуа и отметьте. Можно открывать этот лист и читать, пока не запомните.</p>' +
          '<div class="card dua-card"><p class="zk-ar" lang="ar">أَشْهَدُ أَنْ لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ</p><p class="zk-ru">Ашхаду ал-ля иляха илля-Ллаху вахдаху ля шарика лях, ва ашхаду анна Мухаммадан ‘абдуху ва расулюх.</p><p class="dua-tr">«Свидетельствую, что нет божества, кроме Аллаха, Единственного, у Которого нет сотоварища, и свидетельствую, что Мухаммад — Его раб и посланник».</p><p class="small sub">Муслим 234 · <button class="hd-link" data-a="hdOpen" data-v="wudu">награда — читать хадис</button></p></div>' +
          '<div class="sh-sec">Можно добавить</div><div class="card dua-card"><p class="zk-ar" lang="ar">اللَّهُمَّ اجْعَلْنِي مِنَ التَّوَّابِينَ، وَاجْعَلْنِي مِنَ الْمُتَطَهِّرِينَ</p><p class="zk-ru">Аллахумма-дж‘альни мина-т-таввабина ва-дж‘альни мина-ль-мутатаххирин.</p><p class="dua-tr">«О Аллах, сделай меня из числа кающихся и сделай меня из числа очищающихся».</p><p class="small sub">Дополнение в передаче ат-Тирмизи 55</p></div>';
      body = head(x.t, fmtDate(k)) + info +
        '<div class="sh-sec">Сегодня</div><div class="card cnt-big"><button class="cnt-b" data-a="step" data-v="' + id + ':-' + G.step + ':' + G.cap + '" aria-label="Убавить ' + G.step + '"' + (v ? '' : ' disabled') + '>' + I.minus + '</button><span class="col" style="align-items:center"><b class="num cnt-v">' + v + '</b><span class="small sub">' + plural(v, G.u[0], G.u[1], G.u[2]) + ' из ' + goal + '</span></span><button class="cnt-b plus" data-a="step" data-v="' + id + ':' + G.step + ':' + G.cap + '" aria-label="Добавить ' + G.step + '">' + I.plus + '</button></div>' +
        (id === 'quran' ? '<div class="hb-chips">' + [5, 10].map((n) => '<button class="chip" data-a="step" data-v="quran:' + n + ':6236">+' + n + '</button>').join('') + '</div>' : '') +
        (id === 'wudu' ? '' : '<div class="sh-sec">Цель на день' + (id === 'quran' ? ' · аятов' : '') + '</div><div class="hb-chips">' + G.opts.map((o) => '<button class="chip' + (o === goal ? ' on' : '') + '" data-a="goalSet" data-v="' + id + ':' + o + '" aria-pressed="' + (o === goal) + '">' + o + '</button>').join('') + '</div>') +
        '<p class="small sub pl-foot">' + (id === 'wudu' ? 'Пять раз в день — по одному на каждый намаз, больше отметить нельзя. ' : 'Цель действует каждый день, пока вы её не поменяете. ') + 'День «по плану», когда цель выполнена.</p><button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'qibla') {
      body = '<div class="qibla-sh">' + qiblaHtml() + '</div><button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'dayMode') {
      const k = viewKey(), d = getDay(k), m = isExc(k) ? 'h' : d.mn ? 'm' : d.t || 'n', n = dayPlan(k).hn;
      body = head('Режим дня', fmtDate(k) + (S.set.fem ? ' · только на этот день, кроме «Без намаза»' : ' · действует только на этот день')) +
        opt('dayMode', 'n', m === 'n', 'Обычный', 'Основа и мои цели') +
        opt('dayMode', 'm', m === 'm', 'Только основа', 'Тяжёлый день: пять намазов, цели отдыхают. День сохранён — значит, выполнен') +
        opt('dayMode', 't', m === 't', 'В пути', 'Сунна, которую в пути можно оставить, не считается') +
        opt('dayMode', 's', m === 's', 'Болезнь', 'Только фарды, насколько получается') +
        (S.set.fem || m === 'h' ? opt('dayMode', 'h', m === 'h', 'Без намаза', 'Месячные или после родов. Включается один раз — до «Завершить». Счёт дней подряд сохранится') : '') +
        '<p class="small sub pl-foot">«Аллах не возлагает на душу ничего сверх её возможностей» (Коран, 2:286).</p>';
    } else if (sh.type === 'mode') {
      const det = S.set.detailed !== false;
      body = head('Отметка намазов', 'Как отмечать намазы на экране «Сегодня»') + opt('mode', '1', det, 'Подробно', 'Нажатие на намаз открывает выбор: в мечети, джамаатом, сам, каза — и сунну при нём') + opt('mode', '0', !det, 'Просто', 'Одно нажатие — намаз совершён');
    } else if (sh.type === 'city') {
      const C = S.city;
      body = head('Город', 'Для расчёта времени намазов и киблы') +
        '<button class="btn gold block" data-a="locate">' + I.pin + 'Определить автоматически</button>' +
        '<label class="search">' + I.search + '<span class="sr">Поиск города</span><input type="search" data-in="city" placeholder="Например, Казань" value="' + esc(C.q) + '" autocomplete="off"></label>' +
        (C.loading ? '<div class="loading">Ищу…</div>' : '') + (C.error ? '<div class="small" style="color:var(--red-text);padding:4px 6px">' + esc(C.error) + '</div>' : '') +
        C.results.map((r, i) => '<button class="opt" data-a="pickCity" data-v="' + i + '"><span class="col grow"><span style="font-size:15px;font-weight:800">' + esc(r.name) + '</span><span class="small sub">' + esc([r.admin1, r.country].filter(Boolean).join(', ')) + '</span></span></button>').join('');
    } else if (sh.type === 'sky') {
      const cur = S.set.sky || 'live';
      body = head('Небо', 'Фон приложения') + '<div class="col" style="gap:8px">' + [['live', 'Живое', 'Настоящее небо над вашим городом: меняется с рассветом, днём, закатом и ночью; Солнце и Луна на своих местах'], ['night', 'Всегда ночь', 'Тёмное звёздное небо в любое время, Луна с настоящей фазой'], ['day', 'Всегда день', 'Спокойное дневное небо в любое время']].map((x) =>
        '<button class="opt' + (cur === x[0] ? ' on' : '') + '" data-a="setSky" data-v="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '"><span class="col grow" style="text-align:left;gap:3px"><span style="font-size:15px;font-weight:800">' + x[1] + '</span><span class="small sub" style="line-height:1.45">' + x[2] + '</span></span>' + (cur === x[0] ? I.check : '') + '</button>').join('') + '</div>' +
        '<div class="small sub" style="padding:4px 6px;line-height:1.5">Светлая или тёмная тема карточек выбирается отдельно, в пункте «Тема».</div><button class="btn ghost block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'qnav') {
      const R = S.quran.reader;
      body = head('Содержание', R ? 'Сейчас: ' + D.SURAH_RU[R.s - 1] + ', аят ' + (R.cur || R.a || 1) : '') + vQSearch() + vQSeg('qNavView', sh.view || 'surahs') + vQList(sh.view || 'surahs', S.quran.filter, tfPlan());
    } else if (sh.type === 'rdset') {
      body = vRdSet(head);
    } else if (sh.type === 'tfa') {
      body = vTfaSheet(sh);
    } else if (sh.type === 'read') {
      body = vReadSheet(sh, head);
    } else if (sh.type === 'chron') {
      body = vChron(sh.id);
    } else if (sh.type === 'gam') {
      body = head('Путь и знаки', 'Ступени, знаки, цель недели и летопись месяца') +
        '<div class="x-row" style="padding:10px 6px"><span class="col grow"><span style="font-size:15px;font-weight:700">Показывать</span><span class="small sub">Всё видно только вам</span></span><button class="switch" role="switch" aria-checked="' + gamOn() + '" aria-label="Путь и знаки" data-a="gamToggle" data-nohap="1"><i></i></button></div>' +
        '<div class="small sub" style="padding:4px 6px;line-height:1.55">Если цифры и знаки мешают искренности или давят — выключите. Учёт намазов останется как был.</div><button class="btn ghost block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'gamIntro') {
      const G = gameStats(), got = visibleBadges().filter((b) => badgeEarned(b, G));
      const show = (got.length ? got : visibleBadges()).slice(0, 3);
      body = '<div class="grab"></div><div class="gm-award">' + '<div class="row" style="justify-content:center;gap:6px">' + show.map((b, i) => emblem(b, i === 1 ? 92 : 70, got.length > 0 || i === 1)).join('') + '</div>' +
        '<span class="big-serif" style="font-size:34px;line-height:1.05">Путь и знаки</span>' +
        (got.length ? '<span class="small" style="color:var(--gold-hi);font-weight:800">По вашим отметкам уже ' + got.length + ' ' + plural(got.length, 'знак', 'знака', 'знаков') + '</span>' : '') + '</div>' +
        '<div class="gm-list">' + [['Ступени', 'растут от дней по плану — когда совершены пять фардов и все цели. Пропуск не отнимает пройденного.'], ['Знаки', 'отмечают вехи: неделя постоянства, Фаджр джамаатом, белые дни, тысяча зикров…'], ['Цель недели', '— одна небольшая личная цель по вашим слабым местам. Можно принять, сменить или пропустить.'], ['Летопись', '— итоги месяца и что стало лучше, чем в прошлом.']].map((x) => '<p><b>' + x[0] + '</b> ' + x[1] + '</p>').join('') + '<p class="sub">Всё видно только вам. Выключить можно в «Ещё → Настройки».</p></div>' +
        '<button class="btn gold block" data-a="toPath">Посмотреть мой путь</button><button class="btn ghost block" data-a="closeSheet">Позже</button>';
    } else if (sh.type === 'award') {
      const ids = sh.ids || [], bs = ids.filter((x) => x !== 'goal').map((x) => BADGES.find((b) => b.id === x)).filter(Boolean), goal = ids.indexOf('goal') >= 0;
      const main = bs[bs.length - 1];
      body = '<div class="grab"></div><div class="gm-award">' + (main ? '<div class="gm-glow">' + emblem(main, 132, true) + '</div><span class="eyebrow" style="padding:0">Новый знак</span><span class="big-serif" style="font-size:34px;line-height:1.05">' + main.t + '</span><span class="small sub" style="line-height:1.5">' + main.d + '</span>' : '<div class="gm-glow">' + emblem({ cat: 'goal', m: '✓' }, 132, true) + '</div><span class="big-serif" style="font-size:34px;line-height:1.05">Цель недели выполнена</span>') +
        (goal && main ? '<span class="small" style="color:var(--violet-text);font-weight:800">И цель недели выполнена</span>' : '') +
        (bs.length > 1 ? '<div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">' + bs.slice(0, -1).map((b) => emblem(b, 44, true)).join('') + '</div><span class="small sub">Ещё ' + (bs.length - 1) + ' ' + plural(bs.length - 1, 'знак', 'знака', 'знаков') + '</span>' : '') + '</div>' +
        '<button class="btn gold block" data-a="closeSheet">Альхамдулиллях</button><button class="btn ghost block" data-a="toPath">Мой путь</button>';
    } else if (sh.type === 'badge') {
      const b = BADGES.find((x) => x.id === sh.id), G = gameStats(), on = badgeEarned(b, G), v = Math.min(b.v(G), b.n), dt = S.gam.seen[b.id];
      body = '<div class="grab"></div><div class="gm-award">' + (on ? '<div class="gm-glow">' + emblem(b, 120, true) + '</div>' : emblem(b, 120, false)) + '<span class="eyebrow" style="padding:0;color:' + CAT[b.cat][1] + '">' + CAT[b.cat][0] + '</span><span class="big-serif" style="font-size:28px;line-height:1.05">' + b.t + '</span><span class="small sub" style="line-height:1.5">' + b.d + '</span>' +
        (on ? '<span class="small" style="font-weight:800;color:var(--emerald-text)">' + (dt ? 'Получен ' + fmtDate(dt) + (dt.slice(0, 4) !== todayKey().slice(0, 4) ? ' ' + dt.slice(0, 4) : '') : 'Получен') + '</span>' : '<span class="bar" style="height:6px;width:70%"><span style="width:' + Math.round(v / b.n * 100) + '%;background:' + CAT[b.cat][1] + '"></span></span><span class="small num" style="font-weight:800">' + v + ' из ' + b.n + '</span>') + '</div><button class="btn ghost block" data-a="closeSheet">Закрыть</button>';
    } else if (sh.type === 'times') {
      body = head('Время намазов', 'Подстройте под вашу мечеть. Изменения сразу уходят в напоминания бота.') + vTimesBody();
    } else if (sh.type === 'vib') {
      const on = S.set.vib !== false, ok = hapticAvailable();
      body = head('Вибрация и звук', 'Отклик при нажатиях и в тасбихе') +
        '<div class="x-row" style="padding:10px 6px"><span class="col grow"><span style="font-size:15px;font-weight:700">Вибрация при нажатиях</span><span class="small sub">Кнопки, отметки, тасбих</span></span><button class="switch" role="switch" aria-checked="' + on + '" aria-label="Вибрация" data-a="vibToggle" data-nohap="1"><i></i></button></div>' +
        (on ? '<div class="col" style="gap:8px;padding:4px 6px 8px"><span style="font-size:15px;font-weight:700">Сила в тасбихе</span><div class="seg" role="group" aria-label="Сила вибрации">' + [['soft', 'Мягкая'], ['medium', 'Средняя'], ['heavy', 'Сильная']].map((x) => '<button class="' + ((S.set.vibT || 'medium') === x[0] ? 'on' : '') + '" data-a="vibT" data-v="' + x[0] + '" data-nohap="1">' + x[1] + '</button>').join('') + '</div><span class="small sub" style="line-height:1.5">Каждые 33 — двойной толчок, на 100 — особый сигнал.</span></div>' +
          '<button class="btn gold block" data-a="vibTest" data-nohap="1">Проверить</button>' : '') +
        '<div class="small sub" style="padding:6px;line-height:1.55;font-size:13px">' + (ok ? 'Если на iPhone не вибрирует: «Настройки» → «Звуки, тактильные сигналы» → включите «Системные тактильные сигналы». Также вибрация отключается в режиме энергосбережения.' : (!tg ? 'Вибрация работает внутри Telegram. Откройте приложение через бота.' : 'Обновите Telegram до последней версии — в старых версиях вибрация недоступна.')) + '</div>' +
        // v3.14: тихие звуки и объём при наклоне
        '<div class="x-row" style="padding:10px 6px;border-top:1px solid var(--line);margin-top:6px"><span class="col grow"><span style="font-size:15px;font-weight:700">Тихие звуки в тасбихе</span><span class="small sub">Стук бусины, звон камня, плеск. На iPhone — если не включён беззвучный режим</span></span><button class="switch" role="switch" aria-checked="' + !!S.set.snd + '" aria-label="Тихие звуки" data-a="sndToggle"><i></i></button></div>' +
        '<div class="x-row" style="padding:10px 6px"><span class="col grow"><span style="font-size:15px;font-weight:700">Объём при наклоне</span><span class="small sub">Картинки образов слегка двигаются, когда наклоняете телефон</span></span><button class="switch" role="switch" aria-checked="' + (S.set.tilt !== false) + '" aria-label="Объём при наклоне" data-a="tiltToggle"><i></i></button></div>' +
        '<button class="btn ghost block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'method') {
      body = head('Метод расчёта', 'Влияет на время Фаджра и Иша') + METHODS.map((m) => opt('setMethod', m[0], S.set.method === m[0], m[1])).join('');
    } else if (sh.type === 'madhab') {
      body = head('Время Асра') + opt('setMadhab', 'Shafi', S.set.madhab !== 'Hanafi', 'Стандартное', 'Шафиитский, маликитский и ханбалитский мазхабы') + opt('setMadhab', 'Hanafi', S.set.madhab === 'Hanafi', 'Ханафитское', 'Аср начинается позже');
    } else if (sh.type === 'level') {
      body = head('Подробность', 'Сколько всего показывать на экранах. Что отмечать каждый день — в «Моих целях на день»') + opt('setLevel', 'start', S.set.level === 'start', 'Начало', 'Только пять намазов, одно касание') + opt('setLevel', 'effort', S.set.level === 'effort', 'Усердие', 'Статусы, сунна, азкары и тасбих') + opt('setLevel', 'ihsan', S.set.level === 'ihsan', 'Ихсан', 'Полный учёт: джамаат, каза, посты, тип дня');
    } else if (sh.type === 'hijri') {
      body = head('Дата хиджры', 'Если начало месяца у вас отличается на день') + [[-1, 'На день раньше'], [0, 'Без сдвига (Умм аль-Кура)'], [1, 'На день позже']].map((x) => opt('setHijri', x[0], (S.set.hijriAdj || 0) === x[0], x[1])).join('');
    } else if (sh.type === 'theme') {
      body = head('Тема') + [['auto', 'Как в Telegram'], ['dark', 'Тёмная'], ['light', 'Светлая']].map((x) => opt('setTheme', x[0], S.set.theme === x[0], x[1])).join('');
    } else if (sh.type === 'qada') {
      const st = (key, label, v) => '<div class="x-row" style="padding:10px 6px"><span class="col grow"><span style="font-size:15px;font-weight:700">' + label + '</span></span><span class="stepper"><button class="step" data-a="base" data-v="' + key + ':-10" aria-label="минус 10">−10</button><button class="step" data-a="base" data-v="' + key + ':-1" aria-label="минус 1">' + I.minus + '</button><span class="num" style="min-width:40px;text-align:center;font-weight:800;font-size:17px">' + v + '</span><button class="step plus" data-a="base" data-v="' + key + ':1" aria-label="плюс 1">' + I.plus + '</button><button class="step plus" data-a="base" data-v="' + key + ':10" aria-label="плюс 10">+10</button></span></div>';
      body = head('Пропуски прошлых лет', 'Сколько намазов и постов нужно восполнить за время до начала учёта в приложении') + st('qadaBase', 'Фард-намазы', S.set.qadaBase || 0) + st('fastBase', 'Дни поста Рамадана', S.set.fastBase || 0) + '<div class="small sub" style="padding:4px 6px;line-height:1.5">Новые пропуски считаются автоматически из ваших отметок.</div><button class="btn gold block" data-a="closeSheet">Готово</button>';
    } else if (sh.type === 'sync') {
      const ok = S.set.syncUrl && sync.status === 'ok';
      body = head('Таблица и бот', 'Отметки попадают в вашу Google-таблицу, бот присылает напоминания') +
        (!inTelegram ? '<div class="small" style="color:var(--amber-text);padding:4px 6px;line-height:1.5">Подключение работает только внутри Telegram.</div>' : '') +
        '<div class="small sub" style="padding:2px 6px;line-height:1.55;font-size:13px">Вставьте адрес веб-приложения из Google Apps Script (вида https://script.google.com/macros/s/…/exec). Он сохранится только в вашем облаке Telegram.</div>' +
        '<label class="search"><span class="sr">Адрес скрипта</span><input type="url" data-in="syncUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.syncDraft != null ? S.syncDraft : S.set.syncUrl) + '" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
        (S.set.syncUrl && sync.status ? '<div class="small" style="padding:2px 6px;line-height:1.5;color:' + (ok ? 'var(--emerald-text)' : 'var(--red-text)') + '">' + (ok ? 'Подключено, данные синхронизированы.' : esc(sync.status)) + '</div>' : '') +
        '<button class="btn gold block" data-a="syncSave">' + (S.set.syncUrl ? 'Сохранить и синхронизировать' : 'Подключить') + '</button>' +
        (S.set.syncUrl ? '<button class="btn ghost block" data-a="syncOff">Отключить</button>' : '');
    } else if (sh.type === 'fast') {
      const k = viewKey(), cur = getDay(k).p, fi = fastingInfo(k);
      body = head('Пост · ' + fmtDate(k), fi ? fi.text : 'Обычный день') + [['fast', 'Постился', 'Добровольный или обязательный пост'], ['qada', 'Каза поста', 'Восполнил пропущенный день Рамадана'], ['missed', 'Пропустил', 'Пропущенный день Рамадана — добавится в план восполнения']].map((o) => opt('setFast', o[0], cur === o[0], o[1], o[2])).join('') + (cur ? '<button class="btn block" data-a="setFast" data-v="" style="background:none;color:var(--sub);font-size:15px">Снять отметку</button>' : '');
    }
    return '<button class="scrim' + (enter ? ' enter' : '') + '" data-a="closeSheet" aria-label="Закрыть"></button><div class="sheet' + (sh.type === 'tfa' ? ' sh-tall sh-tfa' : sh.type === 'qnav' ? ' sh-tall' : '') + (enter ? ' enter' : '') + '" role="dialog" aria-modal="true">' + body + '</div>';
  }

  /* ===== отрисовка ===== */
  /* «Живое небо»: на слабых Android (Telegram сообщает класс LOW) и при «уменьшении движения» — без размытия и анимаций */
  const LOWFX = /Telegram-Android\/[^(]*\([^)]*;\s*LOW\)/i.test(navigator.userAgent || '');
  const REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let lastHdr = '';
  function skyDim() {
    if (!S.set.level) return 0.1;
    if (S.tab === 'quran' && S.quran.reader) return rd().bg === 'sky' ? 0.6 : 0.82;
    return { home: 0.08, zikr: 0.28, quran: 0.42, progress: 0.38, more: 0.38 }[S.tab] || 0.38;
  }
  /* v12: живое небо больше не стоит за всеми экранами — оно только в карточке текущего намаза (и в читалке, если выбран фон «Небо»).
     Остальные экраны — на спокойном фоне, и шапка Telegram окрашивается в тот же цвет. */
  const APP_BG = { dark: '#0A0E1A', light: '#F3F0E9' };
  function updateSkyBg() {
    const light = document.documentElement.classList.contains('light');
    const useSky = readingOn && rd().bg === 'sky', el = document.getElementById('sky');
    if (el) el.classList.toggle('off', !useSky);
    let hdr = readerBgColor();
    if (useSky && window.IbadaSky) {
      const o = skyOpts();
      hdr = window.IbadaSky.update({ lat: o.lat, lng: o.lng, light, dim: skyDim(), ten: o.ten, lowfx: LOWFX || REDUCE, fixed: o.fixed });
    }
    if (!hdr) hdr = light ? APP_BG.light : APP_BG.dark;
    if (hdr && hdr !== lastHdr && tg) {
      lastHdr = hdr;
      try { if (ver('6.1')) { tg.setHeaderColor(hdr); tg.setBackgroundColor(hdr); } if (ver('7.10')) tg.setBottomBarColor(hdr); } catch (e) {}
    }
  }
  const sleepScreen = () => S.tab === 'zikr' && S.zView === 'azkar' && !S.sheet && S.azTab === 'sleep';
  function applyTheme() {
    let scheme = S.set.theme === 'auto' ? (tg && tg.colorScheme ? tg.colorScheme : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) : S.set.theme;
    if (sleepScreen()) scheme = 'dark'; // перед сном — всегда тёмный экран, чтобы не слепить в темноте
    S.nightOn = sleepScreen();
    document.documentElement.classList.toggle('light', scheme === 'light');
    document.documentElement.classList.toggle('lowfx', LOWFX);
    updateSkyBg();
  }
  // Единственный «громкий» момент: отметка намаза — михраб вспыхивает светом
  function celebrate(id) {
    if (REDUCE || LOWFX) return;
    const pick = () => [document.querySelector('.hero2'), document.querySelector('.pr2[data-id="' + id + '"]')];
    pick().forEach((el) => { if (!el) return; el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit'); });
    setTimeout(() => { pick().forEach((el) => el && el.classList.remove('lit')); }, 1700);
  }
  // Заготовка вместо «Загрузка…»: силуэт экрана «Сегодня», пока читаются данные
  const vSkeleton = () => '<div class="skel" aria-label="Загрузка" role="status"><div class="between"><span class="col" style="gap:8px"><i style="width:170px;height:12px"></i><i style="width:120px;height:16px"></i></span><i style="width:48px;height:48px;border-radius:24px"></i></div><i style="height:300px;border-radius:28px"></i><i style="width:96px;height:18px"></i><i style="height:310px;border-radius:24px"></i></div>';
  let lastView = '', lastSheet = '';
  function render() {
    syncReading();
    applyTheme();
    const onb = !S.set.level;
    const reader = S.tab === 'quran' && S.quran.reader;
    const screen = $('#screen');
    // плавное появление — только когда сменился экран, а не при каждой отметке
    const view = !S.loaded ? 'load' : onb ? 'onb' : S.tab + (reader ? ':r' : '') + (S.tab === 'progress' ? ':' + S.prog.period : '') + (S.tab === 'zikr' ? ':' + S.zView : '') + (S.viewKey || '');
    const enter = view !== lastView && lastView !== '' && !REDUCE;
    lastView = view;
    screen.className = 'screen' + (onb || reader ? ' no-tabs' : '') + (reader ? ' reader' : '') + (enter ? ' enter' : '');
    // v3.17: что было на экране до перерисовки — чтобы анимировать только перемены
    const ckKey = (e) => { const b = e.closest('[data-a]'); return b ? b.dataset.a + '|' + (b.dataset.v || '') : ''; };
    const prevCk = !enter && !REDUCE ? new Set([...screen.querySelectorAll('.ck2.st-done')].map(ckKey)) : null;
    const prevAll = !!screen.querySelector('[data-goals="all"]');
    const oldHero = !enter && !REDUCE ? screen.querySelector('.hero2[data-cur]') : null, oldCur = oldHero && oldHero.dataset.cur, oldSky = oldHero && oldHero.querySelector('.hs');
    screen.innerHTML = !S.loaded ? vSkeleton() : onb ? vOnboarding() : S.tab === 'home' ? vHome() : S.tab === 'zikr' ? vZikr() : S.tab === 'quran' ? vQuran() : S.tab === 'progress' ? vProgress() : vMore();
    if (prevCk) afterRender(prevCk, prevAll, oldCur, oldSky, ckKey);
    const tabs = [['home', 'Сегодня'], ['quran', 'Коран'], ['zikr', 'Зикр'], ['progress', 'Прогресс'], ['more', 'Ещё']];
    $('#tabbar').innerHTML = onb || reader || !S.loaded ? '' : '<nav aria-label="Разделы" class="has-pill"><i class="tb-pill" aria-hidden="true"></i>' + tabs.map((t) => '<button data-a="tab" data-v="' + t[0] + '"' + (S.tab === t[0] ? ' aria-current="page"' : '') + '>' + I.tab[t[0]] + '<span>' + t[1] + '</span></button>').join('') + '</nav>';
    tabPill(tabs.findIndex((t) => t[0] === S.tab));
    // шторка выезжает один раз — при открытии; перерисовка внутри неё не повторяет анимацию
    // v3.17: праздник дня ждёт, пока по списку пройдёт золотой свет
    const held = !!(S.sheet && S.sheet.hold && Date.now() < S.sheet.hold);
    const sheetId = S.sheet && !held ? S.sheet.type + ':' + (S.sheet.id || '') : '';
    const sheetEnter = !!sheetId && sheetId !== lastSheet;
    const oldSheet = document.querySelector('#overlay .sheet'), keepTop = !sheetEnter && oldSheet && !(S.sheet && S.sheet.top) ? oldSheet.scrollTop : 0;
    if (S.sheet) delete S.sheet.top;
    lastSheet = sheetId;
    // v3.17: лист возвращается в строку, из которой раскрылся
    let ghost = null;
    if (oldSheet && !S.sheet && sheetFrom && !REDUCE) { ghost = [oldSheet, document.querySelector('#overlay .scrim')]; ghost.forEach((g) => g && g.remove()); }
    const fAge = S.sheet && S.sheet.rise ? Date.now() - S.sheet.rise : 1e9;
    if (fAge < 120 && oldSheet && !stFlip) stFlip = { t: S.sheet.rise, y: new Map([...oldSheet.querySelectorAll('[data-a="setStatus"]')].map((e) => [e.dataset.v, e.getBoundingClientRect().top])) };
    const flip = stFlip && fAge < 520 && stFlip.t === S.sheet.rise ? stFlip : null; if (!flip) stFlip = null;
    $('#overlay').innerHTML = vBlind() + vRun() + (held ? '' : vSheet(sheetEnter)) + (S.toast ? '<div class="toast" role="status">' + esc(S.toast) + '</div>' : '');
    if (ghost) sheetBack(ghost);
    // v3.17.2: после отметки статусы плавно уходят вниз, освобождая место сунне наверху
    if (flip) document.querySelectorAll('#overlay .sheet [data-a="setStatus"]').forEach((e) => { const y0 = flip.y.get(e.dataset.v); if (y0 == null || !e.animate) return; const dy = y0 - e.getBoundingClientRect().top; if (Math.abs(dy) > 1) e.animate([{ transform: 'translateY(' + dy.toFixed(1) + 'px)' }, { transform: 'none' }], { duration: 520, delay: -fAge, easing: 'cubic-bezier(.25,.8,.25,1)' }); });
    if (sheetEnter) { const ns = document.querySelector('#overlay .sheet'), tf = tapFrom && Date.now() - tapFrom.t < 900 ? tapFrom : null; sheetFrom = ns && tf && !REDUCE && sheetGrow(ns, tf) ? tf : null; }
    else if (!S.sheet) sheetFrom = null;
    tapFrom = null;
    if (keepTop) { const ns = document.querySelector('#overlay .sheet'); if (ns) ns.scrollTop = keepTop; }
    syncBackButton();
    tiltSync();
    if (document.querySelector('.qibla[data-qv]')) qLoop();
  }
  /* ===== v3.17: анимации интерфейса ===== */
  let lastTabIdx = null, tapFrom = null, sheetFrom = null, stFlip = null;
  // галочка рисуется и «выскакивает»; когда закрыта последняя цель — по списку один раз проходит золотой свет;
  // когда наступает новый намаз — небо переходит в новую фазу на глазах
  // экран часто перерисовывается дважды подряд (отметка, потом «день по плану») — анимации переживают повторную перерисовку
  const FX = { ck: {}, sweep: 0, sky: null };
  function afterRender(prevCk, prevAll, oldCur, oldSky, ckKey) {
    const screen = $('#screen'), now = Date.now();
    screen.querySelectorAll('.ck2.st-done').forEach((e) => { const k = ckKey(e); if (!k) return; if (!prevCk.has(k)) FX.ck[k] = now; const age = now - (FX.ck[k] || 0);
      if (age < 700) { e.classList.add('pop'); e.style.setProperty('--fx', -age + 'ms'); } });
    const g = screen.querySelector('[data-goals="all"] > .card');
    if (!g) FX.sweep = 0; else if (!prevAll) FX.sweep = now;
    const sa = now - FX.sweep;
    if (g && FX.sweep && sa < 2200) { g.classList.add('gl-done'); g.insertAdjacentHTML('beforeend', '<i class="gl-sweep" aria-hidden="true" style="animation-delay:' + (250 - sa) + 'ms"></i>'); }
    const nh = screen.querySelector('.hero2[data-cur]'), hs = nh && nh.querySelector('.hs');
    if (oldSky && hs && nh.dataset.cur !== oldCur) {
      FX.sky = { el: oldSky, t: now };
      oldSky.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 2200, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => { oldSky.remove(); if (FX.sky && FX.sky.el === oldSky) FX.sky = null; };
    }
    if (FX.sky && hs && now - FX.sky.t < 2200) { hs.after(FX.sky.el); nh.classList.add('h-chg'); nh.style.setProperty('--fx', (700 - (now - FX.sky.t)) + 'ms'); }
  }
  // нижняя панель: стеклянная капля перетекает — передний край быстрый, задний догоняет
  function tabPill(i) {
    const nav = $('#tabbar nav'), p = nav && nav.querySelector('.tb-pill'); if (!p || i < 0) { lastTabIdx = null; return; }
    const bs = nav.querySelectorAll('button'), at = (j) => [bs[j].offsetLeft + 3, nav.clientWidth - bs[j].offsetLeft - bs[j].offsetWidth + 3];
    const prev = lastTabIdx, to = at(i); lastTabIdx = i;
    if (prev == null || prev === i || REDUCE || !bs[prev]) { p.style.left = to[0] + 'px'; p.style.right = to[1] + 'px'; return; }
    const from = at(prev); p.style.transition = 'none'; p.style.left = from[0] + 'px'; p.style.right = from[1] + 'px'; void p.offsetWidth;
    const F = '.24s cubic-bezier(.3,.8,.3,1)', L = '.5s cubic-bezier(.3,1.35,.4,1) .05s';
    p.style.transition = i > prev ? 'right ' + F + ', left ' + L : 'left ' + F + ', right ' + L;
    p.style.left = to[0] + 'px'; p.style.right = to[1] + 'px';
  }
  // лист вырастает из строки, на которую нажали: сначала окно размером со строку, потом весь лист
  const shClip = (s, r, rad) => 'inset(0px ' + Math.max(0, s.right - r.right).toFixed(1) + 'px ' + Math.max(0, s.height - r.height).toFixed(1) + 'px ' + Math.max(0, r.left - s.left).toFixed(1) + 'px round ' + rad + 'px)';
  function sheetGrow(el, tf) {
    const r = tf.r, s = el.getBoundingClientRect();
    if (!el.animate || r.height > s.height || r.bottom < 0 || r.top > innerHeight) return false;
    el.classList.remove('enter');
    const E = 'cubic-bezier(.22,.9,.24,1.03)';
    el.animate([{ transform: 'translateY(' + (r.top - s.top).toFixed(1) + 'px)', clipPath: shClip(s, r, 18) }, { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 30px)' }], { duration: 460, easing: E });
    [...el.children].forEach((c) => c.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 460 }));
    if (tf.el) { // строка на месте, пока лист раскрывается
      const tw = tf.el.cloneNode(true); tw.removeAttribute('data-a'); tw.querySelectorAll('[data-a],[id]').forEach((x) => { x.removeAttribute('data-a'); x.removeAttribute('id'); });
      tw.className += ' sh-twin'; tw.setAttribute('aria-hidden', 'true');
      Object.assign(tw.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 32, pointerEvents: 'none' });
      $('#overlay').appendChild(tw);
      tw.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' }).onfinish = () => tw.remove();
    }
    return true;
  }
  function sheetBack(ghost) {
    const sh = ghost[0], sc = ghost[1], ov = $('#overlay');
    const back = sheetFrom.key && [...$('#screen').querySelectorAll('[data-a]')].find((e) => e.dataset.a + '|' + (e.dataset.v || '') === sheetFrom.key);
    const r = back ? back.getBoundingClientRect() : sheetFrom.r;
    sh.style.pointerEvents = 'none'; ov.appendChild(sh); if (sc) { sc.style.pointerEvents = 'none'; ov.insertBefore(sc, sh); }
    const s = sh.getBoundingClientRect();
    if (r.height > s.height || r.bottom < 0 || r.top > innerHeight) { sh.remove(); if (sc) sc.remove(); return; }
    [...sh.children].forEach((c) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }));
    sh.animate([{ transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 30px)' }, { transform: 'translateY(' + (r.top - s.top).toFixed(1) + 'px)', clipPath: shClip(s, r, 18), opacity: 0.2 }], { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).onfinish = () => sh.remove();
    if (sc) sc.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' }).onfinish = () => sc.remove();
  }
  function openFromLink() {
    let v = '';
    try { v = new URLSearchParams(location.search).get('open') || (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || ''; } catch (e) {}
    if (!v || !S.set.level) return;
    if (v === 'morning' || v === 'evening' || v === 'sleep') { S.tab = 'zikr'; S.zView = 'azkar'; S.azTab = v; }
    else if (v === 'progress') S.tab = 'progress';
    else if (PRAYERS.some((p) => p.id === v)) { S.tab = 'home'; S.viewKey = null; S.sheet = { type: 'status', id: v }; }
    else return;
    render(); $('#scroll').scrollTop = 0;
  }
  function slReturn() { if (S.slBack) { S.slBack = null; S.tab = 'zikr'; S.zView = 'azkar'; S.azTab = 'sleep'; } }
  function syncBackButton() {
    if (!tg || !tg.BackButton || !ver('6.1')) return;
    const need = !!S.sheet || (S.tab === 'quran' && S.quran.reader) || (S.viewKey && S.viewKey !== todayKey()) || (S.set.level && S.tab !== 'home');
    if (need && !S.blind) tg.BackButton.show(); else tg.BackButton.hide();
  }
  function goBack() {
    if (S.blind) { A.blindOff(); return; }
    if (S.run) { A.runClose(); return; }
    // «Назад» в разделе «Зикр»: сначала закрывается лист, потом подэкран, потом — на главный экран раздела
    if (!S.sheet && S.tab === 'zikr' && S.zView === 'azkar' && S.azTab) { A.azOpen(''); return; }
    if (!S.sheet && S.tab === 'zikr' && S.zView === 'zlist') { A.zView('tasbih'); return; }
    if (!S.sheet && S.tab === 'zikr' && S.zView !== 'azkar') { A.azOpen(''); return; }
    if (S.sheet) { S.sheet = null; }
    else if (S.tab === 'quran' && S.quran.reader) { S.quran.reader = null; slReturn(); }
    else if (S.viewKey && S.viewKey !== todayKey()) { S.viewKey = null; }
    else if (S.tab !== 'home') { S.tab = 'home'; $('#scroll').scrollTop = 0; }
    render();
  }
  let toastTimer = null;
  // план дня только что выполнен — одно тихое «Альхамдулиллях» (а не после каждой отметки)
  function planToast(k, was) {
    if (k !== todayKey()) return false;
    const dp = dayPlan(k);
    if (dp.state === was || (dp.state !== 'saved' && dp.state !== 'plan')) return false;
    haptic('notify', 'success');
    const seen = S.gam.cel || {};
    if (!S.sheet && S.tab === 'home' && seen[dp.state] !== k) { S.gam.cel = Object.assign({}, seen, { [dp.state]: k }); saveGam(); const wait = REDUCE || dp.state !== 'plan' || !dp.hn ? 0 : 1700; S.sheet = { type: 'cel', id: dp.state, hold: wait ? Date.now() + wait : 0 }; render(); if (wait) setTimeout(() => { if (S.sheet && S.sheet.hold) { delete S.sheet.hold; render(); } }, wait); return true; }
    toast(dp.state === 'plan' ? 'Альхамдулиллях, день по плану' : 'Альхамдулиллях, все пять намазов — день сохранён'); return true;
  }
  function toast(msg) { S.toast = msg; render(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { S.toast = ''; render(); }, 2200); }

  /* ===== геолокация ===== */
  function setLocation(lat, lng, city, tz) {
    S.set.lat = Math.round(lat * 10000) / 10000; S.set.lng = Math.round(lng * 10000) / 10000;
    S.set.city = city || ''; S.set.tz = tz || (Intl.DateTimeFormat().resolvedOptions().timeZone || '');
    if (!S.set.method || S.set.method === 'MuslimWorldLeague') S.set.method = guessMethod(S.set.tz);
    saveSettings(); S.sheet = null; render(); toast('Время намазов рассчитано');
  }
  function guessMethod(tz) {
    if (!tz) return 'MuslimWorldLeague';
    if (/Dubai|Muscat/.test(tz)) return 'Dubai';
    if (/Riyadh|Aden|Bahrain/.test(tz)) return 'UmmAlQura';
    if (/Kuwait/.test(tz)) return 'Kuwait';
    if (/Qatar/.test(tz)) return 'Qatar';
    if (/Istanbul/.test(tz)) return 'Turkey';
    if (/Cairo/.test(tz)) return 'Egyptian';
    if (/Karachi|Dhaka|Kolkata/.test(tz)) return 'Karachi';
    if (/Singapore|Kuala_Lumpur|Jakarta/.test(tz)) return 'Singapore';
    return 'MuslimWorldLeague';
  }
  function locate() {
    const viaBrowser = () => {
      if (!navigator.geolocation) { S.sheet = { type: 'city' }; render(); return; }
      navigator.geolocation.getCurrentPosition((pos) => setLocation(pos.coords.latitude, pos.coords.longitude, ''), () => { S.sheet = { type: 'city' }; render(); toast('Не удалось определить — выберите город'); }, { timeout: 10000, maximumAge: 3600000 });
    };
    if (tg && ver('8.0') && tg.LocationManager) {
      const lm = tg.LocationManager;
      const go = () => {
        if (!lm.isLocationAvailable) { viaBrowser(); return; }
        lm.getLocation((loc) => {
          if (loc && loc.latitude != null) setLocation(loc.latitude, loc.longitude, '');
          else if (lm.isAccessRequested && !lm.isAccessGranted) { toast('Разрешите доступ к геолокации в настройках'); try { lm.openSettings(); } catch (e) {} }
          else { S.sheet = { type: 'city' }; render(); }
        });
      };
      if (lm.isInited) go(); else lm.init(go);
    } else viaBrowser();
  }
  let cityTimer = null;
  function searchCity(q) {
    S.city.q = q; clearTimeout(cityTimer);
    if (q.trim().length < 2) { S.city.results = []; S.city.error = ''; renderSheetKeepFocus(); return; }
    cityTimer = setTimeout(async () => {
      S.city.loading = true; S.city.error = ''; renderSheetKeepFocus();
      try {
        const r = await fetch(GEO_API + '?count=8&language=ru&format=json&name=' + encodeURIComponent(q.trim()));
        const j = await r.json();
        S.city.results = (j.results || []).map((x) => ({ name: x.name, admin1: x.admin1, country: x.country, lat: x.latitude, lng: x.longitude, tz: x.timezone }));
        if (!S.city.results.length) S.city.error = 'Ничего не найдено. Попробуйте другое написание.';
      } catch (e) { S.city.results = []; S.city.error = 'Нет связи с сервисом поиска. Попробуйте позже или определите автоматически.'; }
      S.city.loading = false; renderSheetKeepFocus();
    }, 400);
  }
  function renderSheetKeepFocus() {
    const inp = document.querySelector('[data-in="city"]');
    const pos = inp ? inp.selectionStart : null;
    $('#overlay').innerHTML = vSheet();
    const n = document.querySelector('[data-in="city"]');
    if (n && inp) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
  }

  /* ===== компас ===== */
  /* Курс телефона (куда смотрит верх экрана) в градусах по часовой стрелке от севера.
     Порядок источников: 1) webkitCompassHeading (iPhone, самый точный); 2) deviceorientationabsolute (Android);
     3) Telegram DeviceOrientation. Значения сглаживаются, поворот рисуется SVG-атрибутом (надёжно в Safari). */
  let compassSource = '', compassSmooth = null, compassGotData = false;
  function startCompass() {
    const qb = qiblaBearing(); if (qb == null) return;
    S.compassOn = true; render();
    const update = (raw, src) => {
      if (raw == null || isNaN(raw)) return;
      compassGotData = true; compassSource = src;
      const h0 = ((raw % 360) + 360) % 360;
      if (compassSmooth == null) compassSmooth = h0;
      else { const d = ((h0 - compassSmooth + 540) % 360) - 180; compassSmooth = (compassSmooth + d * 0.3 + 360) % 360; }
      const heading = compassSmooth;
      S.heading = heading;
      const rot = ((qb - heading) % 360 + 360) % 360;
      const aligned = S.qiblaAligned ? rot < 7 || rot > 353 : rot < 3 || rot > 357;
      if (aligned && !S.qiblaAligned) qLockT = performance.now();
      // v3.17: у направления на киблу компас «защёлкивается» — кибла ровно вверху, компас светится
      const qw = document.querySelector('.qibla'); if (qw) { if (aligned && !qw.classList.contains('lock')) { qw.classList.remove('lock'); void qw.offsetWidth; } qw.classList.toggle('lock', aligned); }
      const hint = document.getElementById('qiblaHint');
      if (hint) hint.textContent = aligned ? 'Вы смотрите на Каабу' : (rot < 180 ? 'Поворачивайтесь вправо' : 'Поворачивайтесь влево') + ', держа телефон ровно';
      const deg = document.getElementById('qiblaDeg');
      if (deg) deg.textContent = 'Телефон смотрит на ' + Math.round(aligned ? qb : heading) + '° · кибла ' + Math.round(qb) + '°';
      if (aligned && !S.qiblaAligned) haptic('notify', 'success');
      S.qiblaAligned = aligned; qLoop();
    };
    const useTelegram = () => {
      if (!(tg && ver('8.0') && tg.DeviceOrientation)) { toast('Компас недоступен на этом устройстве'); return; }
      const ios = tg.platform === 'ios' || tg.platform === 'macos';
      tg.onEvent('deviceOrientationChanged', () => {
        const a = tg.DeviceOrientation.alpha; if (a == null) return;
        const deg = a * 180 / Math.PI;
        update(ios ? 270 - deg : 360 - deg, 'tg');
      });
      tg.DeviceOrientation.start({ refresh_rate: 50, need_absolute: true }, (ok) => { if (!ok) toast('Компас недоступен'); });
    };
    browserCompass(update, useTelegram);
  }
  function browserCompass(update, fallback) {
    let used = false;
    const handler = (e) => {
      if (e.webkitCompassHeading != null && !isNaN(e.webkitCompassHeading)) update(e.webkitCompassHeading, 'ios');
      else if (e.absolute && e.alpha != null) update(360 - e.alpha, 'abs');
    };
    const attach = () => {
      used = true;
      window.addEventListener('deviceorientationabsolute', handler);
      window.addEventListener('deviceorientation', handler);
      setTimeout(() => { if (!compassGotData) { window.removeEventListener('deviceorientationabsolute', handler); window.removeEventListener('deviceorientation', handler); fallback(); } }, 1500);
    };
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then((r) => { if (r === 'granted') attach(); else fallback(); }).catch(() => fallback());
    } else if (window.DeviceOrientationEvent) attach();
    else fallback();
    return used;
  }

  /* ===== v3.14: «Мой сад» — образы за всё время ===== */
  const GD_LIST = [['azim', 'palm', 'Сад'], ['hawqala', 'gem', 'Сокровищница'], ['kalimatan', 'mizan', 'Весы'], ['tahlilFull', 'free', 'Освобождение'], ['subhanbihamdi', 'foam', 'Море']];
  // ступени сада и сокровищницы: растут годами
  const GD_STAGE = { palm: [[1, 'Роща'], [100, 'Сад'], [1000, 'Оазис'], [10000, 'Сады']], gem: [[1, 'Горсть'], [100, 'Шкатулка'], [1000, 'Сундук'], [10000, 'Сокровищница']] };
  function ziLife(id) { const zi = D.ZIKRS.findIndex((z) => z.id === id); let total = 0, d100 = 0; Object.keys(S.days).forEach((k) => { const n = ((S.days[k].z || [])[zi] || 0); total += n; if (n >= 100) d100++; }); return { total, d100, zi }; }
  function vGarden() {
    const nf = (n) => n.toLocaleString('ru-RU'), out = [];
    const L = GD_LIST.map((x) => Object.assign({ id: x[0], kind: x[1], name: x[2] }, ziLife(x[0])));
    const started = L.filter((x) => x.total).length;
    out.push('<div class="gd-head"><span class="eyebrow" style="padding:0">Мой сад</span><span class="gd-h">' + (started ? 'Всё, что вы сказали, — здесь' : 'Сад ещё пуст') + '</span>' +
      '<span class="small sub" style="line-height:1.5">Образы зикров за всё время. Сама награда — у Аллаха, и только Он знает её меру.</span></div>');
    L.forEach((x) => {
      const z = D.ZIKRS[x.zi], st = GD_STAGE[x.kind];
      let c, before = 0, big, line, prog = '';
      if (x.kind === 'palm' || x.kind === 'gem') {
        c = Math.min(x.total, 100); before = Math.max(0, x.total - 100);
        big = nf(x.total) + ' ' + (x.kind === 'palm' ? plural(x.total, 'пальма', 'пальмы', 'пальм') : plural(x.total, 'сокровище', 'сокровища', 'сокровищ'));
        const cur = st.filter((y) => x.total >= y[0]).pop(), nx = st.find((y) => x.total < y[0]); x.stage = st.filter((y) => x.total >= y[0]).length;
        line = cur ? cur[1] : 'Ещё не начато';
        if (nx) { const from = cur ? cur[0] : 0, fr = (x.total - from) / (nx[0] - from);
          prog = '<span class="bar gd-bar"><span style="width:' + Math.max(2, Math.round(fr * 100)) + '%"></span></span><span class="small sub">До ступени «' + nx[1] + '» — ' + nf(nx[0] - x.total) + '</span>'; }
        else prog = '<span class="small sub">Все ступени пройдены, ма ша Аллах</span>';
      } else if (x.kind === 'mizan') {
        c = Math.min(x.total, 100); big = nf(x.total) + ' ' + plural(x.total, 'раз', 'раза', 'раз'); line = 'Лёгкие для языка — тяжёлые на весах';
      } else {
        c = x.d100 ? 100 : 0; big = nf(x.d100) + ' ' + plural(x.d100, 'день', 'дня', 'дней') + ' по сто';
        line = x.kind === 'free' ? (x.d100 ? 'Каждый — как освобождение десяти рабов' : 'Сто раз за день — как освобождение десяти рабов') : (x.d100 ? 'Каждый — прощение грехов, даже если их как пены морской' : 'Сто раз за день — прощение грехов, даже как пена морская');
        if (x.total) prog = '<span class="small sub">Всего сказано: ' + nf(x.total) + '</span>';
      }
      out.push('<button class="card gd-c' + (x.total ? '' : ' empty') + '" data-a="gdGo" data-v="' + x.zi + '" aria-label="' + esc(x.name) + ': ' + esc(big) + '. Открыть тасбих">' + vZImg(z, c, { life: true, before, stage: x.stage || 0 }) +
        '<span class="gd-i"><span class="between" style="align-items:baseline;gap:10px"><span class="gd-n">' + x.name + '</span><span class="gd-big num">' + big + '</span></span>' +
        '<span class="gd-l">' + line + '</span>' + prog + '<span class="gd-z">' + esc(z.short) + ' ' + I.chev + '</span></span></button>');
    });
    out.push('<p class="small sub" style="text-align:center;margin:14px 10px 0;line-height:1.5">Нажмите на образ, чтобы продолжить зикр.</p>');
    return out.join('');
  }

  /* ===== v3.14: объём при наклоне телефона — карточка образа чуть поворачивается, небо смещается, по стеклу бежит блик ===== */
  let tiltOn = false, tiltB0 = null, tiltG0 = null, tiltX = 0, tiltY = 0, tiltRaf = 0, tiltSrc = '', tiltGot = false;
  function tiltPaint() {
    tiltRaf = 0;
    document.querySelectorAll('.zi').forEach((el) => { el.classList.add('tilt'); el.style.setProperty('--tx', tiltX.toFixed(3)); el.style.setProperty('--ty', tiltY.toFixed(3)); });
  }
  function tiltFeed(beta, gamma) { // градусы
    if (beta == null || gamma == null || isNaN(beta)) return;
    tiltGot = true;
    if (tiltB0 == null) { tiltB0 = beta; tiltG0 = gamma; }
    tiltB0 += (beta - tiltB0) * 0.015; tiltG0 += (gamma - tiltG0) * 0.015; // медленно привыкаем к тому, как держат телефон
    const nx = clamp((gamma - tiltG0) / 18, -1, 1), ny = clamp((beta - tiltB0) / 18, -1, 1);
    tiltX += (nx - tiltX) * 0.25; tiltY += (ny - tiltY) * 0.25;
    if (!tiltRaf) tiltRaf = requestAnimationFrame(tiltPaint);
  }
  const tiltTg = () => { const o = tg.DeviceOrientation; if (o.beta != null) tiltFeed(o.beta * 180 / Math.PI, o.gamma * 180 / Math.PI); };
  const tiltWin = (e) => tiltFeed(e.beta, e.gamma);
  function tiltStart() {
    if (tiltOn || REDUCE) return; tiltOn = true; tiltB0 = null;
    if (tg && ver('8.0') && tg.DeviceOrientation && tg.platform !== 'unknown') {
      tiltSrc = 'tg'; tg.onEvent('deviceOrientationChanged', tiltTg);
      if (!S.compassOn) try { tg.DeviceOrientation.start({ refresh_rate: 40 }); } catch (e) {}
    } else if (window.DeviceOrientationEvent) { tiltSrc = 'win'; window.addEventListener('deviceorientation', tiltWin); } // без запроса разрешения: нет данных — нет и движения
  }
  function tiltStop() {
    if (!tiltOn) return; tiltOn = false;
    if (tiltSrc === 'tg') { try { tg.offEvent('deviceOrientationChanged', tiltTg); if (!S.compassOn) tg.DeviceOrientation.stop(); } catch (e) {} }
    if (tiltSrc === 'win') window.removeEventListener('deviceorientation', tiltWin);
    tiltSrc = '';
  }
  function tiltSync() { if (S.set.tilt !== false && document.querySelector('.zi') && !document.hidden) tiltStart(); else tiltStop(); if (tiltOn && tiltGot && !tiltRaf) tiltRaf = requestAnimationFrame(tiltPaint); }

  /* ===== v3.14: тихие звуки (по желанию, по умолчанию выключены) — синтезируются, без файлов =====
     На iPhone звук идёт, только если не включён беззвучный режим. */
  let actx = null;
  function sfx(kind) {
    if (!S.set.snd) return;
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { return; }
    const t = actx.currentTime + 0.005, out = actx.createGain(); out.gain.value = 0.22; out.connect(actx.destination);
    const tone = (f, d, type, g, at, f2) => { const o = actx.createOscillator(), e = actx.createGain(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t + at); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + at + d);
      e.gain.setValueAtTime(0.0001, t + at); e.gain.exponentialRampToValueAtTime(g, t + at + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
      o.connect(e); e.connect(out); o.start(t + at); o.stop(t + at + d + 0.03); };
    if (kind === 'bead') { tone(1900, 0.035, 'triangle', 0.35, 0, 1100); tone(420, 0.05, 'sine', 0.25, 0, 300); }
    else if (kind === 'palm') { tone(660, 0.28, 'sine', 0.22, 0, 990); tone(1320, 0.18, 'sine', 0.08, 0.02); }
    else if (kind === 'gem') { tone(1760, 0.5, 'sine', 0.18, 0); tone(2637, 0.35, 'sine', 0.08, 0.01); }
    else if (kind === 'foam') { tone(380, 0.09, 'sine', 0.25, 0, 1100); }
    else if (kind === 'mizan') { tone(1046, 0.45, 'sine', 0.12, 0); tone(1568, 0.3, 'sine', 0.06, 0.02); }
    else if (kind === 'free') { tone(2900, 0.06, 'triangle', 0.12, 0); tone(784, 0.4, 'sine', 0.12, 0.03); }
    else if (kind === 'shine') { tone(2093, 0.3, 'sine', 0.07, 0); }
    else if (kind === 'mile') { [523, 659, 784].forEach((f, i) => tone(f, 0.6, 'sine', 0.12, i * 0.07)); }
    else if (kind === 'fin') { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 1.1, 'sine', 0.12, i * 0.09)); tone(2093, 1.2, 'sine', 0.04, 0.45); }
  }
  /* ===== Коран ===== */
  /* ===== действия ===== */
  const A = {
    onbLevel(v) { S.onbLevel = v; haptic('select'); render(); },
    onbPick(v) { const p = S.onbPick = Object.assign({}, S.onbPick); p[v] = !p[v]; if (v === 'ratib' && p.ratib) p.fajrSunna = false; if (v === 'fajrSunna' && p.fajrSunna) p.ratib = false; haptic('select'); render(); },
    onbWho(v) { S.onbWho = S.onbWho === v ? '' : v; haptic('select'); render(); },
    onbStart() { if (S.onbWho === '1') S.set.fem = true; const items = onbItems(); S.set.level = items.length >= 8 ? 'ihsan' : items.length ? 'effort' : 'start'; S.set.plan = { h: [['20000101', packItems(items)]] }; S.set.v3intro = 1; saveSettings(); haptic('notify', 'success'); render(); $('#scroll').scrollTop = 0; },
    tab(v) { const sub = v.split(':'); v = sub[0]; if (sub[1]) S.prog.period = sub[1]; if (S.tab === v && v === 'quran') S.quran.reader = null; if (S.tab === v && v === 'zikr') { S.zView = 'azkar'; S.azTab = null; } S.tab = v; S.sheet = null; render(); $('#scroll').scrollTop = 0; },
    zikr(v) { const p = String(v).split(':'); S.zView = p[0]; if (p[1]) S.azTab = p[1]; S.tab = 'zikr'; render(); $('#scroll').scrollTop = 0; },
    // хадис открывается поверх листа, из которого его позвали (план, намаз), и «Назад» возвращает туда же
    hdOpen(id) { S.hdPrev = S.sheet && S.sheet.type !== 'hadith' ? Object.assign({}, S.sheet, { intro: 0 }) : null; S.sheet = { type: 'hadith', id }; haptic('select'); render(); },
    hdBack() { S.sheet = S.hdPrev || null; S.hdPrev = null; render(); },
    hdCopy(id) { const h = HD[id]; if (!h) return; copyText(h.x + ' (' + h.s + (h.g ? ', ' + h.g : '') + ')'); },
    habitTog(hid) { const h = HBX[hid], cur = planNow(), on = h.parts.some((p) => cur.indexOf(p) >= 0); setPlanItems(on ? cur.filter((p) => h.parts.indexOf(p) < 0) : cur.concat(hid === 'jm' ? ['jm_fajr'] : h.parts)); if (S.sheet && S.sheet.type === 'plan') S.plOpen = on ? '' : hid; haptic('select'); render(); },
    partTog(id) { const cur = planNow(), on = cur.indexOf(id) >= 0, h = HBX[PIX[id].hb], left = cur.filter((p) => p !== id); if (on && !h.parts.some((p) => left.indexOf(p) >= 0)) { toast('Чтобы убрать цель, выключите её целиком'); return; } setPlanItems(on ? left : cur.concat(id)); haptic('select'); render(); },
    trialStart(v) { setTrial(v.split(',')); S.set.sugNext = addDays(todayKey(), TRIAL_DAYS); saveSettings(); haptic('notify', 'success'); toast('Пробуем две недели. Пропуск не испортит день'); render(); },
    trialKeep() { const tr = trialSt(); if (!tr) return; const cur = planNow(); setTrial(null); setPlanItems(cur.concat(tr.ids.filter((p) => cur.indexOf(p) < 0))); S.set.sugNext = addDays(todayKey(), 14); saveSettings(); haptic('notify', 'success'); toast('Теперь это ваша постоянная цель. Альхамдулиллях'); render(); },
    trialMore() { const tr = trialSt(); if (!tr) return; setTrial(tr.ids); haptic('select'); toast('Ещё две недели'); render(); },
    trialStop() { setTrial(null); S.set.sugNext = addDays(todayKey(), 14); saveSettings(); haptic('select'); render(); },
    planPreset(v) { setPlanItems(v === 'none' ? [] : (PRESET[v] || []).slice()); haptic('notify', 'success'); toast(v === 'none' ? 'Только пять фардов — добавляйте цели по одной' : 'Набор «' + { start: 'Начало', effort: 'Усердие', ihsan: 'Ихсан' }[v] + '» — поправьте под себя'); render(); },
    dayMode(v) { const k = viewKey(), d = ensureDay(k), wasExc = isExc(k); if (v === 'h') { excSet(k, true); delete d.mn; d.t = 'n'; } else { if (wasExc) excSet(k, false); if (v === 'm') { d.mn = 1; d.t = 'n'; } else { delete d.mn; d.t = v; } } if (k === todayKey()) S.set.retSeen = k; saveDay(k); S.sheet = null; haptic('select'); if (v === 'h' || wasExc) { dataVer++; timesChanged(); toast(v === 'h' ? 'Хорошо. Пока не нажмёте «Завершить», намазы не ждём, а ваш счёт дней сохранится' : 'Дни без намаза завершены'); } else { saveSettings(); render(); } },
    tabProgPath() { S.sheet = null; S.tab = 'progress'; if (gamOn()) S.prog.period = 'path'; render(); const sc = document.getElementById('scroll'); if (sc) sc.scrollTop = 0; },
    fem(v) { const on = v === '1'; S.set.fem = on; if (!on && isExc(todayKey())) excSet(todayKey(), false); S.sheet = null; dataVer++; haptic('select'); timesChanged(); },
    lrnGo(v) { const p = v.split(':'); lrnStart(p[0], p[1] === 'r'); },
    lrnPick(v) { const sh = S.sheet; if (!sh || sh.res) return; sh.pick = +v; haptic('select'); render(); },
    lrnTile(v) { const sh = S.sheet; if (!sh || sh.res || sh.sel.indexOf(+v) >= 0) return; sh.sel.push(+v); haptic('select'); render(); },
    lrnUntile(v) { const sh = S.sheet; if (!sh || sh.res) return; sh.sel.splice(+v, 1); haptic('select'); render(); },
    lrnCheck() {
      const sh = S.sheet; if (!sh || sh.res) return; const u = lrnU(sh.id), ex = sh.q[sh.i]; let ok = false;
      if (ex.k === 'mean') ok = ex.opts[sh.pick] === u.ph[ex.p].ru;
      else if (ex.k === 'next' || ex.k === 'say') ok = ex.opts[sh.pick] === u.ph[ex.p].tr;
      else if (ex.k === 'build') ok = sh.sel.length === ex.ans.length && sh.sel.every((ti, j) => lrnNorm(ex.tiles[ti].w) === lrnNorm(ex.ans[j]));
      else if (ex.k === 'order') ok = sh.sel.every((ti, j) => u.ph[ex.tiles[ti]].tr === u.ph[ex.ans[j]].tr);
      sh.res = ok ? 'ok' : 'bad';
      if (!ok) { sh.errs++; sh.q.push(Object.assign({}, ex)); }
      haptic('notify', ok ? 'success' : 'warning'); render();
    },
    lrnNext() {
      const sh = S.sheet; if (!sh) return; sh.i++; sh.sel = []; sh.pick = -1; sh.res = '';
      if (sh.i >= sh.q.length && sh.gain === undefined) {
        const u = lrnU(sh.id), st = Object.assign({ l: 0, n: 0 }, S.learn.u[sh.id]), t = todayKey(), L = lrnLessons(u);
        if (sh.review) { st.n = (st.n || 0) + 1; st.rv = addDays(t, LRN_GAP[Math.min(st.n, LRN_GAP.length - 1)]); sh.gain = 5; }
        else { st.l = Math.max(st.l, sh.n + 1); if (st.l >= L && !st.rv) { st.n = 0; st.rv = addDays(t, LRN_GAP[0]); } sh.gain = st.l >= L ? 20 : 10; }
        S.learn.u[sh.id] = st; S.learn.xp = (S.learn.xp || 0) + sh.gain; S.learn.d = t; saveLearn(); haptic('notify', 'success');
      }
      render(); const ov = document.querySelector('#overlay .sheet'); if (ov) ov.scrollTop = 0;
    },
    tkDone(v) {
      const k = todayKey(), T = dailyTask(k); if (T.z || T.learn) return;
      S.gam.tk = S.gam.tk || {}; const was = S.gam.tk[k] === T.id;
      // храним только последние дни
      Object.keys(S.gam.tk).forEach((x) => { if (x < addDays(k, -7)) delete S.gam.tk[x]; });
      if (was) delete S.gam.tk[k]; else S.gam.tk[k] = T.id;
      saveGam(); haptic(was ? 'select' : 'notify', was ? undefined : 'success');
      if (!was) toast('Альхамдулиллях. Пусть Аллах примет');
      if (v === 'sheet') S.sheet = null; render();
    },
    tkGo() {
      const T = dailyTask(todayKey());
      S.tab = 'zikr'; S.sheet = null;
      if (T.learn) S.zView = 'learn'; else { S.zView = 'tasbih'; S.zSel = D.ZIKRS.findIndex((z) => z.id === T.z[0]); }
      render(); $('#scroll').scrollTop = 0;
    },
    azHd(v) { S.azHd = S.azHd === v ? '' : v; haptic('select'); render(); },
    async wipeAll(v) {
      if (v === 'no') { S.wipeAsk = false; render(); return; }
      if (v !== 'yes') { S.wipeAsk = true; haptic('notify', 'warning'); render(); return; }
      S.wipeAsk = false; S.wiping = true; toast('Удаляем…');
      try { if (canBot()) await fetch(BOT + '/api/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: tg.initData }) }); } catch (e) {}
      clearTimeout(saveTimer); Object.keys(dirty).forEach((k) => delete dirty[k]);
      const ks = await store.keys(); await store.del(ks);
      haptic('notify', 'success'); location.reload();
    },
    pathInfo() { S.pathInfo = !S.pathInfo; haptic('select'); render(); },
    excEnd() { const k = todayKey(); excSet(k, false); dataVer++; haptic('select'); timesChanged(); toast('Дни без намаза завершены — с возвращением!'); },
    retKeep() { S.set.retSeen = todayKey(); saveSettings(); haptic('select'); render(); },
    sugLater() { S.set.sugNext = addDays(todayKey(), 14); saveSettings(); haptic('select'); render(); },
    cycleDay() { const k = viewKey(), d = ensureDay(k); d.t = { n: 't', t: 's', s: 'n' }[d.t]; saveDay(k); haptic('select'); render(); },
    todayAll() { S.set.todayAll = !S.set.todayAll; saveSettings(); render(); },
    mode(v) { S.set.detailed = v === '1'; saveSettings(); if (S.sheet && S.sheet.type === 'mode') S.sheet = null; haptic('select'); render(); },
    quick(id) { const k = viewKey(), d = ensureDay(k), was = dayPlan(k).state; if (d.f[id] && d.f[id] !== 'missed') delete d.f[id]; else d.f[id] = (id === 'dhuhr' && isFriday(k) && S.set.level !== 'start') ? 'juma' : 'done'; saveDay(k); const on = !!d.f[id]; haptic(on ? 'notify' : 'impact', on ? 'success' : 'light'); render(); if (on) celebrate(id); planToast(k, was); },
    sunna(key) { const k = viewKey(), d = ensureDay(k), was = dayPlan(k).state; if (d.s[key]) delete d.s[key]; else d.s[key] = 1; saveDay(k); haptic('select'); render(); planToast(k, was); },
    qiblaGo() { S.sheet = { type: 'qibla', qv: qiblaPick() }; haptic('select'); if (S.set.lat != null && !S.compassOn) startCompass(); else render(); },
    zgSet(v) { const p = v.split(':'), id = p[0], n = +p[1]; const zg = Object.assign({}, zgOf()); if (!D.ZIKRS.some((z) => z.id === id)) return; if (n > 0) zg[id] = Math.min(zgMax, Math.round(n)); else delete zg[id]; const k = viewKey(), was = dayPlan(k).state; S.set.zg = zg; saveSettings(); haptic('select'); render(); planToast(k, was); },
    zgClear() { const k = viewKey(), was = dayPlan(k).state; S.set.zg = {}; saveSettings(); haptic('select'); toast('План очищен — у каждого зикра счёт до 100'); render(); planToast(k, was); },
    goalSet(v) { const p = v.split(':'), id = p[0], g = +p[1]; if (!DGOAL[id] || !(g > 0)) return; const k = viewKey(), was = dayPlan(k).state; S.set.goals = Object.assign({}, S.set.goals || {}, { [id]: g }); saveSettings(); haptic('select'); render(); planToast(k, was); },
    step(v) { const p = v.split(':'), key = p[0], delta = +p[1], cap = +p[2]; const k = viewKey(), d = ensureDay(k), was = dayPlan(k).state; const f = key === 'qiyam' ? 'q' : key === 'quran' ? 'ay' : 'w'; d[f] = clamp((d[f] || 0) + delta, 0, cap); saveDay(k); haptic('select'); render(); planToast(k, was); },
    sheet(v) { const ci = v.indexOf(':'); if (ci > 0) S.sheet = { type: v.slice(0, ci), id: v.slice(ci + 1) }; else S.sheet = { type: v }; if (v === 'city') { S.city = { q: '', results: [], loading: false, error: '' }; } render(); if (v === 'city') { const n = document.querySelector('[data-in="city"]'); if (n && !('ontouchstart' in window)) n.focus(); } },
    closeSheet() { S.sheet = null; render(); },
    /* цели по Корану и наизусть */
    qgSet(v) {
      const sh = S.sheet; if (!sh) return;
      const i = v.indexOf(':'), key = v.slice(0, i), val = v.slice(i + 1);
      if (key === 'days') sh.days = +val;
      else if (key === 'rev') sh.rev = val === '1';
      else { sh[key] = val; if (key === 'k') sh.rev = null; }
      haptic('select'); render();
    },
    qgPick(v) { const sh = S.sheet; if (!sh) return; const s = +v, p = sh.pick || (sh.pick = []), i = p.indexOf(s); if (i >= 0) p.splice(i, 1); else p.push(s); haptic('select'); render(); },
    qgCreate() {
      const sh = S.sheet || {}, g = qgDraft(sh);
      if (!qgSurahs(g).length) { toast('Выберите хотя бы одну суру'); return; }
      if (sh.dl === 'date' && !g.dl) { toast('Выберите дату окончания — позже сегодняшней'); return; }
      if (qgList().filter((x) => !x.fin).length >= QG_MAX) { toast('Можно до ' + QG_MAX + ' целей одновременно'); return; }
      g.id = qgNewId();
      g.b = Math.round(qgStat(g).wDone);
      ['m', 'dl', 'd', 'fin', 't', 'rev', 'b'].forEach((k) => { if (!g[k]) delete g[k]; });
      S.qg.g.push(g);
      const fin = qgCheckFin(g);
      saveQg(); S.sheet = { type: 'qg', id: g.id }; haptic('notify', 'success'); render();
      toast(fin ? 'Все суры этой цели вы уже знаете — МашаАллах!' : 'Цель поставлена — пусть Аллах облегчит');
    },
    qgTog(v) {
      const p = v.split(':'), g = qgById(p[0]), s = +p[1]; if (!g) return;
      g.d = bitPut(g.d, s, !bitHas(g.d, s));
      const fin = qgCheckFin(g); saveQg(); haptic('select'); render(); qgFinished(fin);
    },
    qgRead(v) {
      const R = S.quran.reader; if (!R || R.s !== +v) return;
      const s = R.s, gs = qgForReader(R); if (!gs.length) return;
      const on = !gs.every((g) => bitHas(g.d, s)); let fin = 0;
      gs.forEach((g) => { g.d = bitPut(g.d, s, on); fin += qgCheckFin(g); });
      saveQg(); render();
      if (fin) qgFinished(fin); else if (on) { haptic('notify', 'success'); toast('Сура отмечена — МашаАллах'); } else haptic('select');
    },
    qgEdit(id) { const g = qgById(id), sh = S.sheet; if (!g || !sh) return; sh.edit = 1; sh.dl = g.dl ? 'date' : 'days'; sh.date = g.dl || ''; sh.days = 90; render(); },
    qgSaveDl(id) {
      const g = qgById(id), sh = S.sheet; if (!g || !sh) return;
      const t = todayKey(), d = qgDraft(sh);
      if (sh.dl === 'date' && !d.dl) { toast('Выберите дату — позже сегодняшней'); return; }
      if (d.dl) { g.dl = d.dl; g.ps = t; g.b = Math.round(qgStat(Object.assign({}, g, { dl: '' })).wDone); } else { delete g.dl; delete g.ps; delete g.b; }
      saveQg(); sh.edit = 0; haptic('select'); render(); toast(g.dl ? 'Срок — до ' + fmtDateY(g.dl) : 'Без срока, в своём темпе');
    },
    qgDel(id) {
      const sh = S.sheet; if (!sh) return;
      if (!sh.del) { sh.del = 1; render(); return; }
      S.qg.g = qgList().filter((g) => g.id !== id); saveQg(); S.sheet = null; render(); toast('Цель удалена');
    },
    qgAgain(id) {
      const g0 = qgById(id); if (!g0) return;
      const t = todayKey(), g = { id: qgNewId(), k: g0.k, sc: g0.sc, st: t };
      if (g0.m) g.m = g0.m; if (g0.t) g.t = g0.t; if (g0.rev) g.rev = 1;
      if (g0.dl) g.dl = addDays(t, Math.max(1, diffDays(g0.ps || g0.st, g0.dl) + 1) - 1);
      S.qg.g.push(g); saveQg(); S.sheet = { type: 'qg', id: g.id }; haptic('notify', 'success'); render(); toast('Новый круг — пусть Аллах облегчит');
    },
    qgOpen(id) { const g = qgById(id); if (!g) return; const st = qgStat(g); S.sheet = null; S.tab = 'quran'; S.quran.filter = ''; openSurah(st.next || st.list[0] || 1, 1, qgMode(g)); },
    qRd(v) { const p = v.split(':'); S.sheet = null; S.tab = 'quran'; S.quran.filter = ''; openSurah(+p[0], +p[1] || 1, p[2] || 'ar'); },
    hzStart(v) { const p = v.split(':'), s = +p[0]; if (hzOf(s)[0] === 0) hzPut(s, [1, 0, 0, '']); S.sheet = { type: 'hzS', id: s + (p[1] ? '@' + p[1] : '') }; haptic('select'); render(); },
    hzSet(v) {
      const p = v.split(':'), s = +p[0], to = +p[1], h = hzOf(s), n = D.SURAH_AYAHS[s - 1];
      if (to === h[0]) return;
      if (to === 0) hzPut(s, null);
      else if (to === 1) hzPut(s, [1, h[0] === 2 ? 0 : h[1], 0, '']);
      else hzPut(s, [2, n, 0, todayKey()]);
      haptic('select'); render();
    },
    hzStep(v) {
      const p = v.split(':'), s = +p[0], h = hzOf(s), n = D.SURAH_AYAHS[s - 1]; if (h[0] !== 1) return;
      const a = clamp(h[1] + (+p[1] || 0), 0, n);
      if (a >= n) hzPut(s, [2, n, 0, todayKey()]); else { hzPut(s, [1, a, 0, '']); haptic('select'); }
      render();
    },
    hzRev(v) {
      const p = v.split(':'), s = +p[0], h = hzOf(s), t = todayKey(); if (h[0] !== 2) return;
      const ok = p[1] === 'ok';
      if (ok && h[3] === t && hzNext(h) > t) { toast('Сегодня эта сура уже повторена'); return; }
      const lv = ok ? Math.min(HZ_INT.length - 1, (h[2] || 0) + 1) : 0;
      S.hz.rv = { k: t, n: hzRevToday() + 1 };
      hzPut(s, [2, D.SURAH_AYAHS[s - 1], lv, t]);
      haptic(ok ? 'notify' : 'select', 'success'); render();
      toast(ok ? 'Повторено · следующий раз ' + fmtDate(addDays(t, HZ_INT[lv])) : 'Хорошо, повторим завтра');
    },
    setSky(v) { S.set.sky = v; saveSettings(); haptic('select'); render(); },
    readOfferNo() { S.set.readOffer = 'no'; saveSettings(); render(); },
    readBook(v) { S.sheet.book = v; render(); },
    readDays(v) { if (v === 'date') { const st = (S.sheet.when === 'tomorrow' || (!S.sheet.when && new Date().getHours() >= 18)) ? addDays(todayKey(), 1) : todayKey(); S.sheet.dl = S.sheet.dl || addDays(st, (S.sheet.days || 90) - 1); } else { S.sheet.days = +v; delete S.sheet.dl; } render(); },
    readWhen(v) { S.sheet.when = v; render(); },
    readStart() {
      const sh = S.sheet || {}, when = sh.when || (new Date().getHours() >= 18 ? 'tomorrow' : 'today'), days = rDays(sh, when === 'tomorrow' ? addDays(todayKey(), 1) : todayKey());
      const bk = sh.book || 'saadi';
      let book;
      if (bk === 'saadi') book = { book: 'saadi', title: BOOKS.saadi.title, ed: BOOKS.saadi.ed, vols: BOOKS.saadi.vols.slice() };
      else {
        const pages = Math.round(+sh.pages || 0), title = (sh.title || '').trim().slice(0, 60);
        if (!title || pages < 10) { toast('Укажите название и число страниц'); return; }
        book = { book: 'custom', title, ed: '', vols: [pages] };
      }
      S.read = Object.assign(book, { start: when === 'tomorrow' ? addDays(todayKey(), 1) : todayKey(), days, pos: 0, log: {} });
      saveRead(); S.sheet = { type: 'read' }; haptic('notify', 'success'); render();
      toast('Цель поставлена — пусть Аллах облегчит');
    },
    readAdd(v) { const st = rState(); if (!st) return; readApply(v === 'norm' ? st.left : +v); },
    readVol(v) { S.sheet.vol = +v; render(); },
    readSetPage() {
      const st = rState(); if (!st) return;
      const inp = document.querySelector('[data-in="rdPage"]'), page = Math.round(+(inp && inp.value) || 0);
      const R = st.R, vol = (S.sheet && S.sheet.vol) || rWhere(R, Math.max(1, st.pos))[0];
      if (!page || page < 0 || page > R.vols[vol - 1]) { toast('В томе ' + vol + ' страницы 1–' + R.vols[vol - 1]); return; }
      const abs = R.vols.slice(0, vol - 1).reduce((a, b) => a + b, 0) + page;
      readApply(abs - st.pos);
    },
    readStop(v) { if (v !== 'yes') { S.sheet.stop = 1; render(); return; } S.read = null; saveRead(); S.sheet = null; toast('План чтения завершён'); render(); },
    goalAccept() { const g = ensureGoal(); if (g) { g.st = 'on'; saveGam(); haptic('notify', 'success'); render(); gamCheckSoon(); } },
    goalOther() { const g = ensureGoal(); const c = goalCandidates(g.wk); if (c.length < 2) { toast('Других целей пока нет'); return; } g.alt = ((g.alt || 0) + 1) % c.length; g.id = c[g.alt].id; g.target = c[g.alt].target; saveGam(); render(); },
    goalSkip() { const g = ensureGoal(); if (g) { g.st = 'skip'; saveGam(); render(); } },
    goalBack() { const g = ensureGoal(); if (g) { g.st = 'new'; saveGam(); render(); } },
    gamToggle() { S.set.gam = S.set.gam === false; saveSettings(); if (S.set.gam) { haptic('notify', 'success'); setTimeout(gamCheck, 300); } render(); },
    toPath() { S.sheet = null; S.tab = 'progress'; S.prog.period = 'path'; render(); $('#scroll').scrollTop = 0; },
    setStatus(v) { const i = v.indexOf(':'), id = v.slice(0, i), st = v.slice(i + 1); const k = viewKey(), d = ensureDay(k), was = dayPlan(k).state, was0 = d.f[id]; if (st) d.f[id] = st; else delete d.f[id]; saveDay(k); const good = st && st !== 'missed';
      // после отметки лист остаётся открытым, если при намазе есть сунна: она поднимается наверх
      const keep = good && S.sheet && S.sheet.type === 'status' && prayerSunna(id, k).some((x) => x[2]);
      const wasFirst = !!was0 && was0 !== 'missed';
      if (!keep) S.sheet = null; else { S.sheet.top = 1; if (!wasFirst && !REDUCE) S.sheet.rise = Date.now(); }
      haptic(good ? 'notify' : 'impact', good ? 'success' : 'light'); render(); if (good) celebrate(id);
      planToast(k, was); },
    setFast(v) { const k = viewKey(), d = ensureDay(k); d.p = v; saveDay(k); S.sheet = null; haptic('select'); render(); },
    qadaDone() { if (S.set.qadaBase > 0) { S.set.qadaBase--; saveSettings(); S.gam.qadaMade = (S.gam.qadaMade || 0) + 1; const wk = weekStart(todayKey()); S.gam.qw = S.gam.qw || {}; S.gam.qw[wk] = (S.gam.qw[wk] || 0) + 1; Object.keys(S.gam.qw).forEach((x) => { if (x < addDays(wk, -56)) delete S.gam.qw[x]; }); saveGam(); dataVer++; gamCheckSoon(); toast('Альхамдулиллях! Долг уменьшился'); } else toast('Откройте день с пропуском в «Прогрессе» и смените статус на «Каза»'); haptic('notify', 'success'); render(); },
    base(v) { const p = v.split(':'); S.set[p[0]] = Math.max(0, (S.set[p[0]] || 0) + +p[1]); saveSettings(); haptic('select'); render(); },
    locate() { locate(); },
    pickCity(i) { const r = S.city.results[+i]; if (r) setLocation(r.lat, r.lng, r.name, r.tz); },
    tadj(v) { const p = v.split(':'), A2 = S.set.tadj || (S.set.tadj = {}); const n = clamp((+A2[p[0]] || 0) + +p[1], -60, 60); if (n) A2[p[0]] = n; else delete A2[p[0]]; timesChanged(); },
    iqMode(v) {
      const p = v.split(':'), id = p[0], Q = S.set.iq || (S.set.iq = {});
      if (p[1] === 'off') delete Q[id];
      else if (p[1] === 'after') Q[id] = IQ_DEF[id] || 15;
      else {
        let k = todayKey(); if (id === 'juma') { while (!isFriday(k)) k = addDays(k, 1); }
        const T = prayerTimes(k), src = T ? T[id === 'juma' ? 'dhuhr' : id] : null;
        if (src) { const d = new Date(+src + 15 * 60000); const hm = fmtTime(d).split(':'); let mm = Math.ceil(+hm[1] / 5) * 5, hh = +hm[0]; if (mm === 60) { mm = 0; hh = (hh + 1) % 24; } Q[id] = pad(hh) + ':' + pad(mm); } else Q[id] = '13:00';
      }
      timesChanged();
    },
    iqStep(v) { const p = v.split(':'), Q = S.set.iq || (S.set.iq = {}); if (typeof Q[p[0]] !== 'number') return; Q[p[0]] = clamp(Q[p[0]] + +p[1], 0, 90); timesChanged(); },
    timesReset() { S.set.tadj = {}; S.set.iq = {}; timesChanged(); toast('Время по расчёту'); },
    gdGo(v) { S.tab = 'zikr'; S.zView = 'tasbih'; S.zSel = +v; S.sheet = null; render(); const sc = $('#scroll'); if (sc) sc.scrollTop = 0; },
    sndToggle() { S.set.snd = !S.set.snd; saveSettings(); render(); if (S.set.snd) setTimeout(() => { sfx('bead'); setTimeout(() => sfx('palm'), 160); }, 30); },
    tiltToggle() { S.set.tilt = S.set.tilt === false; saveSettings(); if (S.set.tilt === false) document.querySelectorAll('.zi').forEach((el) => el.classList.remove('tilt')); render(); },
    vibToggle() { S.set.vib = S.set.vib === false; saveSettings(); if (S.set.vib) haptic('notify', 'success'); render(); },
    vibT(v) { S.set.vibT = v; saveSettings(); render(); tasbihHaptic(1); },
    vibTest() { tasbihHaptic(1); setTimeout(() => tasbihHaptic(33), 600); setTimeout(() => tasbihHaptic(100), 1400); },
    remindTarget(v) { S.set.remind.target = v; saveSettings(); render(); resched(); },
    setMethod(v) { S.set.method = v; saveSettings(); S.sheet = null; render(); },
    setMadhab(v) { S.set.madhab = v; saveSettings(); S.sheet = null; render(); },
    setLevel(v) { S.set.level = v; saveSettings(); S.sheet = null; render(); },
    setHijri(v) { S.set.hijriAdj = +v; saveSettings(); S.sheet = null; render(); },
    setTheme(v) { S.set.theme = v; saveSettings(); S.sheet = null; render(); },
    backToday() { S.viewKey = null; render(); $('#scroll').scrollTop = 0; },
    zView(v) { S.zView = v; S.azTab = null; render(); $('#scroll').scrollTop = 0; },
    zPick(v) { S.zSel = +v; S.zView = 'tasbih'; if (S.sheet && S.sheet.type === 'zpick') S.sheet = null; haptic('select'); render(); $('#scroll').scrollTop = 0; },
    tbView(v) { S.set.tbView = v === 'ring' ? 'ring' : 'beads'; saveSettings(); haptic('select'); render(); },
    azOpen(v) { S.zView = 'azkar'; S.azTab = v || null; S.slOpen = null; render(); $('#scroll').scrollTop = 0; },
    azAfterDone() { const k = viewKey(), d = ensureDay(k), p = azAfterFor(); d.s[p + 'Azkar'] = 1; saveDay(k); haptic('notify', 'success'); toast('Азкары после ' + NM_GEN(p) + ' отмечены'); },
    runStart(v0) {
      const k = viewKey(), d = ensureDay(k), [v, at] = String(v0).split(':');
      const r = { set: v, i: 0, c: 0, p: azAfterFor(), m: 'ar' };
      if (v === 'tasbih') { r.zi = S.zSel; r.c = d.z[S.zSel] || 0; }
      if (v === 'morning' || v === 'evening') { const c = v === 'morning' ? d.am : d.ae, L = D.AZKAR[v]; const j = at != null ? +at : L.findIndex((a, i) => (c[i] || 0) < a.n); r.i = j < 0 ? 0 : j; r.c = j < 0 ? 0 : Math.min(L[r.i].n, c[r.i] || 0); }
      if (v === 'after' && at != null) r.i = +at;
      S.run = r; haptic('select'); render();
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { runLock = l; }).catch(() => {}); } catch (e) {}
    },
    runTap() {
      const r = S.run; if (!r || r.done) return;
      const L = runItems(r), a = L[r.i], k = viewKey(), d = ensureDay(k);
      if (r.c >= a.n && a.n > 1) return;
      r.c++;
      while (d.z.length < D.ZIKRS.length) d.z.push(0);
      const zi = a.zi != null ? a.zi : a.z ? D.ZIKRS.findIndex((z) => z.id === a.z) : -1;
      if (zi >= 0) d.z[zi] = (d.z[zi] || 0) + 1;
      if (r.set === 'morning' || r.set === 'evening') { const arr = r.set === 'morning' ? d.am : d.ae; while (arr.length < L.length) arr.push(0); arr[r.i] = Math.min(a.n, r.c); }
      saveDay(k, true);
      const nEl = $('#runN'), arc = $('#runArc');
      if (nEl) nEl.textContent = r.c;
      if (arc) { const C = 2 * Math.PI * 64; arc.setAttribute('stroke-dashoffset', (C * (1 - Math.min(1, r.c / a.n))).toFixed(1)); }
      if (r.c >= a.n) {
        haptic('notify', 'success'); const pad = document.querySelector('.run-pad'); if (pad) pad.classList.add('full');
        const iAt = r.i; setTimeout(() => { if (S.run !== r || r.i !== iAt) return; if (r.i + 1 < L.length) { r.i++; r.c = 0; if (r.set === 'morning' || r.set === 'evening') { const arr = r.set === 'morning' ? ensureDay(k).am : ensureDay(k).ae; r.c = arr[r.i] || 0; } render(); } else if (r.set === 'tasbih') render(); else runFinish(); }, r.set === 'tasbih' ? 0 : 550);
      } else tasbihHaptic(r.c);
      if (S.set.snd) sfx('bead');
    },
    runUndo() { const r = S.run; if (!r || r.c <= 0) return; const L = runItems(r), a = L[r.i], k = viewKey(), d = ensureDay(k); r.c--;
      const zi = a.zi != null ? a.zi : a.z ? D.ZIKRS.findIndex((z) => z.id === a.z) : -1; if (zi >= 0 && d.z[zi] > 0) d.z[zi]--;
      if (r.set === 'morning' || r.set === 'evening') { const arr = r.set === 'morning' ? d.am : d.ae; arr[r.i] = r.c; }
      saveDay(k); render(); },
    runNext() { const r = S.run; if (!r) return; const L = runItems(r); if (r.i + 1 < L.length) { r.i++; r.c = 0; if (r.set === 'morning' || r.set === 'evening') { const d = ensureDay(viewKey()), arr = r.set === 'morning' ? d.am : d.ae; r.c = arr[r.i] || 0; } render(); } else if (r.set === 'tasbih') A.runClose(); else runFinish(); },
    runPrev() { const r = S.run; if (!r || r.i === 0) return; r.i--; r.c = 0; if (r.set === 'morning' || r.set === 'evening') { const d = ensureDay(viewKey()), arr = r.set === 'morning' ? d.am : d.ae; r.c = Math.min(runItems(r)[r.i].n, arr[r.i] || 0); } render(); },
    runMode(v) { if (!S.run) return; S.run.m = S.run.m === v ? 'ar' : v; render(); },
    runClose() { S.run = null; try { if (runLock) runLock.release(); } catch (e) {} runLock = null; render(); },
    ziInfo() { S.ziInfo = !S.ziInfo; render(); },
    zgOpen(v) { S.zgOpen = S.zgOpen === v ? '' : v; haptic('select'); render(); },
    plOpen(v) { S.plOpen = S.plOpen === v ? '' : v; haptic('select'); render(); },
    plTry() { S.plTry = !S.plTry; haptic('select'); render(); },
    zSel(v) { S.zSel = +v; haptic('select'); render(); const sc = document.getElementById('scroll'); if (sc && sc.scrollTop > 0) sc.scrollTo({ top: 0, behavior: 'smooth' }); },
    tap() {
      if (!S.loaded) return;
      const k = viewKey(), d = ensureDay(k);
      while (d.z.length < D.ZIKRS.length) d.z.push(0);
      const c = (d.z[S.zSel] || 0) + 1;
      if (c === zT(S.zSel)) haptic('notify', 'success'); else tasbihHaptic(c);
      d.z[S.zSel] = c; saveDay(k, true);
      const tc = $('#tapCount'); if (tc) tc.textContent = c;
      ['#tapGoal', '#blGoal'].forEach((id) => { const g = $(id); if (g) { const zt0 = zT(S.zSel); g.textContent = c >= zt0 ? 'цель выполнена' : 'из ' + zt0; } });
      ['#tbUndo', '#tbReset'].forEach((id) => { const b = $(id); if (b) b.disabled = false; });
      const ts = $('#tasbih'); if (ts) beadsSet(ts, c); if (tc) tc.dataset.n = numLen(c); const bn0 = $('#blindN'); if (bn0) bn0.dataset.n = numLen(c);
      ['#tbArc', '#blArc'].forEach((id) => { const a = $(id); if (a) { a.setAttribute('stroke-dashoffset', (TB_C * (1 - Math.min(1, c / zT(S.zSel)))).toFixed(1)); a.classList.toggle('done', c >= zT(S.zSel)); } });
      const pad = document.querySelector('.tb-pad'); if (pad) { pad.classList.toggle('done', c >= zT(S.zSel)); const h = pad.querySelector('.tb-hint'); if (h) h.textContent = ''; }
      if (c === zT(S.zSel)) { const bp = document.querySelector('.blind-pad'); if (bp) bp.classList.add('done', 'goal'); }
      const zc = $('#zc' + S.zSel); if (zc) { zc.textContent = c; zc.style.color = c >= zT(S.zSel) ? 'var(--emerald-text)' : 'var(--text)'; }
      const zb = $('#zb' + S.zSel); if (zb) zb.style.width = Math.min(100, c / zT(S.zSel) * 100) + '%';
      const ztot = d.z.reduce((a, b) => a + b, 0), zt = $('#zTotal'); if (zt) zt.textContent = ztot;
      const ztw = $('#zTotalW'); if (ztw) ztw.textContent = plural(ztot, 'зикр', 'зикра', 'зикров');
      const zr = $('#zr' + S.zSel); if (zr) zr.style.setProperty('--p', Math.min(100, Math.round(c / zT(S.zSel) * 100)));
      if (S.set.snd) sfx('bead');
      zImgStep(c);
      // у образа на цели — дать анимации доиграть, потом перерисовать
      if (c === zT(S.zSel)) { if ($('#zImg')) { clearTimeout(S.ziT); S.ziT = setTimeout(() => { if (S.tab === 'zikr' && S.zView === 'tasbih' && !S.blind) render(); }, c === 100 ? 2900 : 1900); } else if (!S.blind) render(); }
    },
    blindOn() {
      S.sheet = null; S.blind = true; haptic('select'); render();
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { blindLock = l; }).catch(() => {}); } catch (e) {}
      try { if (tg) { blindTg = { conf: !!tg.isClosingConfirmationEnabled }; if (ver('6.2') && !blindTg.conf) tg.enableClosingConfirmation(); if (ver('7.7')) tg.disableVerticalSwipes(); if (!readingOn) fullscreen(true); } } catch (e) {}
    },
    blindOff() {
      S.blind = false; try { if (blindLock) blindLock.release(); } catch (e) {} blindLock = null;
      try { if (tg && blindTg) { if (ver('6.2') && !blindTg.conf) tg.disableClosingConfirmation(); if (!readingOn) fullscreen(false); } } catch (e) {} blindTg = null;
      render();
    },
    blindTap() { if (!S.blind) return; A.tap(); const n = $('#blindN'), d = getDay(viewKey()); if (n) n.textContent = d.z[S.zSel] || 0; },
    hsAdd() { try { if (tg && tg.addToHomeScreen) tg.addToHomeScreen(); } catch (e) {} S.gam.hsAsk = 2; saveGam(); render(); },
    hsLater() { S.gam.hsAsk = 1; saveGam(); haptic('select'); render(); },
    tapUndo() { const k = viewKey(), d = ensureDay(k), u = S.zUndo; if (u && u.k === k && u.i === S.zSel && !(d.z[S.zSel] || 0)) { d.z[S.zSel] = u.c; S.zUndo = null; toast('Счёт возвращён: ' + u.c); } else d.z[S.zSel] = Math.max(0, (d.z[S.zSel] || 0) - 1); saveDay(k); render(); },
    tapReset() { const k = viewKey(), d = ensureDay(k), c = d.z[S.zSel] || 0; if (S.sheet && S.sheet.type === 'tbmenu') S.sheet = null; if (!c) { render(); return; } S.zUndo = { k, i: S.zSel, c }; d.z[S.zSel] = 0; saveDay(k); render(); toast('Сброшено. «Отменить» вернёт ' + c); },
    azTab(v) { S.azTab = v; S.slOpen = null; render(); $('#scroll').scrollTop = 0; },
    sleepAz() { S.tab = 'zikr'; S.zView = 'azkar'; S.azTab = 'sleep'; S.sheet = null; render(); $('#scroll').scrollTop = 0; },
    sl(v) {
      const k = sleepKey(), d = ensureDay(k), i = +v, it = D.SLEEP[i]; if (!it) return;
      const was = slProgress(d).all;
      d.sl = d.sl || []; while (d.sl.length < D.SLEEP.length) d.sl.push(0);
      if (d.sl[i] < it.n) d.sl[i]++;
      saveDay(k);
      const done = d.sl[i] >= it.n;
      haptic(done ? 'notify' : 'impact', done ? 'success' : 'light');
      if (done && S.slOpen === i) S.slOpen = null;
      slAfter(k, was, done ? i : null);
    },
    slUndo(v) { const k = sleepKey(), d = ensureDay(k), i = +v; if (!d.sl) return; d.sl[i] = 0; S.slOpen = null; saveDay(k); haptic('select'); render(); },
    slOpen(v) { S.slOpen = S.slOpen === +v ? null : +v; render(); },
    slPrep(v) {
      const k = sleepKey(), d = ensureDay(k), i = +v, it = D.SLEEP[i]; if (!it) return;
      if (it.link) { if (d.s[it.link]) delete d.s[it.link]; else d.s[it.link] = 1; }
      else { d.sl = d.sl || []; while (d.sl.length < D.SLEEP.length) d.sl.push(0); d.sl[i] = d.sl[i] ? 0 : 1; }
      saveDay(k); haptic('select'); render();
    },
    slTap() {
      if (!S.loaded) return;
      const k = sleepKey(), d = ensureDay(k), i = slTasPhase(d); if (i < 0) return;
      const it = D.SLEEP[i], was = slProgress(d).all;
      d.sl = d.sl || []; while (d.sl.length < D.SLEEP.length) d.sl.push(0);
      while (d.z.length < D.ZIKRS.length) d.z.push(0);
      d.sl[i]++; d.z[it.z] = (d.z[it.z] || 0) + 1; saveDay(k, true);
      if (d.sl[i] >= it.n) { haptic('notify', 'success'); if (slTasPhase(d) < 0) slAfter(k, was, SL_TAS[SL_TAS.length - 1]); else render(); return; }
      tasbihHaptic(d.sl[i]);
      const n = $('#slTapN'); if (n) n.textContent = d.sl[i];
      const ph = document.querySelectorAll('.sl-phc.cur .num'); if (ph[0]) ph[0].textContent = d.sl[i] + ' / ' + it.n;
    },
    slTapUndo() {
      const k = sleepKey(), d = ensureDay(k); if (!d.sl) return;
      let i = slTasPhase(d); if (i < 0) i = SL_TAS[SL_TAS.length - 1];
      if (!d.sl[i]) { const p = SL_TAS.indexOf(i); if (p > 0) i = SL_TAS[p - 1]; }
      if (!d.sl[i]) return;
      d.sl[i]--; const z = D.SLEEP[i].z; d.z[z] = Math.max(0, (d.z[z] || 0) - 1); saveDay(k); render();
    },
    slTapReset() {
      const k = sleepKey(), d = ensureDay(k); if (!d.sl) return;
      SL_TAS.forEach((i) => { const z = D.SLEEP[i].z; d.z[z] = Math.max(0, (d.z[z] || 0) - (d.sl[i] || 0)); d.sl[i] = 0; });
      saveDay(k); haptic('select'); render();
    },
    slMode(v) { S.set.slMin = v === 'min'; saveSettings(); haptic('select'); render(); },
    slTr() { S.set.slTr = S.set.slTr === false; saveSettings(); haptic('select'); render(); },
    slWake() { S.slWake = !S.slWake; render(); },
    slRead(v) { const p = v.split(':'); S.slBack = { i: +p[1] }; S.sheet = null; S.tab = 'quran'; S.quran.filter = ''; openSurah(+p[0], 1, 'ar'); },
    slReadDone() { const b = S.slBack; S.quran.reader = null; slReturn(); if (b && b.i >= 0) A.sl(String(b.i)); else render(); },
    az(i) { const k = viewKey(), d = ensureDay(k), which = azMorEve(), arr = which === 'morning' ? d.am : d.ae, a = D.AZKAR[which][+i]; while (arr.length < D.AZKAR[which].length) arr.push(0); if (arr[+i] < a.n) arr[+i]++; saveDay(k); haptic(arr[+i] >= a.n ? 'notify' : 'impact', arr[+i] >= a.n ? 'success' : 'light'); render(); },
    azAll() { const k = viewKey(), d = ensureDay(k), which = azMorEve(); const arr = D.AZKAR[which].map((a) => a.n); if (which === 'morning') d.am = arr; else d.ae = arr; saveDay(k); haptic('notify', 'success'); render(); },
    dua(v) { S.duaOpen = S.duaOpen === v ? -1 : v; render(); },
    qView(v) { S.quran.view = v; render(); },
    read(v) { const p = v.split(':'), R = S.quran.reader, m = R ? R.mode : ((S.set.qlast && S.set.qlast.m) || 'tr'); S.sheet = null; S.quran.filter = ''; openSurah(+p[0], +p[1] || 1, m); },
    readQ() { const ql = S.set.qlast || { s: 1, a: 1 }; S.tab = 'quran'; S.sheet = null; openSurah(ql.s, ql.a, ql.m || 'tr'); },
    qGo(v) { const p = String(v).split(':'), s = +p[0], R = S.quran.reader; if (s < 1 || s > 114) return; openSurah(s, +p[1] || 1, R ? R.mode : 'tr'); },
    qNav() { S.sheet = { type: 'qnav', view: 'surahs' }; S.quran.filter = ''; render(); },
    qNavView(v) { if (S.sheet) S.sheet.view = v; S.quran.filter = ''; render(); },
    qSel(v) {
      const R = S.quran.reader; if (!R) return;
      if (+v && tapTafsir(R)) { R.sel = 0; haptic('select'); S.sheet = { type: 'tfa', s: R.s, a: +v }; render(); return; }
      A.qAct(v);
    },
    qAct(v) {
      const R = S.quran.reader; if (!R) return;
      const a = +v; R.sel = a && R.sel !== a ? a : 0; haptic('select'); render();
      const el = R.sel && document.getElementById('ay' + R.sel), tool = document.querySelector('.qtool');
      if (el && tool) { const over = el.getBoundingClientRect().bottom - tool.getBoundingClientRect().top + 12; if (over > 0) { rdJump = Date.now(); $('#scroll').scrollBy({ top: Math.min(over, Math.max(0, el.getBoundingClientRect().top - hdrBottom() - 8)), behavior: REDUCE ? 'auto' : 'smooth' }); } }
    },
    qMark(v) { const R = S.quran.reader, s = S.sheet && S.sheet.type === 'tfa' ? S.sheet.s : R && R.s; if (!s || !+v) return; const key = s + ':' + (+v), m = S.set.qmarks || [], i = m.indexOf(key); if (i >= 0) m.splice(i, 1); else m.unshift(key); S.set.qmarks = m.slice(0, 100); saveSettings(); haptic('select'); toast(i >= 0 ? 'Закладка убрана' : 'Добавлено в закладки'); },
    qCopy(v) { const R = S.quran.reader, s = S.sheet && S.sheet.type === 'tfa' ? S.sheet.s : R && R.s; if (!s) return; if (R) R.sel = 0; copyText(qAyahText(s, +v)); },
    qShare(v) {
      const R = S.quran.reader, s = S.sheet && S.sheet.type === 'tfa' ? S.sheet.s : R && R.s; if (!s) return;
      const a = +v, text = qAyahText(s, a);
      if (R) R.sel = 0;
      try { if (tg && tg.openTelegramLink && ver('6.1')) { tg.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent('Коран ' + s + ':' + a) + '&text=' + encodeURIComponent(text)); render(); return; } } catch (e) {}
      if (navigator.share) { navigator.share({ text }).catch(() => {}); render(); return; }
      copyText(text);
    },
    qTfa(v) { const R = S.quran.reader; if (!R) return; R.sel = 0; S.sheet = { type: 'tfa', s: R.s, a: +v }; render(); },
    tfaNav(v) { if (!S.sheet || S.sheet.type !== 'tfa' || !+v) return; S.sheet.a = +v; render(); const el = document.querySelector('.sheet'); if (el) el.scrollTop = 0; },
    tfaRetry() { if (S.sheet) { S.sheet.err = 0; render(); } },
    qReadTo(v) { const R = S.quran.reader; if (!R) return; R.sel = 0; if (readTo(gOf(R.s, +v)) !== false) render(); },
    tfHere() {
      const R = S.quran.reader; if (!R || !R.tf || !R.tf.groups) return;
      const bottom = window.innerHeight - 92, base = gOf(R.s, 1) - 1; let best = -1;
      document.querySelectorAll('#screen .qg').forEach((el) => { if (el.getBoundingClientRect().bottom <= bottom + 2) best = Math.max(best, +el.dataset.k); });
      if (best < 0) { toast('Дочитайте толкование до конца — и нажмите снова'); return; }
      const g = base + R.tf.groups[best].t, cur = readG(S.read);
      if (g <= cur) { toast('Уже отмечено до ' + ayName(cur)); return; }
      readTo(g);
    },
    rdSet(v) {
      const i = v.indexOf(':'), k = v.slice(0, i), x = v.slice(i + 1), r = Object.assign({}, S.set.rd || {});
      if (k === 'fs' || k === 'as') r[k] = clamp(+x || 3, 1, 5);
      else if (k === 'ar' || k === 'ru' || k === 'auto' || k === 'full') r[k] = x === '1';
      else if (k === 'bg' && RD_BG[x]) r.bg = x;
      else if (k === 'font') r.font = x === 'plain' ? 'plain' : 'book';
      else if (k === 'lay') r.lay = x === 'cards' ? 'cards' : 'book';
      else if (k === 'tap') r.tap = x === 'tf' ? 'tf' : 'act';
      else return;
      const eff = Object.assign({}, RD_DEF, r);
      if (!eff.ar && !eff.ru) { if (k === 'ar') r.ru = true; else r.ar = true; }
      S.set.rd = r; saveSettings(); haptic('select');
      if (k === 'full') fullscreen(readingOn && r.full);
      const R = S.quran.reader, anc = R && (R.cur || R.a) ? 'ay' + (R.cur || R.a) : '';
      keepAnchor(anc, () => render());
    },
    closeReader() { S.quran.reader = null; slReturn(); render(); },
    qMode(v) {
      const R = S.quran.reader;
      if (!R || R.mode === v || ['ar', 'tr', 'tf'].indexOf(v) < 0 || (v === 'tf' && !sai())) return;
      const a = topAyah() || R.cur || R.a || 1;
      R.mode = v; R.a = a; R.cur = a; R.go = a > 1 ? a : 0; R.sel = 0; S.quran.hid = false;
      if (v !== 'tf') { S.set.qlast = { s: R.s, a, m: v }; saveSettings(); }
      if (v === 'tf') { if (R.tf && R.tf.groups) tfInitWin(R); else tfEnsure(R); }
      render(); if (!R.go) $('#scroll').scrollTop = 0; readerScroll(R);
    },
    tfMore() { const R = S.quran.reader; if (!R || !R.win) return; keepAnchor('tfg' + R.win[1], () => { tfExtend(R); render(); }); },
    tfPrev() { const R = S.quran.reader; if (!R || !R.win || !R.win[0]) return; const k0 = R.win[0]; keepAnchor('tfg' + k0, () => { R.win[0] = tfSpanBack(R.tf, k0 - 1); render(); }); },
    tfRetry() { const R = S.quran.reader; if (!R) return; R.tf = null; tfEnsure(R); render(); },
    tfMark(v, el) { const p = v.split(':'), card = el && el.closest('.tfg'); keepAnchor(card ? card.id : '', () => readTo(gOf(+p[0], +p[1]))); },
    tfNext() {
      const R = S.quran.reader; if (!R || !R.win || !R.tf || !R.tf.groups) return;
      const k1 = R.win[1], G = R.tf.groups, g = gOf(R.s, G[k1].t);
      if (g > readG(S.read) && readTo(g) === false) return;
      if (k1 >= G.length - 1) { if (R.s < 114) openSurah(R.s + 1, 1, 'tf'); return; }
      keepAnchor('tfg' + k1, () => { tfExtend(R); render(); });
    },
    readOpen() {
      const R = S.read; if (!isSaadi(R)) return;
      const x = gAyah(Math.min(readG(R) + 1, sai().n - 1));
      S.sheet = null; S.tab = 'quran';
      openSurah(x[0], x[1], 'tf');
    },
    mark(v) { const m = S.set.qmarks || []; const i = m.indexOf(v); if (i >= 0) m.splice(i, 1); else m.unshift(v); S.set.qmarks = m.slice(0, 100); const p = v.split(':'); S.set.qlast = { s: +p[0], a: +p[1] }; saveSettings(); haptic('select'); render(); },
    period(v) { S.prog.period = v; render(); },
    bar(v) { S.prog.bar = +v; render(); },
    calDay(v) { S.prog.day = v; render(); },
    openDay(v) { S.viewKey = v; S.tab = 'home'; render(); $('#scroll').scrollTop = 0; },
    compass() { startCompass(); },
    syncSave() {
      const url = String(S.syncDraft != null ? S.syncDraft : S.set.syncUrl || '').trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.test(url)) { toast('Адрес должен начинаться с https://script.google.com/macros/s/ и заканчиваться на /exec'); return; }
      if (!inTelegram) { toast('Откройте приложение в Telegram'); return; }
      if (url !== S.set.syncUrl) { S.set.lastSync = 0; S.set.pending = []; }
      S.set.syncUrl = url; S.syncDraft = null; sync.status = ''; saveSettings(); render();
      syncNow(true).then(() => { toast(sync.status === 'ok' ? 'Таблица подключена' : 'Не получилось: ' + sync.status); });
    },
    syncOff() { S.set.syncUrl = ''; S.set.lastSync = 0; S.set.pending = []; S.syncDraft = null; sync.status = ''; saveSettings(); S.sheet = null; render(); toast('Таблица отключена'); },
    remind(key) { const R = S.set.remind || (S.set.remind = {}); R[key] = R[key] === false; saveSettings(); haptic('select'); render(); botSoon(1000); clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 1500); },
    remindAll() {
      const R = S.set.remind || (S.set.remind = {}); R.off = !R.off; saveSettings(); haptic('select'); render(); botSoon(800);
      // разрешение писать в личные сообщения — если приложение открыли не из бота
      if (!R.off && tg && tg.requestWriteAccess && ver('6.9')) { try { tg.requestWriteAccess((ok) => { if (!ok) toast('Без разрешения бот не сможет присылать напоминания'); }); } catch (e) {} }
    },
    remindOffset(v) { S.set.remind.offset = +v; saveSettings(); render(); botSoon(1000); clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 1500); },
    remindTime(v) { S.set.remind.summaryTime = v; saveSettings(); render(); botSoon(1000); clearTimeout(sync.timer); sync.timer = setTimeout(() => syncNow(false), 1500); },
    share() { if (!SHARE_LINK) return; const url = 'https://t.me/share/url?url=' + encodeURIComponent(SHARE_LINK) + '&text=' + encodeURIComponent('Ибада — время намазов, Коран, азкары и учёт поклонения'); if (tg && tg.openTelegramLink) tg.openTelegramLink(url); else window.open(url, '_blank'); }
  };

  // Тасбих срабатывает в момент касания (pointerdown), а не после отпускания — так отклик мгновенный и не теряются быстрые касания.
  let lastPointerTap = 0;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-a="tap"],[data-a="slTap"],[data-a="runTap"],[data-a="blindTap"]');
    if (!el || e.button > 0) return;
    lastPointerTap = Date.now();
    el.classList.add('pressed'); setTimeout(() => el.classList.remove('pressed'), 110);
    A[el.dataset.a]();
  });
  let blHold = null;
  document.addEventListener('pointerdown', (e) => {
    const inBl = e.target.closest('.blind'), inPad = e.target.closest('.tb-pad'), rip = inBl ? document.querySelector('.bl-rip') : inPad ? inPad.querySelector('.tb-rip') : null;
    if (rip && !REDUCE) { const host = rip.parentElement.getBoundingClientRect(); rip.style.left = (e.clientX - host.left) + 'px'; rip.style.top = (e.clientY - host.top) + 'px'; rip.classList.remove('go'); void rip.offsetWidth; rip.classList.add('go'); }
    const x = e.target.closest('.blind-x');
    if (x) { e.preventDefault(); x.classList.add('hold'); blHold = { timer: setTimeout(() => { blHold = null; x.classList.remove('hold'); haptic('notify', 'success'); A.blindOff(); }, 900) }; }
  });
  const blRelease = (e) => { if (!blHold) return; clearTimeout(blHold.timer); blHold = null; const x = document.querySelector('.blind-x'); if (x) x.classList.remove('hold'); if (e.type === 'pointerup') { const h = document.querySelector('.bl-h'); haptic('notify', 'warning'); if (h) { h.textContent = 'Чтобы выйти, удерживайте ✕ секунду'; h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; } } };
  document.addEventListener('pointerup', blRelease); document.addEventListener('pointercancel', blRelease);
  let blDown = 0; document.addEventListener('pointerdown', (e) => { if (e.target.closest('.blind-x')) blDown = Date.now(); }, true);
  document.addEventListener('click', (e) => { if (S.blind && e.target.closest('.blind-x') && Date.now() - blDown > 1500) A.blindOff(); });
  let runSw = null;
  document.addEventListener('pointerdown', (e) => { runSw = e.target.closest('#runCard') ? { x: e.clientX, y: e.clientY } : null; });
  document.addEventListener('pointerup', (e) => { if (!runSw || !S.run) return; const dx = e.clientX - runSw.x, dy = e.clientY - runSw.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { runSwiped = Date.now(); if (dx < 0) A.runNext(); else A.runPrev(); } runSw = null; });
  let runSwiped = 0;
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const fn = A[el.dataset.a];
    if (!fn) return;
    e.preventDefault();
    if (el.dataset.a === 'runMode' && Date.now() - runSwiped < 400) return;
    if ((el.dataset.a === 'tap' || el.dataset.a === 'slTap' || el.dataset.a === 'runTap' || el.dataset.a === 'blindTap') && Date.now() - lastPointerTap < 1000) return;
    hapticFired = false;
    tapFrom = el.closest('#screen') ? { r: el.getBoundingClientRect(), t: Date.now(), el, key: el.dataset.a + '|' + (el.dataset.v || '') } : null;
    fn(el.dataset.v || '', el);
    // Лёгкий отклик для любой кнопки, у которой нет своего
    if (!hapticFired && !el.dataset.nohap) haptic(el.dataset.a === 'closeSheet' || el.dataset.a === 'tab' || el.dataset.a === 'sheet' ? 'select' : 'impact', 'light');
  });
  document.addEventListener('change', (e) => {
    const t = e.target, m = /^iq:(\w+)$/.exec(t.dataset.in || '');
    if (m && /^\d{1,2}:\d{2}/.test(t.value)) { (S.set.iq || (S.set.iq = {}))[m[1]] = t.value.slice(0, 5); haptic('select'); timesChanged(); }
    const di = t.dataset.in;
    if ((di === 'qgFrom' || di === 'qgTo') && S.sheet) { S.sheet[di === 'qgFrom' ? 'from' : 'to'] = +t.value || 1; render(); }
    if (/^zg:/.test(di || '')) A.zgSet(di.slice(3) + ':' + Math.max(0, Math.round(+t.value || 0)));
    if (di === 'rdDate' && S.sheet && t.value) { S.sheet.dl = t.value.replace(/-/g, ''); render(); }
    if (di === 'qgDate' && S.sheet) { S.sheet.date = String(t.value || '').replace(/-/g, ''); render(); }
    if (di === 'qgUpTo' && t.value) {
      const g = qgById(t.dataset.g); if (!g) return;
      const L = qgSurahs(g), i = L.indexOf(+t.value); if (i < 0) return;
      L.slice(0, i + 1).forEach((s) => { g.d = bitPut(g.d, s, true); });
      const fin = qgCheckFin(g); saveQg(); render();
      if (fin) qgFinished(fin); else { haptic('notify', 'success'); toast('Отмечены суры до «' + D.SURAH_RU[+t.value - 1] + '» включительно'); }
    }
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.in === 'city') searchCity(t.value);
    if (t.dataset.in === 'duaQ') { S.duaQ = t.value; const l = $('#duaList'); if (l) l.innerHTML = duaListHtml(); }
    if (t.dataset.in === 'syncUrl') S.syncDraft = t.value;
    if (t.dataset.in === 'rdTitle' && S.sheet) S.sheet.title = t.value;
    if (t.dataset.in === 'rdPages' && S.sheet) S.sheet.pages = +t.value || 0;
    if (t.dataset.in === 'qgTitle' && S.sheet) S.sheet.t = t.value;
    if (t.dataset.in === 'qgPickQ' && S.sheet) { S.sheet.q = t.value; const pos = t.selectionStart; render(); const n = document.querySelector('[data-in="qgPickQ"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } }
    if (t.dataset.in === 'surah') { S.quran.filter = t.value; const pos = t.selectionStart; render(); const n = document.querySelector('[data-in="surah"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } }
  });

  /* ===== запуск ===== */
  /* v3.14.1: карточки поменялись местами. С 18 октября по 7 декабря 2026 третья карточка была полной формулой
     «Субханаллахи ва бихамдихи, субханаллахиль-‘Азым» — она снова на этом месте вместе со всей историей.
     С 8 декабря (версии 3.13–3.14) на третьем месте была короткая фраза, а «два слова» — на 11-м: для этих дней счёт меняется местами
     один раз, и план зикров — тоже, чтобы каждое число осталось при своём зикре. */
  function migrateSwap() {
    if (S.set.mig && S.set.mig.sw) return;
    const a = D.ZIKRS.findIndex((z) => z.id === 'kalimatan'), b = D.ZIKRS.findIndex((z) => z.id === 'subhanbihamdi');
    if (a < 0 || b < 0) return;
    Object.keys(S.days).forEach((k) => {
      if (k < '20261208') return;
      const d = S.days[k], z = (d.z || []).slice(); if (!(z[a] || 0) && !(z[b] || 0)) return;
      while (z.length < D.ZIKRS.length) z.push(0);
      const t = z[a]; z[a] = z[b] || 0; z[b] = t || 0; d.z = z; saveDay(k, true);
    });
    const zg = S.set.zg;
    if (zg && (zg.kalimatan || zg.subhanbihamdi)) { const t = zg.kalimatan, u = zg.subhanbihamdi; delete zg.kalimatan; delete zg.subhanbihamdi; if (u) zg.kalimatan = u; if (t) zg.subhanbihamdi = t; }
    S.set.mig = Object.assign({}, S.set.mig, { sw: 1 }); saveSettings();
  }
  async function init() {
    if (tg) {
      try { tg.ready(); tg.expand(); } catch (e) {}
      try { if (ver('7.7')) tg.disableVerticalSwipes(); } catch (e) {}
      try { if (ver('6.1')) tg.BackButton.onClick(goBack); } catch (e) {}
      try { tg.onEvent('themeChanged', () => render()); } catch (e) {}
      try {
        if (ver('8.0') && typeof tg.checkHomeScreenStatus === 'function') tg.checkHomeScreenStatus((st) => { S.hs = st; if (S.loaded) render(); });
        tg.onEvent('homeScreenAdded', () => { S.hs = 'added'; if (S.gam) { S.gam.hsAsk = 2; saveGam(); } toast('Значок «Ибады» добавлен на экран «Домой»'); render(); });
      } catch (e) {}
    }
    render();
    await loadAll();
    migrateSwap();
    S.loaded = true;
    render();
    $('#scroll').addEventListener('scroll', onReaderScroll, { passive: true });
    setInterval(tfTick, 1000);
    // толкование одного аята: свайп влево — следующий аят, вправо — предыдущий
    let swX = 0, swY = 0, swOn = false;
    document.addEventListener('touchstart', (e) => { swOn = !!(e.target.closest && e.target.closest('.sh-tfa')); if (swOn) { swX = e.touches[0].clientX; swY = e.touches[0].clientY; } }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (!swOn) return; swOn = false;
      const t = e.changedTouches[0], dx = t.clientX - swX, dy = t.clientY - swY;
      if (Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
      const btn = document.querySelector('.tfa-nav [aria-label="' + (dx < 0 ? 'Следующий аят' : 'Предыдущий аят') + '"]');
      if (btn && !btn.disabled) btn.click();
    }, { passive: true });
    // шторку можно смахнуть вниз, когда она прокручена к началу
    let dg = null;
    const ov = $('#overlay');
    ov.addEventListener('touchstart', (e) => {
      const sh = e.target.closest && e.target.closest('.sheet');
      dg = sh && e.touches.length === 1 && !e.target.closest('input, textarea, select, .rs-steps, .qg-pick') ? { sh, y0: e.touches[0].clientY, x0: e.touches[0].clientX, top: sh.scrollTop, dy: 0, on: false, t0: Date.now() } : null;
    }, { passive: true });
    ov.addEventListener('touchmove', (e) => {
      if (!dg) return;
      const dy = e.touches[0].clientY - dg.y0, dx = e.touches[0].clientX - dg.x0;
      if (!dg.on) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (dy <= 0 || dg.top > 0 || dg.sh.scrollTop > 0 || Math.abs(dx) > Math.abs(dy)) { dg = null; return; }
        dg.on = true; dg.y0 = e.touches[0].clientY;
      }
      dg.dy = Math.max(0, e.touches[0].clientY - dg.y0);
      dg.sh.style.transform = 'translateY(' + dg.dy + 'px)';
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    ov.addEventListener('touchend', () => {
      if (!dg || !dg.on) { dg = null; return; }
      const sh = dg.sh, fast = dg.dy > 40 && dg.dy / Math.max(1, Date.now() - dg.t0) > 0.5;
      sh.classList.add('snap');
      if (dg.dy > 110 || fast) { sh.style.transform = 'translateY(110%)'; haptic('impact', 'light'); setTimeout(() => { S.sheet = null; render(); }, 200); }
      else { sh.style.transform = ''; setTimeout(() => sh.classList.remove('snap'), 260); }
      dg = null;
    }, { passive: true });
    // «Настройки» в меню Telegram ведут в «Ещё»
    try { if (tg && tg.SettingsButton && ver('7.0')) { tg.SettingsButton.show(); tg.SettingsButton.onClick(() => { S.sheet = null; S.quran.reader = null; S.tab = 'more'; render(); $('#scroll').scrollTop = 0; }); } } catch (e) {}
    if (canSync()) syncNow(true);
    botSoon(800);
    openFromLink();
        // v3.0: один раз объясняем новую модель — основа, привычки, нафиль
    if (S.set.level && (!S.set.plan || !S.set.v3intro)) { if (!S.set.plan) S.set.plan = planSt(); S.set.v3intro = 1; saveSettings(); if (!S.sheet) { S.sheet = { type: 'plan', intro: 1 }; render(); } }
    setTimeout(gamStart, 500);
    let lastVisibleSync = Date.now();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshFromCloud(); if (Date.now() - (S.set.botSeen || 0) > 60000) botSoon(500); } });
    try { if (tg) { tg.onEvent('deactivated', () => flush(true)); tg.onEvent('activated', () => refreshFromCloud()); } } catch (e) {}
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && canSync() && Date.now() - lastVisibleSync > 120000) { lastVisibleSync = Date.now(); syncNow(true); } });
    setInterval(updateSkyBg, 60000);
    window.addEventListener('resize', () => updateSkyBg());
    setInterval(() => {
      const active = document.activeElement && document.activeElement.tagName === 'INPUT';
      if (!S.sheet && !active && S.loaded && (S.tab === 'home')) render();
    }, 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(true); tiltStop(); } else { render(); if (S.blind && !blindLock) try { navigator.wakeLock && navigator.wakeLock.request('screen').then((l) => { blindLock = l; }).catch(() => {}); } catch (e) {} } });
    window.addEventListener('pagehide', () => flush(true));
  }
  init();
})();
