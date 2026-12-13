// 取り込み: URL・本文・ファイル・RSS
import * as store from './store.js'
import { log } from './gamify.js'
import { cleanUrl, sourceFromUrl, isYouTube, nowISO, settings, localDay } from './model.js'
import { supabase, session } from './sync.js'

/** 資料を追加（同じ URL があればそれを返し、本文が新しく届いたら補う） */
export function addItem({ url = '', title = '', text = '', via = 'manual', kind, source, note = '', published_at = null, author = '' } = {}) {
  url = url ? cleanUrl(url) : ''
  if (url) {
    const dup = store.find('items', it => it.url && cleanUrl(it.url) === url)
    if (dup) {
      if (text && text.length > 200) { store.putBody(dup.id, text); if (dup.status === 'error') store.patch('items', dup.id, { status: 'queued', error: '' }) }
      return { item: dup, duplicate: true }
    }
  }
  const k = kind || (isYouTube(url) ? 'video' : looksLikeTranscript(text) ? 'transcript' : 'article')
  const item = store.insert('items', {
    kind: k, title: title.trim(), url, source: source || (url ? sourceFromUrl(url) : ''), via,
    author, published_at, captured_at: nowISO(), lang: '', status: 'queued', state: 'new', later: false,
    summary: null, tags: [], topic_ids: [], term_ids: [], importance: 3, est_minutes: null, note, error: '',
  })
  if (text) store.putBody(item.id, k === 'transcript' ? cleanTranscript(text) : text)
  log('item_added', { ref_id: item.id, ref_table: 'items' })
  return { item, duplicate: false }
}

// ---------- URL の取得（CORS を避けるため Edge Function ls-fetch かリーダープロキシ経由） ----------
export async function fetchRemote(url) {
  const sb = await supabase()
  if (sb && (await session())) {
    const { data, error } = await sb.functions.invoke('ls-fetch', { body: { url } })
    if (error) throw new Error(`取得に失敗しました: ${error.message}`)
    if (data?.error) throw new Error(`取得に失敗しました: ${data.error}`)
    return data // { status, url, contentType, body }
  }
  const proxy = settings().readerProxy
  if (proxy) {
    const target = proxy.includes('{url}') ? proxy.replace('{url}', encodeURIComponent(url)) : proxy + url
    const res = await fetch(target)
    if (!res.ok) throw new Error(`取得に失敗しました（${res.status}）`)
    return { status: res.status, url, contentType: res.headers.get('content-type') || 'text/plain', body: await res.text() }
  }
  throw new Error('URL から本文を取るには、設定で Supabase 連携（ls-fetch）かリーダープロキシを設定してください。本文を貼り付けても取り込めます。')
}

let readabilityMod = null
/** HTML から本文を抜き出す（Readability。短すぎるときはページ全体の文字） */
export async function extractHtml(html, url = '') {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (url) { const base = doc.createElement('base'); base.href = url; doc.head?.prepend(base) }
  const meta = n => doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute('content') || ''
  const published = (meta('article:published_time') || meta('date') || meta('pubdate') || doc.querySelector('time[datetime]')?.getAttribute('datetime') || '').slice(0, 10) || null
  const fullText = htmlToText(doc.body || doc.documentElement)
  let title = meta('og:title') || doc.querySelector('title')?.textContent?.trim() || doc.querySelector('h1')?.textContent?.trim() || ''
  let text = fullText, byline = meta('author'), siteName = meta('og:site_name')
  try {
    readabilityMod ||= await import('readability')
    const Readability = readabilityMod.Readability || readabilityMod.default?.Readability || readabilityMod.default
    const art = new Readability(doc.cloneNode(true), { charThreshold: 300 }).parse()
    if (art?.content) {
      const t = htmlToText(new DOMParser().parseFromString(art.content, 'text/html').body)
      // 調査レポートのように全文が本文のページは、Readability が削りすぎることがある
      if (t.length > 400 && t.length > fullText.length * 0.35) text = t
      title = art.title || title
      byline = art.byline || byline
      siteName = art.siteName || siteName
    }
  } catch (e) { console.warn('Readability を使えませんでした', e) }
  return { title: title.trim(), text, byline: byline || '', siteName: siteName || '', published: /^\d{4}-\d{2}-\d{2}$/.test(published || '') ? published : null }
}

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BR', 'TR', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'TABLE', 'HEADER', 'FOOTER', 'FIGCAPTION', 'DL', 'DT', 'DD', 'HR'])
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IFRAME', 'NAV', 'FORM', 'BUTTON', 'TEMPLATE'])
export function htmlToText(root) {
  if (!root) return ''
  let out = ''
  const walk = n => {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return }
    if (n.nodeType !== 1 || SKIP.has(n.tagName)) return
    const tag = n.tagName
    const h = /^H([1-6])$/.exec(tag)
    if (h) out += '\n\n' + '#'.repeat(Math.min(4, +h[1] + 1)) + ' '
    else if (tag === 'LI') out += '\n- '
    else if (tag === 'TD' || tag === 'TH') out += ' | '
    else if (BLOCK.has(tag)) out += '\n'
    for (const c of n.childNodes) walk(c)
    if (h || BLOCK.has(tag)) out += '\n'
  }
  walk(root)
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ---------- 文字起こし ----------
const TS = /^\s*[[(]?\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?[\])]?\s*/
export function looksLikeTranscript(text) {
  const lines = String(text || '').split('\n').filter(l => l.trim())
  if (lines.length < 15) return /^WEBVTT/.test(text || '')
  return lines.filter(l => TS.test(l) || /-->/.test(l)).length / lines.length > 0.15 || /^WEBVTT/.test(text)
}
export function cleanTranscript(text) {
  const out = []
  let prev = ''
  for (let line of String(text || '').replace(/\r/g, '').split('\n')) {
    line = line.trim()
    if (!line || /^WEBVTT/.test(line) || /^NOTE\b/.test(line) || /^\d+$/.test(line) || /-->/.test(line)) continue
    line = line.replace(TS, '').replace(/<[^>]+>/g, '').trim()
    if (!line || line === prev) continue
    out.push(line)
    prev = line
  }
  // 短い行をつないで段落に
  const paras = []
  let buf = ''
  for (const l of out) {
    const speaker = /^[^\s:：]{1,16}[:：]/.test(l)
    if (speaker && buf) { paras.push(buf); buf = '' }
    buf += (buf && !/[。．.!?！？」]$/.test(buf) ? ' ' : '') + l
    if (buf.length > 280 && /[。．.!?！？]$/.test(l)) { paras.push(buf); buf = '' }
  }
  if (buf) paras.push(buf)
  return paras.join('\n\n')
}

// ---------- ファイル ----------
export async function parseFile(file) {
  const name = file.name || 'file'
  const ext = (name.split('.').pop() || '').toLowerCase()
  const base = name.replace(/\.[^.]+$/, '')
  const raw = await file.text()
  if (ext === 'html' || ext === 'htm') {
    const ex = await extractHtml(raw)
    return { title: ex.title || base, text: ex.text, kind: 'research', published_at: ex.published }
  }
  if (ext === 'vtt' || ext === 'srt') return { title: base, text: cleanTranscript(raw), kind: 'transcript' }
  if (ext === 'md' || ext === 'markdown') {
    const h = raw.match(/^#\s+(.+)$/m)
    return { title: h ? h[1].trim() : base, text: raw, kind: /文字起こし|transcript/i.test(name) ? 'transcript' : 'research' }
  }
  const tr = looksLikeTranscript(raw) || /文字起こし|transcript|書き起こし/i.test(name)
  return { title: base, text: tr ? cleanTranscript(raw) : raw, kind: tr ? 'transcript' : 'note' }
}

// ---------- RSS / Atom ----------
const tagText = (n, ...names) => { for (const nm of names) { const el = n.getElementsByTagName(nm)[0]; if (el?.textContent) return el.textContent.trim() } return '' }
const strip = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
function toISO(s) { const d = new Date(s); return isNaN(d) ? null : d.toISOString() }
export function parseFeed(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('RSS / Atom として読めませんでした')
  const channel = doc.getElementsByTagName('channel')[0] || doc.documentElement
  const title = tagText(channel, 'title')
  const rss = [...doc.getElementsByTagName('item')].map(n => ({
    title: strip(tagText(n, 'title')), url: tagText(n, 'link') || tagText(n, 'guid'),
    published_at: toISO(tagText(n, 'pubDate', 'dc:date', 'date')), snippet: strip(tagText(n, 'description', 'content:encoded')).slice(0, 500),
  }))
  const atom = [...doc.getElementsByTagName('entry')].map(n => {
    const links = [...n.getElementsByTagName('link')]
    const link = links.find(l => (l.getAttribute('rel') || 'alternate') === 'alternate') || links[0]
    return { title: strip(tagText(n, 'title')), url: link?.getAttribute('href') || '', published_at: toISO(tagText(n, 'published', 'updated')), snippet: strip(tagText(n, 'summary', 'content')).slice(0, 500) }
  })
  return { title, entries: [...rss, ...atom].filter(e => e.url) }
}
export function discoverFeed(html, baseUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const el = doc.querySelector('link[type="application/rss+xml"], link[type="application/atom+xml"], link[type="application/feed+json"]')
  if (!el) return null
  try { return new URL(el.getAttribute('href'), baseUrl).toString() } catch { return null }
}

const isFeedBody = body => /<(rss|feed|rdf:RDF)[\s>]/i.test(String(body || '').slice(0, 3000))

/** ページに RSS の案内が無いときに試す URL（ページ内の RSS らしいリンク → よくある置き場所） */
export function guessFeedUrls(html, baseUrl) {
  const base = new URL(baseUrl)
  const out = []
  const add = u => { try { const x = new URL(u, base); if (x.host === base.host && !out.includes(x.href)) out.push(x.href) } catch {} }
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  for (const a of doc.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href')
    if (/(^|[/._-])(rss|feed|atom)([/._-]|$)/i.test(h) && !/^(mailto|javascript):/i.test(h)) add(h)
    if (out.length >= 3) break
  }
  const dir = base.pathname.endsWith('/') ? base.pathname : base.pathname.replace(/[^/]*$/, '')
  if (dir !== '/') for (const p of ['feed', 'rss', 'feed.xml', 'rss.xml', 'index.xml']) add(dir + p)
  for (const p of ['/feed', '/rss', '/rss/feed', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml', '/feeds/posts/default']) add(p)
  return out
}

/** 候補を4つずつ並べて試し、RSS / Atom として読めて記事がある最初の URL を返す */
async function probeFeeds(urls) {
  for (let i = 0; i < urls.length; i += 4) {
    const got = await Promise.all(urls.slice(i, i + 4).map(async u => {
      try {
        const r = await fetchRemote(u)
        if ((r.status && r.status >= 400) || !isFeedBody(r.body) || !parseFeed(r.body).entries.length) return null
        return { url: u, body: r.body }
      } catch { return null }
    }))
    const hit = got.find(Boolean)
    if (hit) return hit
  }
  return null
}

/** フォロー中のサイトを更新し、新しい記事を返す */
export async function refreshFeed(feed) {
  const r = await fetchRemote(feed.url)
  let body = r.body
  let feedUrl = feed.url
  if (!isFeedBody(body)) {
    const found = /html/.test(r.contentType || '') ? discoverFeed(body, r.url || feed.url) : null
    if (found) {
      feedUrl = found
      body = (await fetchRemote(found)).body
    } else {
      const hit = await probeFeeds(guessFeedUrls(body, r.url || feed.url))
      if (!hit) throw new Error('このサイトの RSS が見つかりませんでした。サイト内で「RSS」を探して、その URL を直接登録してください')
      feedUrl = hit.url
      body = hit.body
    }
  }
  const parsed = parseFeed(body)
  const fresh = []
  for (const e of parsed.entries.slice(0, 40)) {
    const url = cleanUrl(e.url)
    if (store.find('feed_entries', x => x.url === url)) continue
    fresh.push(store.insert('feed_entries', { feed_id: feed.id, title: e.title, url, published_at: e.published_at || nowISO(), snippet: e.snippet, digest: '', importance: null, tags: [], status: 'new' }))
  }
  store.patch('feeds', feed.id, { url: feedUrl, title: feed.title || parsed.title, last_fetched_at: nowISO(), error: '' })
  return fresh
}

export function sampleShareLink(base = location.href.split('#')[0]) {
  return `${base}#/share?url=` + encodeURIComponent('https://example.com/article') + '&title=' + encodeURIComponent('記事のタイトル')
}
export const todayKey = () => localDay()
