// LearnStock service worker: アプリ本体と CDN のライブラリをキャッシュしてオフラインでも開けるようにする
const VERSION = 'ls-v28'
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/main.js', './js/ui.js', './js/store.js', './js/model.js', './js/srs.js', './js/gamify.js',
  './js/ai.js', './js/prompts.js', './js/pipeline.js', './js/profile.js', './js/prefs.js', './js/ingest.js', './js/related.js',
  './js/sync.js', './js/chrono.js', './js/lifelog.js', './js/sample.js', './js/speech.js', './js/actions.js', './js/phrases.js', './js/phrase-bank.js',
  './js/views/today.js', './js/views/library.js', './js/views/item.js', './js/views/quick.js',
  './js/views/review.js', './js/views/terms.js', './js/views/topics.js', './js/views/map.js',
  './js/views/feeds.js', './js/views/add.js', './js/views/stats.js', './js/views/create.js',
  './js/views/ask.js', './js/views/settings.js', './js/views/ponder.js', './js/views/history.js', './js/views/phrases.js', './js/views/phrase-card.js', './js/views/chrono.js',
  './icons/icon.svg?v=2', './icons/icon-192.png?v=2', './icons/apple-touch-icon.png?v=2',
]
const CDN = /^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // CDN（バージョン固定）はキャッシュ優先
  if (CDN.test(req.url)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res
    })))
    return
  }
  // 自分のファイルはネットワーク優先（更新をすぐ反映）、落ちていたらキャッシュ
  if (url.origin === self.location.origin) {
    // ブラウザの HTTP キャッシュ（GitHub Pages は10分）を使わずに確かめ、更新をすぐ反映する
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('./index.html'))))
  }
})
