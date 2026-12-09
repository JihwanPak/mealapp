/*
 * 만든이
 * 박지환 / 기상·지진장비 인증센터 지진검인증실
 */
/* 식수 체크 - 엑셀 생성/가져오기/내보내기 (ExcelJS) */
(function () {
  "use strict";
  var A = window.A, pad = A.pad;
  var XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  var FN = "맑은 고딕", WEEK = ["일", "월", "화", "수", "목", "금", "토"];

  function colL(n) { var s = ""; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function fill(rgb) { return { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + rgb } }; }
  var thin = { style: "thin", color: { argb: "FF808080" } };
  var BORDER = { top: thin, left: thin, bottom: thin, right: thin };
  var CENTER = { horizontal: "center", vertical: "middle", wrapText: true };
  var LEFT = { horizontal: "left", vertical: "middle" };
  function font(o) { return Object.assign({ name: FN, size: 10 }, o || {}); }
  var F_HEAD = font({ bold: true }), F_NORM = font(), F_RED = font({ bold: true, color: { argb: "FFC00000" } }),
      F_BLUE = font({ bold: true, color: { argb: "FF0050C0" } });
  var FILL_HEAD = fill("D9E1F2"), FILL_RED = fill("FCE4E4"), FILL_BLUE = fill("E4ECFC"), FILL_TOTAL = fill("FFF2CC"),
      FILL_EMPTY = fill("F2F2F2"), FILL_UNREG = fill("FBE5D6");

  function put(ws, r, c, v, o) {
    var cell = ws.getCell(r, c);
    if (v !== undefined && v !== null) cell.value = v;
    if (o) {
      if (o.font) cell.font = o.font;
      if (o.fill) cell.fill = o.fill;
      if (o.border) cell.border = o.border;
      if (o.align) cell.alignment = o.align;
      if (o.fmt) cell.numFmt = o.fmt;
    }
    return cell;
  }

  /* ===== 월 식수 엑셀 (캡처와 같은 양식) ===== */
  A.buildMonthWorkbook = function (year, month) {
    var S = A.state.settings, nd = new Date(year, month, 0).getDate();
    var agg = A.aggregate(year, month), counts = agg.counts, log = agg.log;
    var countMode = (S.repeatSec || 0) > 0, hol = A.holidays(year);
    var unit = countMode ? "식" : "명";

    /* 대상 인원: 등록 인원(내선번호 순) + 미등록 ID */
    var persons = A.sortedEmployees().map(function (e) { return { id: e.id, dept: e.dept || "", rank: e.rank || "", name: e.name || "", unreg: false }; });
    var unknown = [];
    Object.keys(counts).forEach(function (k) { var id = k.split("|")[0]; if (!A.empMap[id] && unknown.indexOf(id) < 0) unknown.push(id); });
    unknown.sort(function (a, b) { return A.cmpArr(A.idKey(a), A.idKey(b)); });
    if (S.includeUnreg) unknown.forEach(function (id) { persons.push({ id: id, dept: "(미등록)", rank: "", name: "ID " + id, unreg: true }); });

    function dayKind(d) {
      var dt = new Date(year, month - 1, d), key = year + "-" + pad(month) + "-" + pad(d);
      if (hol[key] || dt.getDay() === 0) return "red";
      if (dt.getDay() === 6) return "blue";
      return null;
    }
    function dFont(k, base) { return k === "red" ? F_RED : k === "blue" ? F_BLUE : (base || F_HEAD); }
    function dFill(k, base) { return k === "red" ? FILL_RED : k === "blue" ? FILL_BLUE : base; }
    function val(p, d) { var n = counts[p.id + "|" + d] || 0; return countMode ? n : (n ? 1 : 0); }

    var wb = new ExcelJS.Workbook();
    wb.creator = "식수 체크 " + A.VERSION;
    var ws1 = wb.addWorksheet("식수달력");
    var ws2 = wb.addWorksheet("개인별식수");
    var S2 = "'개인별식수'!";

    /* ---- 개인별 식수 ---- */
    var C0 = 4, CT = C0 + nd, HR1 = 2, HR2 = 3, R0 = 4;
    put(ws2, 1, 1, year + "년 " + month + "월 개인별 중식 식수 현황", { font: font({ size: 14, bold: true }) });
    ws2.mergeCells(1, 1, 1, Math.min(CT, 20));
    put(ws2, 1, Math.min(CT, 20) + 1, countMode ? "날짜 칸: 식수(숫자)" : "날짜 칸: ○ = 식사", { font: font({ size: 9, color: { argb: "FF606060" } }) });
    ["소속", "직급", "이름"].forEach(function (h, i) { put(ws2, HR1, i + 1, h); ws2.mergeCells(HR1, i + 1, HR2, i + 1); });
    for (var d = 1; d <= nd; d++) {
      var k = dayKind(d), c = C0 + d - 1;
      put(ws2, HR1, c, d); put(ws2, HR2, c, WEEK[new Date(year, month - 1, d).getDay()]);
      [HR1, HR2].forEach(function (r) { var cell = ws2.getCell(r, c); cell.font = dFont(k); cell.fill = dFill(k, FILL_HEAD); });
    }
    put(ws2, HR1, CT, "월 식수\n합계"); ws2.mergeCells(HR1, CT, HR2, CT);
    [HR1, HR2].forEach(function (r) {
      for (var c2 = 1; c2 <= CT; c2++) {
        var cell = ws2.getCell(r, c2); cell.border = BORDER; cell.alignment = CENTER;
        if (c2 < C0 || c2 >= CT) { cell.font = F_HEAD; cell.fill = FILL_HEAD; }
      }
    });

    var dayTot = []; for (var i = 0; i <= nd; i++) dayTot.push(0);
    var grand = 0, r = R0;
    persons.forEach(function (p) {
      [p.dept, p.rank, p.name].forEach(function (v, i) {
        put(ws2, r, i + 1, v, { font: F_NORM, border: BORDER, align: i === 0 ? LEFT : CENTER, fill: p.unreg ? FILL_UNREG : undefined });
      });
      var sum = 0;
      for (var d2 = 1; d2 <= nd; d2++) {
        var n = counts[p.id + "|" + d2] || 0, v = n ? (countMode ? n : "○") : null;
        put(ws2, r, C0 + d2 - 1, v, { font: F_NORM, border: BORDER, align: CENTER, fill: dFill(dayKind(d2)) });
        var add = n ? (countMode ? n : 1) : 0; sum += add; dayTot[d2] += add;
      }
      var rng = colL(C0) + r + ":" + colL(CT - 1) + r;
      put(ws2, r, CT, { formula: countMode ? "SUM(" + rng + ")" : 'COUNTIF(' + rng + ',"○")', result: sum },
        { font: F_HEAD, border: BORDER, align: CENTER, fill: FILL_TOTAL });
      grand += sum; r++;
    });
    var lastP = r - 1, totRow = r;
    put(ws2, r, 1, "일별 식수"); ws2.mergeCells(r, 1, r, 3);
    for (var d3 = 1; d3 <= nd; d3++) {
      var col = colL(C0 + d3 - 1), f;
      if (lastP >= R0) { var rg = col + R0 + ":" + col + lastP; f = countMode ? "SUM(" + rg + ")" : 'COUNTIF(' + rg + ',"○")'; put(ws2, r, C0 + d3 - 1, { formula: f, result: dayTot[d3] }); }
      else put(ws2, r, C0 + d3 - 1, 0);
    }
    put(ws2, r, CT, { formula: "SUM(" + colL(C0) + r + ":" + colL(CT - 1) + r + ")", result: grand });
    for (var c3 = 1; c3 <= CT; c3++) { var cc = ws2.getCell(r, c3); cc.font = F_HEAD; cc.border = BORDER; cc.alignment = CENTER; cc.fill = FILL_TOTAL; }
    ws2.getColumn(1).width = 14; ws2.getColumn(2).width = 9; ws2.getColumn(3).width = 12;
    for (var c4 = C0; c4 < CT; c4++) ws2.getColumn(c4).width = 4.6;
    ws2.getColumn(CT).width = 8;
    ws2.getRow(HR1).height = 30;
    ws2.views = [{ state: "frozen", xSplit: 3, ySplit: 3 }];
    ws2.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: HR1 + ":" + HR2 };

    /* ---- 식수 달력 ---- */
    put(ws1, 1, 1, year + "년 " + month + "월 중식 식수 현황", { font: font({ size: 16, bold: true }), align: CENTER });
    ws1.mergeCells(1, 1, 1, 7); ws1.getRow(1).height = 32;
    var now = A.now(), info = "중식 " + S.start + "~" + S.end + "   작성: " + A.ymd(now) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
    if (unknown.length) info += "   (미등록 ID " + unknown.length + "건 " + (S.includeUnreg ? "포함" : "제외") + ")";
    put(ws1, 2, 1, info, { font: font({ size: 9, color: { argb: "FF606060" } }), align: { horizontal: "right" } });
    ws1.mergeCells(2, 1, 2, 7);
    WEEK.forEach(function (h, i) {
      put(ws1, 3, i + 1, h, { font: i === 0 ? F_RED : i === 6 ? F_BLUE : F_HEAD, fill: i === 0 ? FILL_RED : i === 6 ? FILL_BLUE : FILL_HEAD, align: CENTER, border: BORDER });
      ws1.getColumn(i + 1).width = 17;
    });
    var row = 4, first = new Date(year, month - 1, 1).getDay(), day = 1;
    var weeks = Math.ceil((first + nd) / 7);
    for (var w = 0; w < weeks; w++) {
      for (var k2 = 0; k2 < 7; k2++) {
        var idx = w * 7 + k2, dnum = idx - first + 1, valid = dnum >= 1 && dnum <= nd;
        [0, 1].forEach(function (li) {
          var cell = ws1.getCell(row + li, k2 + 1);
          cell.border = { left: thin, right: thin, top: li === 0 ? thin : undefined, bottom: li === 1 ? thin : undefined };
          if (!valid) cell.fill = FILL_EMPTY;
        });
        if (!valid) continue;
        var hn = hol[year + "-" + pad(month) + "-" + pad(dnum)], kd = dayKind(dnum);
        put(ws1, row, k2 + 1, hn ? dnum + "  " + hn : dnum, { font: dFont(kd), align: { horizontal: "left", vertical: "middle", indent: 1, shrinkToFit: true } });
        var ref = S2 + colL(C0 + dnum - 1) + totRow;
        put(ws1, row + 1, k2 + 1, { formula: '"중식 "&' + ref + '&"' + unit + '"', result: "중식 " + dayTot[dnum] + unit }, { font: font({ size: 11 }), align: CENTER });
      }
      ws1.getRow(row).height = 18; ws1.getRow(row + 1).height = 26; row += 2;
    }
    row += 1;
    put(ws1, row, 1, "월 합계", { font: F_HEAD, fill: FILL_TOTAL, align: CENTER, border: BORDER });
    put(ws1, row, 2, { formula: '"중식 "&' + S2 + colL(CT) + totRow + '&"식"', result: "중식 " + grand + "식" }, { font: F_HEAD, fill: FILL_TOTAL, align: CENTER, border: BORDER });
    var hm = Object.keys(hol).filter(function (k) { return k.indexOf(year + "-" + pad(month) + "-") === 0; }).sort();
    if (hm.length) {
      row += 1;
      put(ws1, row, 1, "공휴일: " + hm.map(function (k) { return parseInt(k.slice(8), 10) + "일 " + hol[k]; }).join(", "), { font: font({ size: 9, color: { argb: "FFC00000" } }) });
      ws1.mergeCells(row, 1, row, 7);
    }
    ws1.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1 };

    /* ---- 인식 기록 ---- */
    var ws3 = wb.addWorksheet("인식기록");
    ["날짜", "요일", "시간", "ID", "소속", "직급", "이름", "처리", "비고"].forEach(function (h, i) {
      put(ws3, 1, i + 1, h, { font: F_HEAD, fill: FILL_HEAD, border: BORDER, align: CENTER });
    });
    var stTxt = { "식수": "식수 인정", "중복": "중복(미집계)", "시간외": "중식 시간 외(미집계)" };
    log.forEach(function (x, i) {
      var e = A.empMap[x.r.id], d = x.d, rr = i + 2, idv = /^\d+$/.test(x.r.id) ? parseInt(x.r.id, 10) : x.r.id;
      var vals = [new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), WEEK[d.getDay()],
        (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400, idv,
        e ? e.dept : "", e ? e.rank : "", e ? e.name : "", stTxt[x.status] || x.status,
        (e ? "" : "미등록") + (x.r.m ? (e ? "" : ", ") + "수기입력" : "")];
      vals.forEach(function (v, c) {
        put(ws3, rr, c + 1, v, { font: F_NORM, fmt: c === 0 ? "yyyy-mm-dd" : c === 2 ? "hh:mm:ss" : undefined });
      });
    });
    [12, 6, 10, 10, 14, 9, 10, 18, 14].forEach(function (w2, i) { ws3.getColumn(i + 1).width = w2; });
    ws3.views = [{ state: "frozen", ySplit: 1 }];
    if (log.length) ws3.autoFilter = { from: { row: 1, column: 1 }, to: { row: log.length + 1, column: 9 } };

    /* ---- 미등록 ID ---- */
    if (unknown.length) {
      var ws4 = wb.addWorksheet("미등록ID");
      ["ID", "식수"].forEach(function (h, i) { put(ws4, 1, i + 1, h, { font: F_HEAD, fill: FILL_HEAD, border: BORDER, align: CENTER }); });
      unknown.forEach(function (id, i) {
        var tot = 0; Object.keys(counts).forEach(function (k) { if (k.split("|")[0] === id) tot += counts[k]; });
        put(ws4, i + 2, 1, /^\d+$/.test(id) ? parseInt(id, 10) : id); put(ws4, i + 2, 2, tot);
      });
      ws4.getColumn(1).width = 14;
    }
    return wb;
  };

  /* ===== 파일 전달: 공유(카톡·메일·드라이브) 또는 저장(다운로드) ===== */
  A.download = function (file) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  };
  /* 공유 창을 연다. 사용자 터치 직후가 아니라서 거부되면 [공유하기] 버튼을 보여 준다(조용히 다운로드하지 않음) */
  A.shareFiles = function (files, title) {
    var data = { files: files, title: title || files[0].name };
    function saveAll() { files.forEach(function (f, i) { setTimeout(function () { A.download(f); }, i * 400); }); }
    if (!(navigator.canShare && navigator.canShare({ files: files }))) {
      A.toast("이 기기에서는 공유를 쓸 수 없어 파일로 저장합니다."); saveAll(); return Promise.resolve(true);
    }
    return navigator.share(data).then(function () { return true; }).catch(function (e) {
      if (e && e.name === "AbortError") return false;
      return new Promise(function (resolve) {
        A.sheet("<h3>공유</h3><div class=\"hint\">" + files.length + "개 파일을 공유할 준비가 되었습니다. [공유하기]를 눌러 보낼 앱을 선택하세요.</div>" +
          "<div class=\"row\"><button id=\"shGo\">공유하기</button><button id=\"shSave\" class=\"sub\">파일로 저장</button></div><div class=\"row\"><button id=\"shX\" class=\"sub\">닫기</button></div>");
        document.getElementById("shGo").onclick = function () {
          navigator.share(data).then(function () { A.closeSheet(); resolve(true); }).catch(function (e2) {
            if (!e2 || e2.name !== "AbortError") A.toast("공유하지 못했습니다. [파일로 저장]을 사용하세요.", 4000);
          });
        };
        document.getElementById("shSave").onclick = function () { saveAll(); A.closeSheet(); resolve(true); };
        document.getElementById("shX").onclick = function () { A.closeSheet(); resolve(false); };
      });
    });
  };
  A.deliver = function (file, mode, title) {
    if (mode === "share") return A.shareFiles([file], title);
    A.download(file); return Promise.resolve(true);
  };
  A.exportMonth = function (year, month, mode) {
    return A.buildMonthWorkbook(year, month).xlsx.writeBuffer().then(function (buf) {
      var file = new File([buf], "mealapp_meal_" + year + pad(month) + ".xlsx", { type: XLSX_TYPE });
      return A.deliver(file, mode, year + "년 " + month + "월 식수 현황").then(function (ok) {
        if (ok) { A.state.lastExport = A.stamp(A.now()); A.save(true); }
        return ok;
      });
    });
  };

  /* ===== 인원 목록 양식 / 내보내기 / 가져오기 ===== */
  var HEAD = ["ID", "소속", "직급", "이름", "내선번호"];
  function rosterBook(rows, withHelp) {
    var wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("인원목록");
    HEAD.forEach(function (h, i) { put(ws, 1, i + 1, h, { font: font({ bold: true }), fill: FILL_HEAD, align: { horizontal: "center" } }); });
    rows.forEach(function (e, i) { [e.id, e.dept, e.rank, e.name, e.ext].forEach(function (v, c) { put(ws, i + 2, c + 1, v || ""); }); });
    for (var r = 2; r <= Math.max(rows.length + 1, withHelp ? 500 : 2); r++) { ws.getCell(r, 1).numFmt = "@"; ws.getCell(r, 5).numFmt = "@"; }
    [12, 20, 10, 12, 12].forEach(function (w, i) { ws.getColumn(i + 1).width = w; });
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (withHelp) {
      var h = wb.addWorksheet("작성방법");
      ["인원 일괄 등록 양식 작성 방법", "",
        "1. [인원목록] 시트 2행부터 한 사람씩 입력합니다. (제목행은 수정하지 마세요)",
        "2. ID: QR에 들어가는 사용자 번호 (필수). 영문/숫자 20자 이내, 0007과 7은 같은 ID로 처리됩니다.",
        "3. 소속, 직급, 이름, 내선번호: 선택 입력. 식수표는 내선번호 순으로 정렬됩니다.",
        "4. 앱의 [관리자 모드 → 인원 → 가져오기]로 한 번에 불러옵니다.",
        "5. 이미 등록된 ID가 있으면 덮어쓸지 선택할 수 있습니다."].forEach(function (t, i) { h.getCell(i + 1, 1).value = t; });
      h.getCell(1, 1).font = font({ bold: true, size: 12 }); h.getColumn(1).width = 90;
    }
    return wb;
  }
  A.rosterFile = function (kind) {
    var wb = kind === "template" ? rosterBook([], true) : rosterBook(A.sortedEmployees(), false);
    return wb.xlsx.writeBuffer().then(function (buf) {
      return new File([buf], kind === "template" ? "mealapp_roster_template.xlsx" : "mealapp_roster_" + A.ymd(A.now()).replace(/-/g, "") + ".xlsx", { type: XLSX_TYPE });
    });
  };

  function cellText(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") {
      if (v instanceof Date) return "";
      if (v.richText) return v.richText.map(function (t) { return t.text; }).join("").trim();
      if (v.result !== undefined) return cellText(v.result);
      if (v.text !== undefined) return cellText(v.text);
      return "";
    }
    return String(v).trim();
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    var first = text.split(/\r?\n/)[0] || "", delim = (first.split("\t").length > first.split(",").length) ? "\t" : ",";
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += ch;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
  }
  function readRows(file) {
    var name = file.name.toLowerCase();
    return file.arrayBuffer().then(function (buf) {
      if (/\.xlsx$|\.xlsm$/.test(name)) {
        var wb = new ExcelJS.Workbook();
        return wb.xlsx.load(buf).then(function () {
          var ws = wb.worksheets[0], rows = [];
          if (!ws) return rows;
          ws.eachRow({ includeEmpty: false }, function (row) {
            var vals = [], n = Math.max(row.cellCount, 5);
            for (var c = 1; c <= n; c++) vals.push(cellText(row.getCell(c).value));
            rows.push(vals);
          });
          return rows;
        });
      }
      var text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder("euc-kr").decode(buf); }
      return parseCSV(text);
    });
  }
  var KEYS = {
    id: ["id", "사번", "사원번호", "직원번호", "아이디", "enno", "사용자id", "사용자번호", "번호"],
    dept: ["소속", "부서", "부서명"], rank: ["직급", "직위", "직책"], name: ["이름", "성명"], ext: ["내선번호", "내선", "전화번호", "연락처"]
  };
  function norm(s) { return String(s).replace(/[\s_.()]/g, "").toLowerCase(); }
  /* 파일 → 인원 배열 (제목행이 없으면 A~E열 = ID, 소속, 직급, 이름, 내선번호) */
  A.parseRosterFile = function (file) {
    return readRows(file).then(function (rows) {
      var map = { id: 0, dept: 1, rank: 2, name: 3, ext: 4 }, start = 0;
      for (var i = 0; i < Math.min(rows.length, 20); i++) {
        var nr = rows[i].map(norm), found = {};
        Object.keys(KEYS).forEach(function (f) {
          for (var c = 0; c < nr.length; c++) if (nr[c] && KEYS[f].indexOf(nr[c]) >= 0 && Object.keys(found).every(function (k) { return found[k] !== c; })) { found[f] = c; break; }
        });
        if (found.id !== undefined) {
          map = { id: found.id, dept: found.dept, rank: found.rank, name: found.name, ext: found.ext }; start = i + 1; break;
        }
      }
      var out = [], seen = {}, skipped = 0;
      rows.slice(start).forEach(function (r) {
        var id = A.normId(r[map.id]);
        if (!id) { if (String(r[map.id] || "").trim()) skipped++; return; }
        if (seen[id]) { skipped++; return; }
        seen[id] = 1;
        function g(f) { return map[f] === undefined || map[f] === null ? "" : String(r[map[f]] === undefined ? "" : r[map[f]]).trim(); }
        out.push({ id: id, dept: g("dept"), rank: g("rank"), name: g("name"), ext: g("ext") });
      });
      return { list: out, skipped: skipped };
    });
  };
})();
