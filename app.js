/*
 * 만든이
 * 박지환 / 기상·지진장비 인증센터 지진검인증실
 */
/* 식수 체크 - 핵심(저장소, 시간, 공휴일, 집계, QR 인식) */
(function () {
  "use strict";
  var A = window.A = { VERSION: "0.0.1", UPDATED: "2026-12-09" };
  var $ = A.$ = function (id) { return document.getElementById(id); };

  /* ================= 공통 ================= */
  var pad = A.pad = function (n) { return n < 10 ? "0" + n : "" + n; };
  A.ymd = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  A.hms = function (d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); };
  A.stamp = function (d) { return A.ymd(d) + " " + A.hms(d); };
  A.parseStamp = function (s) {
    var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  };
  A.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  A.hhmm = function (s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    return (h > 23 || mi > 59) ? null : h * 60 + mi;
  };
  A.toast = function (msg, ms) {
    var t = $("toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(A._tt); A._tt = setTimeout(function () { t.classList.remove("on"); }, ms || 2600);
  };
  /* ID 정규화: 영문/숫자/-/_ 20자 이내, 숫자 ID는 앞자리 0 제거 */
  A.normId = function (s) {
    s = String(s == null ? "" : s).trim();
    if (!/^[A-Za-z0-9_\-]{1,20}$/.test(s)) return "";
    if (/^\d+$/.test(s)) s = s.replace(/^0+(?=\d)/, "");
    return s;
  };
  A.idKey = function (id) {   // 정렬용: 숫자 ID는 숫자순
    return /^\d+$/.test(id) ? [0, parseInt(id, 10), ""] : [1, 0, id];
  };
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  A.cmpArr = function (a, b) { for (var i = 0; i < a.length; i++) { var c = cmp(a[i], b[i]); if (c) return c; } return 0; };
  A.extKey = function (e) {   // 내선번호 순 (숫자 → 문자 → 빈칸), 같으면 소속/이름/ID
    var x = String(e.ext || "").trim(), k;
    if (/^\d+$/.test(x)) k = [0, parseInt(x, 10), x]; else if (x) k = [1, 0, x]; else k = [2, 0, ""];
    return k.concat([e.dept || "", e.name || ""], A.idKey(e.id));
  };
  A.sortedEmployees = function () {
    return A.state.employees.slice().sort(function (a, b) { return A.cmpArr(A.extKey(a), A.extKey(b)); });
  };

  /* ================= 저장소 (IndexedDB) ================= */
  function defaults() {
    return {
      v: 1, seq: 0, employees: [], records: [],
      settings: { start: "11:00", end: "14:00", repeatSec: 4, includeUnreg: true, scanCooldown: 4, sound: "both", camId: "", camFacing: "environment", voice: "" },
      holidays: { auto: {}, manual: {}, removed: {}, years: {} },
      sync: { offsetMs: 0, last: null, lastHol: null },
      pin: { salt: "", hash: "" }, auth: { super: null, admins: [], lock: {} }, log: [], lastExport: null, lastBackup: null
    };
  }
  A.state = defaults();
  A.empMap = {};
  A.rebuild = function () {
    A.empMap = {};
    A.state.employees.forEach(function (e) { A.empMap[e.id] = e; });
  };
  function merge(v) {
    var d = defaults();
    Object.keys(d).forEach(function (k) {
      if (v[k] === undefined) return;
      if (d[k] && typeof d[k] === "object" && !Array.isArray(d[k])) d[k] = Object.assign(d[k], v[k]); else d[k] = v[k];
    });
    A.state = d;
  }
  function idb() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("IndexedDB 없음"));
      var q = indexedDB.open("mealqr", 1);
      q.onupgradeneeded = function () { q.result.createObjectStore("kv"); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
  }
  A.load = function () {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction("kv").objectStore("kv").get("state");
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    }).catch(function () {
      try { return JSON.parse(localStorage.getItem("mealqr_state") || "null"); } catch (e) { return null; }
    }).then(function (v) { if (v) merge(v); A.rebuild(); });
  };
  A.setState = function (v) { merge(v); A.rebuild(); return A.save(true); };
  var saveTimer = null;
  function flush() {
    clearTimeout(saveTimer);
    var snap = A.state;
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(snap, "state");
        tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; tx.onabort = function () { rej(tx.error); };
      });
    }).then(function () { A.storageFail = false; }).catch(function () {
      try { localStorage.setItem("mealqr_state", JSON.stringify(snap)); A.storageFail = false; }
      catch (e) { A.storageFail = true; A.toast("저장 실패! 휴대폰 저장공간을 확인하세요.", 5000); }
    });
  }
  A.save = function (immediate) {
    if (immediate) return flush();
    clearTimeout(saveTimer); saveTimer = setTimeout(flush, 120);
    return Promise.resolve();
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });

  /* ================= 시간 / 동기화 ================= */
  A.now = function () { return new Date(Date.now() + (A.state.sync.offsetMs || 0)); };
  /* 같은 주소(서버)에 HEAD 요청을 보내 응답 헤더의 Date로 폰 시계 오차를 측정한다. 인터넷이 될 때만 가능 */
  A.syncTime = function () {
    var t0 = Date.now();
    return fetch("./?sync=" + t0, { method: "HEAD", cache: "no-store" }).then(function (r) {
      var t1 = Date.now(), d = r.headers.get("Date");
      if (!d) throw new Error("서버 시각을 받지 못했습니다.");
      var server = new Date(d).getTime();
      if (isNaN(server)) throw new Error("서버 시각 형식 오류");
      var offset = Math.round(server + 500 - (t0 + t1) / 2);   // Date 헤더는 초 단위 → 중간값 보정
      A.state.sync.offsetMs = offset;
      A.state.sync.last = A.stamp(A.now());
      A.save(true);
      return offset;
    });
  };

  /* ================= 공휴일 ================= */
  A.holidays = function (year) {
    var h = A.state.holidays, res = {}, pre = year + "-";
    [window.HOLIDAYS_BUILTIN || {}, h.auto, h.manual].forEach(function (src) {
      Object.keys(src).forEach(function (k) { if (k.indexOf(pre) === 0) res[k] = src[k]; });
    });
    Object.keys(h.removed || {}).forEach(function (k) { if (!h.manual[k]) delete res[k]; });
    return res;
  };
  /* 인터넷 연결 시 월력요항 정리본에서 해당 연도 공휴일을 받아 저장 (실패하면 내장표 사용) */
  A.fetchHolidays = function (year) {
    return fetch("https://holidays.hyunbin.page/" + year + ".json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var h = A.state.holidays, n = 0, pre = year + "-";
        Object.keys(h.auto).forEach(function (k) { if (k.indexOf(pre) === 0) delete h.auto[k]; });
        Object.keys(data || {}).forEach(function (k) {
          if (new RegExp("^" + year + "-\\d{2}-\\d{2}$").test(k)) {
            var v = data[k]; h.auto[k] = (Array.isArray(v) ? v.join(", ") : String(v)) || "공휴일"; n++;
          }
        });
        if (!n) throw new Error("해당 연도 자료 없음");
        h.years[year] = "인터넷 " + A.stamp(A.now()).slice(0, 10);
        A.state.sync.lastHol = A.stamp(A.now());
        A.save(true);
        return n;
      });
  };

  /* ================= 집계 ================= */
  A.inSlot = function (d) {
    var m = d.getHours() * 60 + d.getMinutes(), s = A.hhmm(A.state.settings.start), e = A.hhmm(A.state.settings.end);
    return s !== null && e !== null && m >= s && m <= e;
  };
  /* 대상 월 집계: counts {"id|일": 식수}, log [{r, d, status}]  status: 식수 / 중복 / 시간외
     repeatSec = 0 → 하루 1식, > 0 → 마지막 인정 기록 후 repeatSec초 이상 지나 다시 찍으면 1식 추가 */
  A.aggregate = function (year, month) {
    var pre = year + "-" + pad(month), rep = A.state.settings.repeatSec || 0;
    var recs = A.state.records.filter(function (r) { return r.t.indexOf(pre) === 0; }).sort(function (a, b) {
      return cmp(a.t, b.t) || cmp(a.seq, b.seq);
    });
    var counts = {}, last = {}, log = [];
    recs.forEach(function (r) {
      var d = A.parseStamp(r.t), status;
      if (!d) return;
      if (!A.inSlot(d)) status = "시간외";
      else {
        var key = r.id + "|" + d.getDate(), prev = last[key];
        if (prev === undefined || (rep > 0 && (d - prev) / 1000 >= rep)) { counts[key] = (counts[key] || 0) + 1; last[key] = d; status = "식수"; }
        else status = "중복";
      }
      log.push({ r: r, d: d, status: status });
    });
    return { counts: counts, log: log };
  };
  A.addRecord = function (id, stamp, manual) {
    var rec = { seq: ++A.state.seq, id: id, t: stamp, adj: A.state.sync.offsetMs || 0 };
    if (manual) rec.m = 1;
    A.state.records.push(rec);
    return rec;
  };
  A.todayRecords = function () {
    var today = A.ymd(A.now());
    return A.state.records.filter(function (r) { return r.t.indexOf(today) === 0; });
  };
  A.who = function (id) {
    var p = A.empMap[id];
    return p ? ((p.rank ? p.rank + " " : "") + (p.name || ("ID " + id))).trim() : "";
  };

  /* ================= 화면 전환 ================= */
  A.view = "home";
  A.show = function (name) {
    ["home", "scan", "pin", "admin"].forEach(function (n) { $("v-" + n).hidden = (n !== name); });
    A.view = name;
    if (name === "scan") { renderScan(); A.startCam(); } else A.stopCam();
    if (name === "home") A.renderHome(); if (name === "scan") scanClock();
    window.scrollTo(0, 0);
  };
  A.go = function (name) {
    if (name === "home") { history.pushState({ v: "home" }, ""); A.show("home"); return; }
    history.pushState({ v: name }, ""); A.show(name);
  };
  window.addEventListener("popstate", function () {
    if (!$("modal").hidden) { A.closeSheet(); history.pushState({ v: A.view }, ""); return; }
    if (A.view !== "home") { A.adminUnlocked = false; A.session = null; A.show("home"); }
  });
  A.sheet = function (html) { $("sheet").innerHTML = html; $("modal").hidden = false; };
  A.closeSheet = function () { $("modal").hidden = true; $("sheet").innerHTML = ""; };
  $("modal").addEventListener("click", function (e) { if (e.target === $("modal")) A.closeSheet(); });

  /* ================= 홈 ================= */
  A.renderHome = function () {
    var n = A.now(), wd = "일월화수목금토"[n.getDay()];
    $("ver").textContent = "v" + A.VERSION;
    $("clock").textContent = (n.getMonth() + 1) + "월 " + n.getDate() + "일 (" + wd + ") " + A.hms(n);
    var seen = {}, c = 0;
    A.todayRecords().forEach(function (r) { if (!seen[r.id]) { seen[r.id] = 1; c++; } });
    $("homeCnt").innerHTML = "오늘 식사 확인 <b>" + c + "</b>명";
    var s = A.state.sync, lines = [], off = Math.round((s.offsetMs || 0) / 1000);
    if (!s.last) lines.push('<span class="red">시간 동기화: 아직 안 함</span> (관리자 모드 → 설정)');
    else {
      var days = Math.floor((Date.now() + s.offsetMs - A.parseStamp(s.last).getTime()) / 86400000);
      lines.push('시간 보정 ' + (off >= 0 ? "+" : "") + off + "초 · 마지막 동기화 " + s.last.slice(5, 16) +
        (days >= 10 ? ' <span class="red">(' + days + "일 전 - 재동기화 필요)</span>" : ""));
    }
    var hy = A.state.holidays.years[A.now().getFullYear()];
    lines.push("공휴일: " + (hy ? "인터넷 갱신(" + hy.replace("인터넷 ", "") + ")" : "내장표 사용") + " · 명단 " + A.state.employees.length + "명");
    var lb = A.state.lastBackup;
    lines.push("마지막 백업: " + (lb ? lb.slice(0, 10) : '<span class="red">없음</span>') + " · 기록 " + A.state.records.length + "건");
    if (A.storageFail) lines.push('<span class="red">저장 오류가 발생했습니다.</span>');
    $("homeStatus").innerHTML = lines.join("<br>");
  };
  setInterval(function () { if (A.view === "home") A.renderHome(); }, 1000);
  //-------- QR 인식 화면 현재 시각 --------//
  function scanClock() {
    var n = A.now(), wd = "일월화수목금토"[n.getDay()];
    $("scanClock").textContent = (n.getMonth() + 1) + "월 " + n.getDate() + "일 (" + wd + ") " + A.hms(n);
  }
  setInterval(function () { if (A.view === "scan") scanClock(); }, 1000);

  /* ================= QR 인식 ================= */
  var lastId = "", lastTime = 0, stream = null, scanning = false, wake = null, lastRec = null, lastRecAt = 0;
  var canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  var actx = null;
  function unlockAudio() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
    } catch (e) {}
  }
  document.addEventListener("pointerdown", unlockAudio);
  function tone(freq, t0, dur, type, vol) {
    var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + t0;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function chime(ok) {   // 성공: 띵~ (맑은 2음) / 실패: 땡~ (낮은 경고음)
    try {
      unlockAudio();
      if (ok) { tone(1175, 0, 0.45, "sine", 0.35); tone(1568, 0.12, 0.7, "sine", 0.3); }
      else { tone(196, 0, 0.55, "square", 0.22); tone(185, 0.02, 0.55, "sawtooth", 0.12); }
    } catch (e) {}
  }
  /* 한국어 음성 찾기: 한국어 음성이 아예 없으면 엉뚱한 언어로 읽지 않도록 음성을 내지 않는다 */
  function allVoices() { try { return window.speechSynthesis ? speechSynthesis.getVoices() || [] : []; } catch (e) { return []; } }
  A.allVoices = allVoices;
  function isKo(v) { return /^(ko|kor)([-_]|$)/i.test(v.lang || "") || /한국|korean|korea/i.test(v.name || ""); }
  A.koVoices = function () { return allVoices().filter(isKo); };
  function pickVoice(name) {
    var all = allVoices(), ko = all.filter(isKo), n = name === undefined ? (A.state.settings.voice || "") : name, i;
    if (n) for (i = 0; i < all.length; i++) if (all[i].name === n) return all[i];     // 직접 고른 음성(모든 언어 가능)
    for (i = 0; i < ko.length; i++) if (ko[i].localService) return ko[i];             // 인터넷 없이 되는 음성 우선
    return ko[0] || null;
  }
  function speak(text, voiceName, onErr) {
    try {
      if (!window.speechSynthesis) return false;
      var v = pickVoice(voiceName);
      if (!v && allVoices().length) return false;       // 음성 목록은 있는데 한국어가 없음 → 말하지 않음(효과음만)
      if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
      try { speechSynthesis.resume(); } catch (e) {}
      var u = new SpeechSynthesisUtterance(text); u.lang = v ? v.lang : "ko-KR"; if (v) u.voice = v; u.rate = 1.0; u.volume = 1;
      u.onerror = function (e) { if (onErr) onErr((e && e.error) || "error"); };
      setTimeout(function () { try { speechSynthesis.speak(u); } catch (e) { if (onErr) onErr(String(e)); } }, 80);   // 취소 직후 바로 말하면 안드로이드에서 무시되는 경우가 있음
      return true;
    } catch (e) { return false; }
  }
  if (window.speechSynthesis) { try { speechSynthesis.getVoices(); } catch (e) {} }
  /* 설정 화면의 소리 시험 듣기: kind(ok/fail), mode(both/chime/voice/off), 음성 이름 */
  A.previewSound = function (text, kind, mode, voiceName) {
    var ok = kind === "ok"; unlockAudio();
    if (mode === "off") return;
    if (mode === "both" || mode === "chime") chime(ok);
    if (mode === "both" || mode === "voice") setTimeout(function () { speak(text, voiceName, function (er) { A.toast("음성 재생 오류: " + er, 4000); }); }, mode === "both" ? 450 : 0);
  };
  function flash(ok) {
    var f = $("flash"); f.className = ""; void f.offsetWidth; f.className = ok ? "go" : "no";
  }
  function feedback(kind, text) {
    var ok = kind === "ok", mode = A.state.settings.sound || "both";
    flash(ok);
    try { if (navigator.vibrate) navigator.vibrate(ok ? 120 : [150, 80, 150]); } catch (e) {}
    if (mode === "both" || mode === "chime") chime(ok);
    if ((mode === "both" || mode === "voice") && text) setTimeout(function () { speak(text); }, mode === "both" ? 450 : 0);
  }
  function show(kind, big, sub) {
    var r = $("result");
    r.className = ""; void r.offsetWidth; r.className = kind;      // 같은 종류가 연속돼도 깜빡임 애니메이션이 다시 시작되도록
    r.innerHTML = '<div><div class="big">' + A.esc(big) + "</div>" + (sub ? '<div class="sub">' + A.esc(sub) + "</div>" : "") + "</div>";
  }
  function renderScan() {
    var rows = A.todayRecords().slice().reverse(), seen = {}, c = 0;
    A.todayRecords().forEach(function (r) { if (!seen[r.id]) { seen[r.id] = 1; c++; } });
    $("scanCnt").innerHTML = "오늘 <b>" + c + "</b>명";
    $("todayList").innerHTML = rows.length ? rows.slice(0, 12).map(function (r) {
      var p = A.empMap[r.id];
      return '<div class="item"><span class="t">' + r.t.slice(11, 16) + '</span><span class="main">' +
        A.esc(p ? A.who(r.id) : "미등록 " + r.id) + '<div class="sub">' + A.esc(p ? p.dept : "") + "</div></span></div>";
    }).join("") : '<div class="empty">오늘 기록이 없습니다.</div>';
    $("undoBtn").hidden = !(lastRec && Date.now() - lastRecAt < 120000);
  }
  A.handleScan = function (raw, force) {
    var id = A.normId(raw);
    if (!id) { show("bad", "식수용 QR이 아닙니다", String(raw).slice(0, 30)); feedback("bad", "인식에 실패하였습니다"); return; }
    var now = Date.now(), GAP = 2000;
    if (!force && id === lastId && now - lastTime < GAP) { lastTime = now; return; }   // QR을 계속 비추는 동안은 1회만(QR이 2초 이상 안 보였다가 다시 보이면 새로 찍은 것으로 처리)
    lastId = id; lastTime = now;
    var d = A.now();
    var rec = A.addRecord(id, A.stamp(d)); lastRec = rec; lastRecAt = now;
    A.save(true);
    var ag = A.aggregate(d.getFullYear(), d.getMonth() + 1);
    var ent = ag.log.filter(function (x) { return x.r === rec; })[0], st = ent ? ent.status : "식수";
    var n = ag.counts[id + "|" + d.getDate()] || 0, p = A.empMap[id], who = p ? A.who(id) : "ID " + id;
    if (st === "시간외") { show("warn", who + " 님", "중식 시간이 아니어서 집계되지 않았습니다"); feedback("bad", "중식 시간이 아닙니다"); }
    else if (st === "중복") {
      var rep = A.state.settings.repeatSec || 0, prevOk = null;
      ag.log.forEach(function (x) { if (x.r.id === id && x.status === "식수" && x.d < ent.d && x.d.getDate() === ent.d.getDate()) prevOk = x.d; });
      var left = rep > 0 && prevOk ? Math.max(1, Math.ceil(rep - (ent.d - prevOk) / 1000)) : 0;
      show("dup", "이미 확인되었습니다", who + " 님 · " + (left ? "QR 연속 인식 시 " + left + "초 후 인식 가능" : "오늘 이미 식사 확인됨 (집계 안 함)"));
      feedback("bad", "이미 확인되었습니다");
    }
    else if (!p) { show("warn", "미등록 ID: " + id, "기록은 저장했습니다. 관리자에게 알려주세요."); feedback("bad", "등록되지 않은 인원 입니다"); }
    else { show("ok", who + " 님 식사 확인", (n >= 2 ? n + "식째 · " : "") + (p.dept || "")); feedback("ok", "식사 맛있게 드세요"); }
    renderScan();
  };
  function decodeSource(src, w, h, invert, max) {
    max = max || 640;
    var s = Math.min(1, max / Math.max(w, h));
    canvas.width = Math.round(w * s); canvas.height = Math.round(h * s);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    var data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(data.data, data.width, data.height, { inversionAttempts: invert ? "attemptBoth" : "dontInvert" });
  }
  function tick() {
    if (!scanning) return;
    var v = $("v");
    if (v.readyState >= 2 && v.videoWidth) {
      try { var c = decodeSource(v, v.videoWidth, v.videoHeight, false); if (c && c.data) A.handleScan(c.data); } catch (e) {}
    }
    setTimeout(tick, 120);
  }
  function camError(msg) {
    scanning = false;
    $("camoff").style.display = "flex"; $("camoff").textContent = "카메라를 사용할 수 없습니다";
    var e = $("camerr"); e.hidden = false;
    e.innerHTML = "<b>카메라를 켜지 못했습니다.</b><br>" + A.esc(msg) +
      "<br>· 설정에서 이 앱의 카메라 권한을 '허용'으로 바꾼 뒤 [카메라 다시 켜기]를 누르세요." +
      "<br>· 안 되면 [사진으로 인식]이나 ID 직접 입력을 사용하세요.";
  }
  A.stopCam = function () {
    scanning = false;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    if (wake) { try { wake.release(); } catch (e) {} wake = null; }
  };
  A.startCam = function () {
    A.stopCam(); $("camerr").hidden = true; $("camoff").style.display = "flex"; $("camoff").textContent = "카메라를 켜는 중...";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camError("이 환경에서는 카메라를 쓸 수 없습니다. (보안 연결이 아님)"); return; }
    openCam(true);
  };
  /* 저장된 카메라 선택(장치 ID 또는 전면/후면)에 맞는 영상 조건 */
  A.videoConstraints = function (useId) {
    var S = A.state.settings, v = { width: { ideal: 1280 } };
    if (useId && S.camId) v.deviceId = { exact: S.camId }; else v.facingMode = { ideal: S.camFacing || "environment" };
    return { video: v, audio: false };
  };
  function openCam(useId) {
    navigator.mediaDevices.getUserMedia(A.videoConstraints(useId))
      .then(function (s) {
        if (A.view !== "scan") { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s; var v = $("v"); v.srcObject = s;
        var fm = "", lb = "";   // 전면 카메라는 거울처럼 좌우 반전해서 보여줌 (QR 인식은 원본 영상 그대로 사용)
        try { var t0 = s.getVideoTracks()[0]; fm = (t0.getSettings && t0.getSettings().facingMode) || ""; lb = t0.label || ""; } catch (e) {}
        var S0 = A.state.settings;
        v.classList.toggle("mirror", fm ? fm === "user" : (/front|user|전면/i.test(lb) || (!S0.camId && S0.camFacing === "user")));
        return v.play().then(function () {
          $("camoff").style.display = "none"; scanning = true; tick();
          if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {});
        });
      })
      .catch(function (e) {
        if (useId && A.state.settings.camId && e && (e.name === "OverconstrainedError" || e.name === "NotFoundError")) {   // 저장된 장치가 없어졌으면 기본으로
          A.state.settings.camId = ""; A.save(); openCam(false); return;
        }
        camError((e && e.name ? e.name + ": " : "") + (e && e.message ? e.message : ""));
      });
  }
  /* 카메라 전환: 카메라가 2개 이상이면 다음 장치로, 아니면 전면/후면 방향을 바꿈 */
  A.switchCam = function () {
    var S = A.state.settings, cur = "";
    try { var t = stream && stream.getVideoTracks()[0]; cur = t && t.getSettings ? (t.getSettings().deviceId || "") : ""; } catch (e) {}
    var next = navigator.mediaDevices && navigator.mediaDevices.enumerateDevices ? navigator.mediaDevices.enumerateDevices() : Promise.resolve([]);
    next.then(function (list) {
      var cams = list.filter(function (d) { return d.kind === "videoinput" && d.deviceId; });
      if (cams.length >= 2) {
        var i = cams.map(function (d) { return d.deviceId; }).indexOf(cur), n = cams[(i + 1) % cams.length];
        S.camId = n.deviceId; A.toast("카메라 전환: " + (n.label || ((i + 1) % cams.length + 1) + "번"));
      } else {
        S.camId = ""; S.camFacing = S.camFacing === "user" ? "environment" : "user"; A.toast(S.camFacing === "user" ? "전면 카메라" : "후면 카메라");
      }
      A.save(true); A.startCam();
    }).catch(function () { S.camId = ""; S.camFacing = S.camFacing === "user" ? "environment" : "user"; A.save(true); A.startCam(); });
  };
  function photoDecode(file) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var c = null;
      try { c = decodeSource(img, img.naturalWidth, img.naturalHeight, true, 800); } catch (e) {}
      if (!c) { try { c = decodeSource(img, img.naturalWidth, img.naturalHeight, true, 1800); } catch (e) {} }
      URL.revokeObjectURL(url);
      if (c && c.data) A.handleScan(c.data, true);
      else { show("bad", "QR을 찾지 못했습니다", "QR이 크게 나오도록 다시 찍어 주세요."); feedback("bad", "인식에 실패하였습니다"); }
    };
    img.onerror = function () { show("bad", "사진을 열 수 없습니다", ""); };
    img.src = url;
  }
  $("manualBtn").onclick = function () {
    var v = $("manual").value; if (!v.trim()) return;
    A.handleScan(v, true); $("manual").value = "";
  };
  $("manual").addEventListener("keydown", function (e) { if (e.key === "Enter") $("manualBtn").click(); });
  $("photo").addEventListener("change", function () { if (this.files && this.files[0]) photoDecode(this.files[0]); this.value = ""; });
  $("camBtn").onclick = function () { A.startCam(); };
  $("camSw").onclick = function () { A.switchCam(); };
  $("undoBtn").onclick = function () {
    if (!lastRec) return;
    var i = A.state.records.indexOf(lastRec);
    if (i >= 0 && confirm("방금 기록(" + (A.who(lastRec.id) || lastRec.id) + " " + lastRec.t.slice(11, 16) + ")을 취소할까요?")) {
      A.state.records.splice(i, 1); lastRec = null; lastId = ""; A.save(true);
      var r = $("result"); r.className = "idle"; r.textContent = "기록을 취소했습니다"; renderScan();
    }
  };
  document.addEventListener("visibilitychange", function () {
    if (A.view !== "scan") return;
    if (document.visibilityState === "visible") A.startCam(); else A.stopCam();
  });

  /* ================= 시작 ================= */
  var deferredInstall = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredInstall = e; $("installBtn").hidden = false; });
  window.addEventListener("appinstalled", function () { $("installBtn").hidden = true; A.toast("설치되었습니다."); });
  $("installBtn").onclick = function () { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; } };
  $("goScan").onclick = function () { A.go("scan"); };
  $("goAdmin").onclick = function () { A.adminEnter(); };
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-back]") : null;
    if (b) { if (history.length > 1) history.back(); else A.show("home"); }
  });

  A.init = function () {
    A.load().then(function () {
      A.show("home"); history.replaceState({ v: "home" }, "");
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(function () {});
        navigator.serviceWorker.addEventListener("controllerchange", function () {
          if (A._swSeen) A.toast("새 버전이 적용되었습니다. 앱을 다시 열어 주세요.", 5000);
          A._swSeen = true;
        });
        if (navigator.serviceWorker.controller) A._swSeen = true;
      }
    });
  };
})();
