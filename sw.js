/*
 * 만든이
 * 박지환 / 기상·지진장비 인증센터 지진검인증실
 */
/* 식수 체크 - 서비스 워커 (오프라인 실행용 캐시) */
var VERSION = "0.0.1";
var CACHE = "mealqr-" + VERSION;
var ASSETS = [
  "./", "index.html", "app.css", "app.js", "excel.js", "admin.js", "holidays.js", "manifest.webmanifest",
  "lib/jsQR.js", "lib/qrcode.js", "lib/exceljs.min.js", "icons/icon-192.png", "icons/icon-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;                       // HEAD 등은 네트워크 그대로
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;             // 외부(공휴일 조회 등)는 그대로
  if (url.searchParams.has("sync")) return;               // 시간 동기화 요청은 캐시하지 않음
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || fetch(req); }));
});
