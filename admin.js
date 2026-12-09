/*
 * 만든이
 * 박지환 / 기상·지진장비 인증센터 지진검인증실
 */
/* 식수 체크 - 관리자 모드 (PIN, 인원, QR, 식수현황, 설정) */
(function () {
  "use strict";
  var A = window.A, $ = A.$, esc = A.esc, pad = A.pad;
  var WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  var tab = "emp", curY = 0, curM = 0, selected = {};
  A.adminUnlocked = false;

  /* ================= 계정 / 로그인 ================= */
  var ITER = 150000, MAXFAIL = 5, LOCKMS = 5 * 60 * 1000, loginRole = "admin", lastAct = Date.now();
  A.session = null;
  function hasCrypto() { return !!(window.crypto && crypto.subtle); }
  function rndB64(n) { return b64enc(crypto.getRandomValues(new Uint8Array(n))); }
  function pbk(pw, saltB64, iter) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64dec(saltB64), iterations: iter || ITER }, k, 256);
    }).then(function (b) { return new Uint8Array(b); });
  }
  function mkCred(pw) { var salt = rndB64(16); return pbk(pw, salt).then(function (h) { return { salt: salt, hash: b64enc(h) }; }); }
  function chkCred(c, pw) { return c ? pbk(pw, c.salt).then(function (h) { return b64enc(h) === c.hash; }) : Promise.resolve(false); }
  function isSuper() { return !!(A.session && A.session.role === "super"); }
  A.audit = function (act) {
    var L = A.state.log; L.push({ t: A.stamp(A.now()), who: A.session ? A.session.label : "-", act: act });
    if (L.length > 500) L.splice(0, L.length - 500); A.save();
  };
  function logout(msg) { A.adminUnlocked = false; A.session = null; A.closeSheet(); A.show("home"); if (msg) A.toast(msg); }
  document.addEventListener("pointerdown", function () { lastAct = Date.now(); });
  setInterval(function () { if (A.view === "admin" && A.session && Date.now() - lastAct > 10 * 60 * 1000) logout("10분 동안 사용이 없어 로그아웃되었습니다."); }, 10000);

  function renderLogin() {
    var setup = !A.state.auth.super;
    $("pinInput").value = ""; $("pinInput2").value = ""; $("loginId").value = ""; $("pinHint").textContent = "";
    $("roleTog").hidden = setup; $("pinInput2").hidden = !setup; $("pinRestore").hidden = !setup;
    if (setup) {
      $("loginId").hidden = true;
      $("pinMsg").textContent = "처음 사용: 최고 관리자 비밀번호를 정하세요 (6자 이상)";
      $("pinHint").textContent = "최고 관리자 비밀번호를 잊으면 복구할 수 없습니다. 새 기기라면 아래에서 백업 파일을 복원하세요.";
    } else setRole(loginRole);
  }
  function setRole(r) {
    loginRole = r;
    $("roleAdmin").className = r === "admin" ? "" : "sub"; $("roleSuper").className = r === "super" ? "" : "sub";
    $("loginId").hidden = r === "super";
    $("pinMsg").textContent = r === "super" ? "최고 관리자 비밀번호를 입력하세요" : "관리자 아이디와 비밀번호를 입력하세요";
    $("pinHint").textContent = "";
  }
  $("roleAdmin").onclick = function () { setRole("admin"); };
  $("roleSuper").onclick = function () { setRole("super"); };
  A.adminEnter = function () {
    if (!hasCrypto()) { A.toast("보안 연결(HTTPS)에서만 로그인할 수 있습니다.", 4000); return; }
    if (A.adminUnlocked && A.session) { A.go("admin"); openAdmin(); return; }
    renderLogin(); A.go("pin");
    setTimeout(function () { ($("loginId").hidden ? $("pinInput") : $("loginId")).focus(); }, 100);
  };
  function loggedIn(role, id, label) {
    A.session = { role: role, id: id, label: label }; A.adminUnlocked = true; lastAct = Date.now();
    A.audit("로그인"); A.show("admin"); openAdmin();
  }
  $("pinOk").onclick = function () {
    var pw = $("pinInput").value, hint = $("pinHint");
    function err(m) { hint.innerHTML = '<span class="red">' + esc(m) + "</span>"; }
    if (!A.state.auth.super) {                                   // 최초 설정
      if (pw.length < 6) { err("6자 이상 입력하세요."); return; }
      if (pw !== $("pinInput2").value) { err("비밀번호 확인이 일치하지 않습니다."); return; }
      mkCred(pw).then(function (c) { A.state.auth.super = c; A.session = { role: "super", id: "", label: "최고관리자" }; A.audit("최고 관리자 비밀번호 설정"); A.save(true); loggedIn("super", "", "최고관리자"); });
      return;
    }
    var key = loginRole === "super" ? "#super" : $("loginId").value.trim().toLowerCase();
    if (!key) { err("아이디를 입력하세요."); return; }
    if (!pw) { err("비밀번호를 입력하세요."); return; }
    var lk = A.state.auth.lock[key] || { n: 0, until: 0 };
    if (lk.until > Date.now()) { err("로그인 시도가 너무 많습니다. " + Math.ceil((lk.until - Date.now()) / 60000) + "분 후 다시 시도하세요."); return; }
    var cred = loginRole === "super" ? A.state.auth.super : (A.state.auth.admins.filter(function (a) { return a.id === key; })[0] || null);
    chkCred(cred, pw).then(function (ok) {
      if (ok) {
        delete A.state.auth.lock[key]; A.save(true);
        loggedIn(loginRole, loginRole === "super" ? "" : cred.id, loginRole === "super" ? "최고관리자" : cred.name || cred.id);
      } else {
        lk.n++; if (lk.n >= MAXFAIL) { lk.until = Date.now() + LOCKMS; lk.n = 0; }
        A.state.auth.lock[key] = lk; A.session = null; A.audit("로그인 실패: " + (loginRole === "super" ? "최고관리자" : key)); A.save(true);
        err(lk.until > Date.now() ? "5회 실패하여 5분간 잠겼습니다." : "아이디 또는 비밀번호가 맞지 않습니다.");
        $("pinInput").value = "";
      }
    });
  };
  ["pinInput", "pinInput2", "loginId"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") $("pinOk").click(); }); });
  $("pinRestore").onclick = function () { restoreFlow(); };

  function openAdmin() {
    var n = A.now(); if (!curY) { curY = n.getFullYear(); curM = n.getMonth() + 1; }
    document.querySelector("#v-admin .bar-right").textContent = A.session ? A.session.label : "";
    setTab(tab);
  }
  document.querySelectorAll("#tabs button").forEach(function (b) { b.onclick = function () { setTab(b.getAttribute("data-tab")); }; });
  function setTab(t) {
    tab = t;
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === t); });
    ({ emp: renderEmp, qr: renderQr, meal: renderMeal, set: renderSet, acct: renderAcct })[t]();
  }
  function panel(html) { $("panel").innerHTML = html; }
  function bind(id, fn) { var e = $(id); if (e) e.onclick = fn; }
  function fileInput(accept, cb) {
    var i = document.createElement("input"); i.type = "file"; i.accept = accept;
    i.onchange = function () { if (i.files && i.files[0]) cb(i.files[0]); };
    i.click();
  }
  function ym(y, m) { return y + "-" + pad(m); }

  /* ================= 인원 ================= */
  function renderEmp() {
    var list = A.sortedEmployees();
    panel('<div class="row"><button id="eAdd">+ 인원 추가</button><button id="eImp" class="sub">엑셀·CSV 가져오기</button></div>' +
      '<div class="row"><button id="eTpl" class="sub small">양식 받기</button><button id="eExp" class="sub small">인원 내보내기</button></div>' +
      '<div class="row"><button id="eSend" class="sub small">명단 보내기(QR)</button><button id="eRecv" class="sub small">명단 받기(QR)</button></div>' +
      '<div class="hint">등록 ' + list.length + '명 · 내선번호 순 정렬 · 항목을 누르면 수정/삭제</div>' +
      '<div class="list">' + (list.length ? list.map(function (e) {
        return '<div class="item tap" data-id="' + esc(e.id) + '"><span class="main">' + esc((e.rank ? e.rank + " " : "") + (e.name || "(이름없음)")) +
          '<div class="sub">' + esc([e.dept, "내선 " + (e.ext || "-"), "ID " + e.id].join(" · ")) + "</div></span></div>";
      }).join("") : '<div class="empty">등록된 인원이 없습니다.</div>') + "</div>");
    bind("eAdd", function () { editEmp(null); });
    bind("eImp", importEmp);
    bind("eSend", sendRoster);
    bind("eRecv", recvRoster);
    bind("eTpl", function () { A.rosterFile("template").then(function (f) { A.deliver(f, "download"); }); });
    bind("eExp", function () { A.rosterFile("export").then(function (f) { A.deliver(f, "share"); }); });
    document.querySelectorAll("#panel .item.tap").forEach(function (el) { el.onclick = function () { editEmp(el.getAttribute("data-id")); }; });
  }
  function editEmp(id) {
    var e = id ? A.empMap[id] : { id: "", dept: "", rank: "", name: "", ext: "" };
    A.sheet("<h3>" + (id ? "인원 수정" : "인원 추가") + "</h3>" +
      '<div class="field"><label>ID (QR에 들어가는 번호, 영문/숫자)</label><input id="fId" type="text" value="' + esc(e.id) + '"' + (id ? " readonly" : "") + "></div>" +
      '<div class="field"><label>소속</label><input id="fDept" type="text" value="' + esc(e.dept) + '"></div>' +
      '<div class="field"><label>직급</label><input id="fRank" type="text" value="' + esc(e.rank) + '"></div>' +
      '<div class="field"><label>이름</label><input id="fName" type="text" value="' + esc(e.name) + '"></div>' +
      '<div class="field"><label>내선번호</label><input id="fExt" type="text" value="' + esc(e.ext) + '"></div>' +
      '<div class="row"><button id="fOk">저장</button>' + (id ? '<button id="fDel" class="danger">삭제</button>' : "") + '<button id="fNo" class="sub">닫기</button></div>');
    bind("fNo", A.closeSheet);
    bind("fOk", function () {
      var nid = id || A.normId($("fId").value);
      if (!nid) { A.toast("ID를 올바르게 입력하세요 (영문/숫자 20자 이내)"); return; }
      if (!id && A.empMap[nid]) { A.toast("이미 등록된 ID입니다."); return; }
      var obj = { id: nid, dept: $("fDept").value.trim(), rank: $("fRank").value.trim(), name: $("fName").value.trim(), ext: $("fExt").value.trim() };
      if (id) { var i = A.state.employees.indexOf(A.empMap[id]); A.state.employees[i] = obj; } else A.state.employees.push(obj);
      A.audit((id ? "인원 수정 " : "인원 추가 ") + nid + " " + obj.name);
      A.rebuild(); A.save(true); A.closeSheet(); renderEmp();
    });
    bind("fDel", function () {
      if (!confirm((e.name || e.id) + " 님을 삭제할까요?\n(이미 기록된 식수는 '미등록 ID'로 남습니다)")) return;
      A.audit("인원 삭제 " + id + " " + (e.name || ""));
      A.state.employees.splice(A.state.employees.indexOf(A.empMap[id]), 1);
      A.rebuild(); A.save(true); A.closeSheet(); renderEmp();
    });
  }
  function importSheet(r, title) {
    var dup = r.list.filter(function (x) { return A.empMap[x.id]; }).length, add = r.list.length - dup;
    A.sheet("<h3>" + (title || "가져오기 확인") + "</h3><div class='hint' style='font-size:15px'>받은 인원 " + r.list.length + "명 (현재 등록 " + A.state.employees.length + "명)<br>신규 " + add + "명 / 기존 ID와 중복 " + dup + "명" +
      (r.skipped ? "<br>제외(ID 오류·중복) " + r.skipped + "행" : "") + "</div>" +
      '<div class="row"><button id="iNew">신규만 추가</button>' + (dup ? '<button id="iAll" class="sub">중복은 덮어쓰기</button>' : "") + "</div>" +
      '<div class="row"><button id="iRep" class="danger">명단 전체 교체</button><button id="iNo" class="sub">취소</button></div>' +
      '<div class="hint">전체 교체: 현재 명단을 지우고 받은 명단으로 바꿉니다. 식수 기록은 그대로 유지됩니다.</div>');
    function apply(mode) {
      if (mode === "rep") A.state.employees = r.list.slice();
      else r.list.forEach(function (x) {
        var cur = A.empMap[x.id];
        if (!cur) A.state.employees.push(x);
        else if (mode === "over") A.state.employees[A.state.employees.indexOf(cur)] = x;
      });
      A.audit("명단 적용(" + mode + ") " + r.list.length + "명");
      A.rebuild(); A.save(true); A.closeSheet(); renderEmp(); A.toast("명단 적용 완료 (" + A.state.employees.length + "명)");
    }
    bind("iNew", function () { apply("new"); }); bind("iAll", function () { apply("over"); });
    bind("iRep", function () { if (confirm("현재 명단을 모두 지우고 교체할까요?")) apply("rep"); }); bind("iNo", A.closeSheet);
  }
  function importEmp() {
    fileInput(".xlsx,.csv,.txt,.tsv", function (f) {
      A.parseRosterFile(f).then(function (r) {
        if (!r.list.length) { A.toast("가져올 인원이 없습니다. 양식(ID 열)을 확인하세요.", 4000); return; }
        importSheet(r);
      }).catch(function (e) { A.toast("파일을 읽지 못했습니다: " + (e && e.message ? e.message : e), 5000); });
    });
  }

  /* ===== 명단 전송 (QR 여러 장을 번갈아 보여주고, 상대 기기가 카메라로 받음) ===== */
  var sendTimer = null, rcvStop = null, _close = A.closeSheet;
  A.closeSheet = function () {
    if (sendTimer) { clearInterval(sendTimer); sendTimer = null; }
    if (rcvStop) { rcvStop(); rcvStop = null; }
    _close();
  };
  function b64enc(bytes) { var s = ""; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function b64dec(str) { var s = atob(str), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function crc(str) { var h = 5381; for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0; return h.toString(36); }
  function pack(list) {
    var text = JSON.stringify(list.map(function (e) { return [e.id, e.dept, e.rank, e.name, e.ext]; }));
    if (window.CompressionStream) {
      return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()
        .then(function (b) { return "z" + b64enc(new Uint8Array(b)); });
    }
    return Promise.resolve("p" + b64enc(new TextEncoder().encode(text)));
  }
  function unpack(str) {
    var kind = str.charAt(0), bytes = b64dec(str.slice(1));
    if (kind === "p") return Promise.resolve(new TextDecoder().decode(bytes));
    if (kind === "z" && window.DecompressionStream) {
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    return Promise.reject(new Error("이 기기는 압축 해제를 지원하지 않습니다."));
  }
  var CH = 450;
  function sendRoster() {
    var list = A.sortedEmployees();
    if (!list.length) { A.toast("보낼 명단이 없습니다."); return; }
    pack(list).then(function (data) {
      A.audit("명단 보내기 " + list.length + "명");
      var sid = Math.random().toString(36).slice(2, 7), total = Math.ceil(data.length / CH), c = crc(data), frames = [];
      for (var i = 0; i < total; i++) frames.push("MQ1|" + sid + "|" + i + "|" + total + "|" + c + "|" + data.slice(i * CH, (i + 1) * CH));
      A.sheet("<h3>명단 보내기</h3><div class='hint' style='font-size:15px'>받는 기기에서 [명단 받기(QR)]를 누르고, 이 화면의 QR을 카메라로 비추세요. QR이 자동으로 바뀌며, 모두 받으면 끝납니다.<br>" +
        "인원 " + list.length + "명 · QR " + total + "장 (화면 밝기를 높이고 서로 20~30cm 거리로)</div><div id='sndBox'></div><div id='sndInfo' class='hint' style='text-align:center;font-size:16px'></div>" +
        '<div class="row"><button id="sndNo" class="sub">닫기</button></div>');
      bind("sndNo", A.closeSheet);
      var idx = 0;
      function draw() {
        var cv = A.makeQrCanvas(frames[idx], 720); cv.style.width = "100%"; cv.style.maxWidth = "420px"; cv.style.imageRendering = "pixelated";
        $("sndBox").innerHTML = ""; $("sndBox").appendChild(cv);
        $("sndInfo").textContent = (idx + 1) + " / " + total; idx = (idx + 1) % total;
      }
      draw(); if (total > 1) sendTimer = setInterval(draw, 1200);
    });
  }
  function recvRoster() {
    A.sheet("<h3>명단 받기</h3><div class='hint' style='font-size:15px'>보내는 기기의 [명단 보내기(QR)] 화면을 카메라로 비추세요.</div>" +
      '<video id="rcvV" playsinline muted style="width:100%;border-radius:12px;background:#000;aspect-ratio:1/1;object-fit:cover"></video>' +
      "<div id='rcvInfo' class='hint' style='text-align:center;font-size:17px'>카메라를 켜는 중...</div>" +
      '<div class="row"><button id="rcvNo" class="sub">닫기</button></div>');
    bind("rcvNo", A.closeSheet);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("rcvInfo").textContent = "카메라를 사용할 수 없습니다."; return; }
    var stream = null, alive = true, got = {}, cur = null, v = $("rcvV"), cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true }), done = false;
    rcvStop = function () { alive = false; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); };
    function finish(sid) {
      var m = got[sid], parts = [];
      for (var i = 0; i < m.total; i++) parts.push(m.p[i]);
      var data = parts.join("");
      if (crc(data) !== m.crc) { $("rcvInfo").innerHTML = '<span class="red">데이터 검증 실패. 다시 시도하세요.</span>'; delete got[sid]; cur = null; return; }
      done = true;
      unpack(data).then(function (text) {
        var rows = JSON.parse(text), out = [], seen = {}, skipped = 0;
        rows.forEach(function (r) { var id = A.normId(r[0]); if (!id || seen[id]) { skipped++; return; } seen[id] = 1; out.push({ id: id, dept: String(r[1] || ""), rank: String(r[2] || ""), name: String(r[3] || ""), ext: String(r[4] || "") }); });
        rcvStop(); rcvStop = null;
        try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {}
        importSheet({ list: out, skipped: skipped }, "명단 받기 완료");
      }).catch(function (e) { done = false; $("rcvInfo").innerHTML = '<span class="red">해석 실패: ' + esc(e && e.message ? e.message : e) + "</span>"; delete got[sid]; cur = null; });
    }
    function tick() {
      if (!alive || done) return;
      if (v.readyState >= 2 && v.videoWidth) {
        var s = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight)); cv.width = Math.round(v.videoWidth * s); cv.height = Math.round(v.videoHeight * s);
        cx.drawImage(v, 0, 0, cv.width, cv.height);
        try {
          var d = cx.getImageData(0, 0, cv.width, cv.height), c = jsQR(d.data, d.width, d.height, { inversionAttempts: "dontInvert" });
          if (c && c.data && c.data.indexOf("MQ1|") === 0) {
            var h = c.data.split("|"), sid = h[1], i = parseInt(h[2], 10), n = parseInt(h[3], 10), body = h.slice(5).join("|");
            if (sid && n > 0 && i >= 0 && i < n) {
              if (cur && cur !== sid) { got = {}; }   // 다른 전송이 시작되면 이전 수신분 버림
              cur = sid; var m = got[sid] || (got[sid] = { total: n, crc: h[4], p: {}, cnt: 0 });
              if (m.p[i] === undefined) {
                m.p[i] = body; m.cnt++;
                try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) {}
                $("rcvInfo").textContent = "수신 중 " + m.cnt + " / " + m.total;
                if (m.cnt === m.total) finish(sid);
              }
            }
          }
        } catch (e) {}
      }
      setTimeout(tick, 100);
    }
    navigator.mediaDevices.getUserMedia(A.videoConstraints(true)).then(function (st) {
      if (!alive) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = st; v.srcObject = st; return v.play().then(function () { $("rcvInfo").textContent = "QR을 비춰 주세요"; tick(); });
    }).catch(function (e) { $("rcvInfo").innerHTML = '<span class="red">카메라를 켜지 못했습니다: ' + esc(e && e.message ? e.message : e) + "</span>"; });
  }

  /* ================= QR ================= */
  A.makeQrCanvas = function (id, size) {
    var qr = qrcode(0, "M"); qr.addData(id, /^\d+$/.test(id) ? "Numeric" : "Byte"); qr.make();
    var n = qr.getModuleCount(), quiet = 4, scale = Math.max(1, Math.floor(size / (n + quiet * 2)));
    var px = (n + quiet * 2) * scale, c = document.createElement("canvas"); c.width = c.height = px;
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, px, px); g.fillStyle = "#000";
    for (var r = 0; r < n; r++) for (var q = 0; q < n; q++) if (qr.isDark(r, q)) g.fillRect((q + quiet) * scale, (r + quiet) * scale, scale, scale);
    return c;
  };
  function fitText(g, text, maxW, size, weight) {
    while (size > 16) { g.font = weight + " " + size + 'px "Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",sans-serif'; if (g.measureText(text).width <= maxW) break; size -= 2; }
  }
  A.drawCard = function (e) {
    var F = '"Malgun Gothic","Noto Sans KR","Noto Sans CJK KR",sans-serif';
    var c = document.createElement("canvas"); c.width = 1080; c.height = 1920;      // 휴대폰 세로 화면 비율(9:16)
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#0b5cad"; g.lineWidth = 10; g.strokeRect(20, 20, c.width - 40, c.height - 40);
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = "#0b5cad"; fitText(g, "기상\u00B7지진장비 인증센터", 900, 76, "bold"); g.fillText("기상\u00B7지진장비 인증센터", 540, 250);
    fitText(g, "식수 체크 QR code", 900, 64, "bold"); g.fillText("식수 체크 QR code", 540, 360);
    var qrc = A.makeQrCanvas(e.id, 860); g.imageSmoothingEnabled = false; g.drawImage(qrc, Math.round((c.width - qrc.width) / 2), 470);
    var qy = 470 + qrc.height;
    g.fillStyle = "#333"; fitText(g, e.dept || "", 900, 60, "normal"); g.fillText(e.dept || "", 540, qy + 190);
    var nm = ((e.rank ? e.rank + " " : "") + (e.name || "")).trim();                // ID는 카드에 표시하지 않음
    g.fillStyle = "#000"; fitText(g, nm, 900, 110, "bold"); g.fillText(nm, 540, qy + 360);
    return c;
  };
  function canvasFile(c, name) {
    return new Promise(function (res) { c.toBlob(function (b) { res(new File([b], name, { type: "image/png" })); }, "image/png"); });
  }
  function safeName(e) { return (e.id + "_" + (e.name || "")).replace(/[^\w가-힣\-]/g, "") || e.id; }
  function renderQr() {
    var list = A.sortedEmployees();
    panel('<div class="hint">QR 카드를 만들 사람을 선택하세요. QR에는 ID(번호)만 들어 있습니다.</div>' +
      '<div class="row"><button id="qAll" class="sub small">전체 선택/해제</button><button id="qPrint" class="small">A4 인쇄</button></div>' +
      '<div class="row"><button id="qShare" class="small">PNG 공유</button><button id="qSave" class="sub small">PNG 저장</button></div>' +
      '<div class="list">' + (list.length ? list.map(function (e) {
        return '<div class="item" data-id="' + esc(e.id) + '"><input type="checkbox" ' + (selected[e.id] ? "checked" : "") + '><span class="main">' +
          esc((e.rank ? e.rank + " " : "") + (e.name || e.id)) + '<div class="sub">' + esc(e.dept + " · ID " + e.id) + '</div></span><button class="small sub" data-v="1" style="flex:0 0 auto">보기</button></div>';
      }).join("") : '<div class="empty">먼저 [인원]에서 등록하세요.</div>') + "</div>");
    document.querySelectorAll("#panel .item").forEach(function (el) {
      var id = el.getAttribute("data-id");
      el.querySelector("input").onchange = function () { selected[id] = this.checked; };
      el.querySelector("[data-v]").onclick = function () {
        var c = A.drawCard(A.empMap[id]); A.sheet("<h3>QR 카드 미리보기</h3>"); $("sheet").appendChild(c);
        var b = document.createElement("div"); b.className = "row"; b.innerHTML = '<button id="pvS">공유</button><button id="pvX" class="sub">닫기</button>';
        $("sheet").appendChild(b); bind("pvX", A.closeSheet);
        bind("pvS", function () { canvasFile(c, "mealapp_qr_" + safeName(A.empMap[id]) + ".png").then(function (f) { A.deliver(f, "share"); }); });
      };
    });
    bind("qAll", function () {
      var all = list.every(function (e) { return selected[e.id]; });
      list.forEach(function (e) { selected[e.id] = !all; }); renderQr();
    });
    function chosen() {
      var r = list.filter(function (e) { return selected[e.id]; });
      if (!r.length) A.toast("선택된 사람이 없습니다.");
      return r;
    }
    bind("qPrint", function () {
      var r = chosen(); if (!r.length) return;
      var html = "";
      for (var i = 0; i < r.length; i += 6) {
        html += '<div class="page">' + r.slice(i, i + 6).map(function (e) { return '<img src="' + A.drawCard(e).toDataURL("image/png") + '">'; }).join("") + "</div>";
      }
      $("printArea").innerHTML = html;
      var imgs = $("printArea").querySelectorAll("img"), left = imgs.length;
      function go() { window.print(); }
      imgs.forEach(function (im) { if (im.complete) { if (--left === 0) go(); } else im.onload = function () { if (--left === 0) go(); }; });
    });
    function files(r) { return Promise.all(r.map(function (e) { return canvasFile(A.drawCard(e), "mealapp_qr_" + safeName(e) + ".png"); })); }
    bind("qShare", function () {
      var r = chosen(); if (!r.length) return;
      files(r).then(function (fs) { return A.shareFiles(fs, "식수 QR"); });
    });
    bind("qSave", function () {
      var r = chosen(); if (!r.length) return;
      files(r).then(function (fs) { fs.forEach(function (f, i) { setTimeout(function () { A.download(f); }, i * 400); }); });
    });
  }

  /* ================= 식수현황 ================= */
  function renderMeal() {
    var agg = A.aggregate(curY, curM), nd = new Date(curY, curM, 0).getDate(), hol = A.holidays(curY);
    var per = {}, tot = 0, byDay = {};
    Object.keys(agg.counts).forEach(function (k) { var p = k.split("|"); per[p[0]] = 1; byDay[p[1]] = (byDay[p[1]] || 0) + agg.counts[k]; tot += agg.counts[k]; });
    var out = agg.log.filter(function (x) { return x.status !== "식수"; }).length;
    var rows = "";
    for (var d = 1; d <= nd; d++) {
      var dt = new Date(curY, curM - 1, d), key = curY + "-" + pad(curM) + "-" + pad(d), h = hol[key], wd = dt.getDay();
      rows += '<div class="dayrow ' + (h || wd === 0 ? "hol" : wd === 6 ? "sat" : "") + '" data-d="' + d + '"><span class="d">' + d + "일(" + WEEK[wd] + ")</span><span class=\"n\">" +
        (byDay[d] ? "<b>" + byDay[d] + "</b>" : "-") + (h ? ' <span class="badge r">' + esc(h) + "</span>" : "") + "</span><span>›</span></div>";
    }
    panel('<div class="mnav"><button id="mPrev">◀</button><div class="t">' + curY + "년 " + curM + '월</div><button id="mNext">▶</button></div>' +
      '<div class="cards"><div class="card"><div class="k">월 식수 합계</div><div class="v">' + tot + '</div></div><div class="card"><div class="k">식사한 인원</div><div class="v">' + Object.keys(per).length + "</div></div></div>" +
      '<div class="hint">중복·시간외 기록 ' + out + "건 (미집계) · 날짜를 누르면 상세/수정</div>" +
      '<div class="row"><button id="mShare">엑셀 공유</button><button id="mSave" class="sub">엑셀 저장</button></div><div class="list">' + rows + "</div>");
    bind("mPrev", function () { curM--; if (curM < 1) { curM = 12; curY--; } renderMeal(); });
    bind("mNext", function () { curM++; if (curM > 12) { curM = 1; curY++; } renderMeal(); });
    bind("mShare", function () { A.audit("엑셀 공유 " + ym(curY, curM)); A.exportMonth(curY, curM, "share").then(function (ok) { if (ok) A.toast("엑셀을 보냈습니다."); }).catch(fail); });
    bind("mSave", function () { A.audit("엑셀 저장 " + ym(curY, curM)); A.exportMonth(curY, curM, "download").then(function () { A.toast("다운로드 폴더에 저장했습니다."); }).catch(fail); });
    document.querySelectorAll(".dayrow").forEach(function (el) { el.onclick = function () { dayDetail(+el.getAttribute("data-d")); }; });
  }
  function fail(e) { A.toast("엑셀 생성 실패: " + (e && e.message ? e.message : e), 5000); }
  function dayDetail(d) {
    var pre = curY + "-" + pad(curM) + "-" + pad(d), agg = A.aggregate(curY, curM);
    var items = agg.log.filter(function (x) { return x.r.t.indexOf(pre) === 0; });
    var opts = A.sortedEmployees().map(function (e) { return '<option value="' + esc(e.id) + '">' + esc((e.dept ? e.dept + " " : "") + (e.rank || "") + " " + (e.name || e.id)) + "</option>"; }).join("");
    A.sheet("<h3>" + curM + "월 " + d + "일 기록</h3><div class='list'>" + (items.length ? items.map(function (x) {
      var e = A.empMap[x.r.id];
      return '<div class="item"><span class="t">' + x.r.t.slice(11, 16) + '</span><span class="main">' + esc(e ? A.who(x.r.id) : "미등록 " + x.r.id) +
        '<div class="sub">' + x.status + (x.r.m ? " · 수기" : "") + '</div></span><button class="x" data-s="' + x.r.seq + '">✕</button></div>';
    }).join("") : '<div class="empty">기록이 없습니다.</div>') + "</div>" +
      '<h3 style="margin-top:16px">수기 추가</h3><div class="field"><label>사람</label><select id="aWho">' + opts + '</select></div>' +
      '<div class="field"><label>시간</label><input id="aTime" type="time" value="12:00"></div>' +
      '<div class="row"><button id="aOk">추가</button><button id="aNo" class="sub">닫기</button></div>');
    bind("aNo", function () { A.closeSheet(); renderMeal(); });
    document.querySelectorAll("#sheet .x").forEach(function (b) {
      b.onclick = function () {
        var s = +b.getAttribute("data-s"), i = A.state.records.findIndex(function (r) { return r.seq === s; });
        if (i >= 0 && confirm("이 기록을 삭제할까요?")) { A.audit("식수 기록 삭제 " + A.state.records[i].id + " " + A.state.records[i].t); A.state.records.splice(i, 1); A.save(true); dayDetail(d); }
      };
    });
    bind("aOk", function () {
      var who = $("aWho").value, t = $("aTime").value;
      if (!who || !/^\d{2}:\d{2}$/.test(t)) { A.toast("사람과 시간을 선택하세요."); return; }
      A.addRecord(who, pre + " " + t + ":00", true); A.audit("식수 수기 추가 " + who + " " + pre + " " + t); A.save(true); dayDetail(d);
    });
  }

  /* ================= 설정 ================= */
  function renderSet() {
    var S = A.state.settings, sy = A.state.sync, hy = A.holidays(curY), keys = Object.keys(hy).sort();
    var off = Math.round((sy.offsetMs || 0) / 1000);
    panel('<h3>중식 시간 / 중복 처리</h3>' +
      '<div class="row"><input id="sStart" type="time" value="' + S.start + '"><span>~</span><input id="sEnd" type="time" value="' + S.end + '"></div>' +
      '<div class="radio"><input type="radio" name="rep" id="rep0" ' + (S.repeatSec ? "" : "checked") + '><label for="rep0">하루 1식 (같은 날 여러 번 찍어도 1회)</label></div>' +
      '<div class="radio"><input type="radio" name="rep" id="rep1" ' + (S.repeatSec ? "checked" : "") + '><label for="rep1">QR 연속 인식 시</label><input id="sRep" type="number" min="1" value="' + (S.repeatSec || 4) + '"><span>초 후 인식 가능 (추가 1식, 엑셀에 숫자로 표시)</span></div>' +
      '<div class="radio"><input type="checkbox" id="sUn" ' + (S.includeUnreg ? "checked" : "") + '><label for="sUn">미등록 ID를 엑셀에 포함</label></div>' +
      '<div class="field"><label>인식 소리</label><select id="sSnd"><option value="both">효과음(띵/땡) + 음성</option><option value="chime">효과음만 (띵/땡)</option><option value="voice">음성만</option><option value="off">무음</option></select></div>' +
      '<div class="field"><label>음성 (한국어)</label><select id="sVoice"></select></div><div class="radio"><input type="checkbox" id="sAllV"><label for="sAllV">모든 언어의 음성 표시 (한국어가 안 보일 때)</label></div><div id="sVoiceHint" class="hint"></div>' +
      '<div class="field"><label>들어볼 안내</label><select id="sTestSel"><option value="ok|식사 맛있게 드세요">성공: 식사 맛있게 드세요</option><option value="fail|인식에 실패하였습니다">실패: 인식에 실패하였습니다</option><option value="fail|이미 확인되었습니다">중복: 이미 확인되었습니다</option><option value="fail|중식 시간이 아닙니다">시간외: 중식 시간이 아닙니다</option><option value="fail|등록되지 않은 인원 입니다">미등록: 등록되지 않은 인원 입니다</option></select></div>' +
      '<div class="row"><button id="sTest" class="sub">소리 들어보기</button><button id="sSave">저장</button></div>' +
      '<div class="row"><button id="sVoiceList" class="sub small">음성 목록 보기</button></div>' +
      '<h3>시간 동기화 / 공휴일 (인터넷 연결 시)</h3>' +
      '<div class="hint">현재 보정값 ' + (off >= 0 ? "+" : "") + off + "초 · 마지막 동기화 " + (sy.last || "없음") + "<br>※ 앱은 폰 시계를 바꾸지 못하고, 앱 안에서 쓰는 시간만 보정합니다.</div>" +
      '<div class="row"><button id="sSync" class="sub">시간 동기화</button><button id="sHol" class="sub">' + curY + '년 공휴일 받기</button></div>' +
      '<div class="hint"><b>공휴일 수동 입력</b> (임시공휴일 등): 날짜를 선택하고 이름을 입력한 뒤 [추가]를 누르세요.</div>' +
      '<div class="row"><label class="lbl" for="hDate">날짜</label><input id="hDate" type="date" value="' + A.stamp(A.now()).slice(0, 10) + '"></div>' +
      '<div class="row"><label class="lbl" for="hName">이름</label><input id="hName" type="text" placeholder="예: 임시공휴일"><button id="hAdd" class="small" style="flex:0 0 64px">추가</button></div>' +
      '<div class="hint">공휴일 ' + curY + "년: " + (A.state.holidays.years[curY] || "내장표(자동 생성, 임시공휴일은 직접 확인 필요)") + "</div>" +
      '<div class="list">' + keys.map(function (k) { return '<div class="item"><span class="t" style="width:70px">' + k.slice(5) + '</span><span class="main">' + esc(hy[k]) + '</span><button class="x" data-h="' + k + '">✕</button></div>'; }).join("") + "</div>");
    $("sSnd").value = S.sound || "both";
    function fillVoices() {
      var sel = $("sVoice"); if (!sel) return;
      var all = A.allVoices(), ko = A.koVoices(), showAll = $("sAllV") && $("sAllV").checked, list = showAll ? all : ko, cur = sel.value || S.voice || "";
      sel.innerHTML = '<option value="">자동 (한국어 음성)</option>' + list.map(function (v) { return '<option value="' + esc(v.name) + '">' + esc(v.name + " (" + v.lang + ")") + "</option>"; }).join("");
      sel.value = cur; if (sel.value !== cur) sel.value = "";
      $("sVoiceHint").innerHTML = !window.speechSynthesis ? '<span class="red">이 브라우저는 음성 읽기를 지원하지 않아 효과음만 납니다.</span>'
        : !all.length ? '<span class="red">음성 목록을 불러오지 못했습니다.</span> 폰에 음성(TTS) 엔진이 없거나 아직 준비 중일 수 있습니다. [소리 들어보기]로 재생을 시도해 보세요.'
        : ko.length ? "전체 음성 " + all.length + "개 중 한국어 " + ko.length + "개. 마음에 드는 음성을 고르고 [소리 들어보기]로 확인하세요."
        : '<span class="red">한국어 음성을 찾지 못해 음성은 나오지 않고 효과음만 납니다.</span> (전체 ' + all.length + '개) [음성 목록 보기]에서 한국어 음성이 있는지 확인하고, 있으면 "모든 언어의 음성 표시"를 켜서 직접 고르세요.<br>설치: 안드로이드 설정 → 일반(또는 접근성) → 텍스트 음성 변환(TTS) 출력 → 음성 엔진의 설정 → 음성 데이터 설치 → 한국어. 설치 후 앱을 다시 여세요.';
    }
    fillVoices();
    if (window.speechSynthesis) { try { speechSynthesis.onvoiceschanged = fillVoices; } catch (e) {} }
    $("sAllV").onchange = fillVoices;
    bind("sVoiceList", function () {
      var all = A.allVoices();
      A.sheet("<h3>음성 목록</h3><div class='hint'>음성 읽기 지원: " + (window.speechSynthesis ? "예" : "아니오") + " · 전체 " + all.length + "개 · 한국어 " + A.koVoices().length + "개</div><div class='list'>" +
        (all.length ? all.map(function (v) { return '<div class="item"><span class="main" style="font-weight:400;font-size:14px"><b>' + esc(v.name) + "</b><div class='sub'>" + esc(v.lang) + " · " + (v.localService ? "기기 내장" : "온라인") + "</div></span></div>"; }).join("") : '<div class="empty">음성이 없습니다.</div>') +
        '</div><div class="row"><button id="vlX" class="sub">닫기</button></div>');
      bind("vlX", A.closeSheet);
    });
    bind("sTest", function () {
      var t = $("sTestSel").value.split("|");
      A.previewSound(t[1], t[0], $("sSnd").value, $("sVoice").value);
      if ($("sSnd").value === "off") A.toast("인식 소리가 '무음'으로 되어 있습니다.");
      else if (($("sSnd").value === "both" || $("sSnd").value === "voice") && !$("sVoice").value && A.allVoices().length && !A.koVoices().length) A.toast("한국어 음성이 없어 효과음만 재생합니다.", 3500);
    });
    bind("sSave", function () {
      var s = $("sStart").value, e = $("sEnd").value, rep = $("rep1").checked ? parseInt($("sRep").value, 10) : 0;
      if (A.hhmm(s) === null || A.hhmm(e) === null || A.hhmm(s) > A.hhmm(e)) { A.toast("시간을 확인하세요."); return; }
      if ($("rep1").checked && !(rep > 0)) { A.toast("초 값을 확인하세요."); return; }
      S.start = s; S.end = e; S.repeatSec = rep; S.includeUnreg = $("sUn").checked; S.sound = $("sSnd").value; S.voice = $("sVoice").value; A.audit("설정 변경"); A.save(true); A.toast("저장되었습니다.");
    });
    bind("sSync", function () {
      A.toast("서버 시각 확인 중...");
      A.syncTime().then(function (o) { A.toast("동기화 완료 (보정 " + Math.round(o / 1000) + "초)"); renderSet(); })
        .catch(function (e) { A.toast("실패: 인터넷 연결을 확인하세요. " + (e && e.message ? e.message : ""), 5000); });
    });
    bind("sHol", function () {
      A.toast("공휴일 조회 중...");
      A.fetchHolidays(curY).then(function (n) { A.toast(n + "개 공휴일 갱신"); renderSet(); })
        .catch(function (e) { A.toast("실패(내장표 계속 사용): " + (e && e.message ? e.message : ""), 5000); });
    });
    bind("hAdd", function () {
      var d = $("hDate").value, n = $("hName").value.trim() || "공휴일";
      if (!d) { A.toast("날짜를 선택하세요."); return; }
      A.state.holidays.manual[d] = n; delete A.state.holidays.removed[d]; A.save(true); renderSet();
    });
    document.querySelectorAll("#panel .x[data-h]").forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute("data-h"); delete A.state.holidays.manual[k]; A.state.holidays.removed[k] = 1; A.save(true); renderSet();
      };
    });
  }

  /* ================= 비밀번호 입력 / 변경 ================= */
  function askPw(msg, cb) {
    A.sheet("<h3>비밀번호 확인</h3><div class='hint' style='font-size:15px'>" + esc(msg) + '</div><input id="apPw" type="password" autocomplete="off" placeholder="비밀번호">' +
      '<div class="row"><button id="apOk">확인</button><button id="apNo" class="sub">취소</button></div><div id="apErr" class="hint red"></div>');
    bind("apNo", A.closeSheet);
    function go() { var v = $("apPw").value; if (!v) return; cb(v, function (m) { $("apErr").textContent = m; }); }
    bind("apOk", go); $("apPw").addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
    setTimeout(function () { var e = $("apPw"); if (e) e.focus(); }, 100);
  }
  function changeMyPw() {
    var sup = isSuper(), min = sup ? 6 : 4;
    A.sheet("<h3>내 비밀번호 변경</h3>" +
      '<div class="field"><label>현재 비밀번호</label><input id="cpOld" type="password" autocomplete="off"></div>' +
      '<div class="field"><label>새 비밀번호 (' + min + '자 이상)</label><input id="cpNew" type="password" autocomplete="off"></div>' +
      '<div class="field"><label>새 비밀번호 확인</label><input id="cpNew2" type="password" autocomplete="off"></div>' +
      '<div class="row"><button id="cpOk">변경</button><button id="cpNo" class="sub">취소</button></div><div id="cpErr" class="hint red"></div>');
    bind("cpNo", A.closeSheet);
    bind("cpOk", function () {
      var o = $("cpOld").value, n = $("cpNew").value, e = $("cpErr");
      if (n.length < min) { e.textContent = min + "자 이상 입력하세요."; return; }
      if (n !== $("cpNew2").value) { e.textContent = "새 비밀번호 확인이 일치하지 않습니다."; return; }
      var acc = sup ? null : A.state.auth.admins.filter(function (a) { return a.id === A.session.id; })[0];
      chkCred(sup ? A.state.auth.super : acc, o).then(function (ok) {
        if (!ok) { e.textContent = "현재 비밀번호가 맞지 않습니다."; return; }
        return mkCred(n).then(function (c) {
          if (sup) A.state.auth.super = c; else { acc.salt = c.salt; acc.hash = c.hash; }
          A.audit("비밀번호 변경"); A.save(true); A.closeSheet(); A.toast("비밀번호가 변경되었습니다." + (sup ? " (이전 백업 파일은 이전 비밀번호로 열립니다)" : ""), 4500);
        });
      });
    });
  }

  /* ================= 계정 관리 / 백업 (최고 관리자) ================= */
  function renderAcct() {
    var ver = '<h3>앱 버전</h3><div class="hint">v' + A.VERSION + "\u00a0\u00a0\u00b7\u00a0\u00a0업데이트 " + A.UPDATED + "<br>만든이: 박지환 / 기상·지진장비 인증센터 지진검인증실</div>";
    var mine = '<h3>내 계정</h3><div class="hint">로그인: ' + esc(A.session ? (isSuper() ? "최고 관리자" : A.session.label + " (" + A.session.id + ")") : "") + '</div>' +
      '<div class="row"><button id="pChg" class="sub small">내 비밀번호 변경</button><button id="pOut" class="sub small">로그아웃</button></div>';
    function bindMine() { bind("pChg", changeMyPw); bind("pOut", function () { A.audit("로그아웃"); logout("로그아웃되었습니다."); }); }
    if (!isSuper()) { panel(mine + ver); bindMine(); return; }
    var ad = A.state.auth.admins, lg = A.state.log.slice(-60).reverse();
    panel('<h3>관리자 계정 (' + ad.length + '명)</h3><div class="list">' + (ad.length ? ad.map(function (a) {
      return '<div class="item tap" data-a="' + esc(a.id) + '"><span class="main">' + esc(a.name || a.id) + '<div class="sub">아이디 ' + esc(a.id) + "</div></span></div>";
    }).join("") : '<div class="empty">등록된 관리자가 없습니다.</div>') + "</div>" +
      '<div class="row"><button id="aAdd">+ 관리자 추가</button></div>' +
      mine +
      '<h3>전체 내보내기 / 가져오기</h3><div class="hint">인원·식수 기록·설정·계정 전체를 파일 하나로 옮깁니다. 파일은 최고 관리자 비밀번호로 암호화됩니다. (새 기기에서는 처음 화면의 [백업 파일에서 복원] 사용)</div>' +
      '<div class="row"><button id="bSave" class="small">전체 내보내기</button><button id="bRes" class="danger small">백업에서 복원</button></div>' +
      '<div class="hint">마지막 백업: ' + (A.state.lastBackup || "없음") + '</div>' +
      '<h3>전체 초기화</h3><div class="hint">이 기기에 저장된 인원·식수 기록·설정·관리자 계정·작업 기록을 모두 지우고 처음 상태로 되돌립니다. 복구할 수 없으니 먼저 [전체 내보내기]로 백업하세요.</div>' +
      '<div class="row"><button id="bReset" class="danger small">전체 초기화</button></div>' +
      ver +
      '<h3>작업 기록 (최근 60건)</h3><div class="list">' + (lg.length ? lg.map(function (x) {
        return '<div class="item"><span class="t" style="width:92px;font-size:12px">' + esc(x.t.slice(5, 16)) + '</span><span class="main" style="font-weight:400;font-size:13px"><b>' + esc(x.who) + "</b> " + esc(x.act) + "</span></div>";
      }).join("") : '<div class="empty">기록이 없습니다.</div>') + "</div>");
    document.querySelectorAll("#panel .item.tap").forEach(function (el) { el.onclick = function () { adminSheet(el.getAttribute("data-a")); }; });
    bind("aAdd", function () { adminSheet(null); });
    bindMine();
    bind("bSave", exportAll);
    bind("bRes", restoreFlow);
    bind("bReset", resetAll);
  }

  /* ===== 전체 초기화 ===== */
  function resetAll() {
    askPw("전체 초기화: 최고 관리자 비밀번호를 입력하세요. 이 기기의 모든 데이터가 삭제되며 복구할 수 없습니다.", function (pw, fail) {
      chkCred(A.state.auth.super, pw).then(function (ok) {
        if (!ok) { fail("비밀번호가 맞지 않습니다."); return; }
        if (!confirm("정말 모든 데이터(인원 " + A.state.employees.length + "명, 식수 기록 " + A.state.records.length + "건, 관리자 계정, 설정)를 지우고 처음 상태로 되돌릴까요?\n이 작업은 되돌릴 수 없습니다.")) return;
        A.closeSheet(); A.adminUnlocked = false; A.session = null;
        A.setState({}).then(function () {
          try { localStorage.removeItem("mealqr_state"); } catch (e) {}
          A.toast("전체 초기화되었습니다. 처음 상태입니다.", 4500); A.show("home");
        }).catch(function (e) { A.toast("초기화 실패: " + (e && e.message ? e.message : e), 5000); });
      });
    });
  }
  function adminSheet(id) {
    var a = id ? A.state.auth.admins.filter(function (x) { return x.id === id; })[0] : { id: "", name: "" };
    A.sheet("<h3>" + (id ? "관리자 수정" : "관리자 추가") + "</h3>" +
      '<div class="field"><label>아이디 (영문·숫자 3~20자)</label><input id="adId" type="text" autocapitalize="off" value="' + esc(a.id) + '"' + (id ? " readonly" : "") + "></div>" +
      '<div class="field"><label>이름</label><input id="adName" type="text" value="' + esc(a.name) + '"></div>' +
      '<div class="field"><label>' + (id ? "새 비밀번호 (바꿀 때만 입력, 4자 이상)" : "비밀번호 (4자 이상)") + '</label><input id="adPw" type="password" autocomplete="off"></div>' +
      '<div class="row"><button id="adOk">저장</button>' + (id ? '<button id="adDel" class="danger">삭제</button>' : "") + '<button id="adNo" class="sub">닫기</button></div><div id="adErr" class="hint red"></div>');
    bind("adNo", A.closeSheet);
    bind("adOk", function () {
      var nid = $("adId").value.trim().toLowerCase(), nm = $("adName").value.trim(), pw = $("adPw").value, e = $("adErr");
      if (!id) {
        if (!/^[a-z0-9]{3,20}$/.test(nid)) { e.textContent = "아이디는 영문·숫자 3~20자입니다."; return; }
        if (A.state.auth.admins.some(function (x) { return x.id === nid; })) { e.textContent = "이미 있는 아이디입니다."; return; }
        if (pw.length < 4) { e.textContent = "비밀번호는 4자 이상입니다."; return; }
      } else if (pw && pw.length < 4) { e.textContent = "비밀번호는 4자 이상입니다."; return; }
      (pw ? mkCred(pw) : Promise.resolve(null)).then(function (c) {
        if (!id) { A.state.auth.admins.push({ id: nid, name: nm, salt: c.salt, hash: c.hash }); A.audit("관리자 추가 " + nid); }
        else { a.name = nm; if (c) { a.salt = c.salt; a.hash = c.hash; } delete A.state.auth.lock[id]; A.audit("관리자 수정 " + id + (c ? " (비밀번호 초기화)" : "")); }
        A.save(true); A.closeSheet(); renderAcct();
      });
    });
    bind("adDel", function () {
      if (!confirm(id + " 관리자를 삭제할까요?")) return;
      A.state.auth.admins = A.state.auth.admins.filter(function (x) { return x.id !== id; }); A.audit("관리자 삭제 " + id); A.save(true); A.closeSheet(); renderAcct();
    });
  }
  function encryptJson(text, pw) {
    var salt = rndB64(16), iv = crypto.getRandomValues(new Uint8Array(12));
    return pbk(pw, salt).then(function (raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]); })
      .then(function (k) { return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(text)); })
      .then(function (ct) { return { app: "mealqr", v: 1, enc: 1, iter: ITER, salt: salt, iv: b64enc(iv), data: b64enc(new Uint8Array(ct)) }; });
  }
  function decryptJson(env, pw) {
    return pbk(pw, env.salt, env.iter).then(function (raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); })
      .then(function (k) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64dec(env.iv) }, k, b64dec(env.data)); })
      .then(function (pt) { return new TextDecoder().decode(pt); });
  }
  function exportAll() {
    askPw("최고 관리자 비밀번호를 입력하세요. 이 비밀번호로 백업 파일이 암호화됩니다.", function (pw, fail) {
      chkCred(A.state.auth.super, pw).then(function (ok) {
        if (!ok) { fail("비밀번호가 맞지 않습니다."); return; }
        A.state.lastBackup = A.stamp(A.now()); A.audit("전체 내보내기");
        return encryptJson(JSON.stringify(A.state), pw).then(function (env) {
          var name = "mealapp_backup_" + A.stamp(A.now()).replace(/[-: ]/g, "").slice(2, 12) + ".json";
          A.closeSheet(); A.save(true);
          return A.deliver(new File([JSON.stringify(env)], name, { type: "application/json" }), "share").then(function () { renderAcct(); });
        });
      }).catch(function (e) { fail("실패: " + (e && e.message ? e.message : e)); });
    });
  }
  function restoreFlow() {
    fileInput(".json,application/json", function (f) {
      f.text().then(function (t) {
        var v = JSON.parse(t);
        function apply(st) {
          if (!st || !Array.isArray(st.employees) || !Array.isArray(st.records)) throw new Error("백업 파일 형식이 아닙니다.");
          if (!confirm("현재 데이터를 모두 지우고 백업(인원 " + st.employees.length + "명, 기록 " + st.records.length + "건)으로 복원할까요?")) return;
          st.sync = { offsetMs: 0, last: null, lastHol: st.sync ? st.sync.lastHol : null };   // 새 기기의 시계 기준으로 다시 동기화 필요
          A.closeSheet(); A.adminUnlocked = false; A.session = null;
          return A.setState(st).then(function () {
            A.state.log.push({ t: A.stamp(A.now()), who: "-", act: "백업 복원" }); A.save(true);
            A.toast("복원되었습니다. 백업 당시의 계정으로 로그인하세요. (시간 동기화를 다시 해 주세요)", 5000); A.show("home");
          });
        }
        if (v && v.enc) {
          askPw("백업 파일을 만들 때의 최고 관리자 비밀번호를 입력하세요.", function (pw, fail) {
            decryptJson(v, pw).then(function (text) { return apply(JSON.parse(text)); })
              .catch(function () { fail("비밀번호가 틀리거나 파일이 손상되었습니다."); });
          });
        } else apply(v);
      }).catch(function (e) { A.toast("복원 실패: " + (e && e.message ? e.message : e), 5000); });
    });
  }
})();
