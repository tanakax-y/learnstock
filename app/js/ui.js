// 共通の部品
import { html, render, useState, useEffect, useMemo, useRef, useCallback } from 'htm/preact'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import * as store from './store.js'
import { ITEM_KINDS, ITEM_STATES, STATUS, fmtDate, relTime, itemDate } from './model.js'

export { html, render, useState, useEffect, useMemo, useRef, useCallback }

DOMPurify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A' && node.getAttribute('href') && !node.getAttribute('href').startsWith('#')) { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer') }
})

/** ストアが変わったら再描画 */
export function useStore() {
  const [, set] = useState(0)
  useEffect(() => store.subscribe(() => set(v => v + 1)), [])
  return store.version()
}
/** CustomEvent の detail を購読 */
export function useEvent(name, init) {
  const [v, set] = useState(init)
  useEffect(() => { const f = e => set(e.detail); addEventListener(name, f); return () => removeEventListener(name, f) }, [name])
  return v
}
export function useAsync(fn, deps) {
  const [state, set] = useState({ loading: true, value: null, error: null })
  useEffect(() => {
    let alive = true
    set(s => ({ ...s, loading: true }))
    Promise.resolve().then(fn).then(value => alive && set({ loading: false, value, error: null }), error => alive && set({ loading: false, value: null, error }))
    return () => { alive = false }
  }, deps)
  return state
}
/** ボタン用: 実行中フラグとエラー表示つき */
export function useRun() {
  const [busy, setBusy] = useState('')
  const run = useCallback(async (key, fn, okText) => {
    setBusy(key)
    try { const r = await fn(); if (okText) toast(okText); return r }
    catch (e) { console.error(e); toast(String(e?.message || e), 'err') }
    finally { setBusy('') }
  }, [])
  return [busy, run]
}

export const go = path => { location.hash = '#' + path }
export const back = () => history.length > 1 ? history.back() : go('/today')
export function toast(text, kind = '') { dispatchEvent(new CustomEvent('ls-toast', { detail: { text, kind } })) }

export function Markdown({ text, class: cls = '' }) {
  const __html = useMemo(() => DOMPurify.sanitize(marked.parse(String(text || ''))), [text])
  return html`<div class=${'md ' + cls} dangerouslySetInnerHTML=${{ __html }}></div>`
}

// ---------- アイコン（24x24 線画） ----------
const P = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
  library: '<path d="M5 4h3v16H5zM10 4h3v16h-3z"/><path d="M15.5 5.2l2.9-.8 3.6 15.4-2.9.8z"/>',
  review: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M7 3h11a3 3 0 0 1 3 3v11"/>',
  terms: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9.5 14l2.5-7 2.5 7M10.4 11.6h3.2"/>',
  topics: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  map: '<path d="M3 6.5l6-3 6 3 6-3v14l-6 3-6-3-6 3z"/><path d="M9 3.5v14M15 6.5v14"/>',
  feeds: '<path d="M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8"/><circle cx="6" cy="18" r="1.6"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  stats: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  ask: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M10 9.2a2 2 0 1 1 2.7 1.9c-.5.2-.7.6-.7 1.1"/><circle cx="12" cy="14.2" r=".4"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  quick: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  more: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  timeline: '<path d="M3 12h18"/><circle cx="6" cy="12" r="1.8"/><circle cx="12.5" cy="12" r="1.8"/><circle cx="18.5" cy="12" r="1.8"/><path d="M6 10V5.5h5M12.5 14v4.5h5M18.5 10V7"/>',
  archive: '<path d="M3.5 5h17v4h-17zM5.5 9v10h13V9M10 13h4"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
  play: '<path d="M7 4.5l12.5 7.5L7 19.5z"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
  speaker: '<path d="M4 9.5h4l5-4v13l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  sparkles: '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="15.5" cy="9.5" r="1.7"/><path d="M3.5 16l5-5 4.5 4.5 2.5-2.5 5 4.5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  sync: '<path d="M4.5 11a7.5 7.5 0 0 1 13.4-4.2M19.5 13a7.5 7.5 0 0 1-13.4 4.2"/><path d="M18.5 3v4h-4M5.5 21v-4h4"/>',
  flame: '<path d="M12 21a6 6 0 0 0 6-6c0-4.5-4-6.5-5-11-1.5 2.5-2 4.5-1.5 6.5C10 9.5 9 8.5 8.6 7 7 8.8 6 11.5 6 15a6 6 0 0 0 6 6z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  later: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  podcast: '<circle cx="12" cy="10" r="2.5"/><path d="M8 14a5.5 5.5 0 1 1 8 0M5.3 16.5a9 9 0 1 1 13.4 0M12 13v8"/>',
  print: '<path d="M7 9V3.5h10V9M7 17H4.5V9h15v8H17"/><path d="M7 14h10v6.5H7z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  graph: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><circle cx="9" cy="18" r="2.5"/><path d="M8.3 7l7.4.6M7 8.3l1.4 7.4M16.4 10l-5.6 6.3"/>',
}
export function Icon({ name, size }) {
  return html`<svg viewBox="0 0 24 24" width=${size} height=${size} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: P[name] || '' }}></svg>`
}

export function Ring({ value, goal, label, unit = '', color = 'var(--accent)' }) {
  const p = Math.min(1, goal ? value / goal : 0)
  const r = 40, c = 2 * Math.PI * r
  return html`<div class="ring">
    <svg viewBox="0 0 100 100" role="img" aria-label=${`${label} ${value}/${goal}${unit}`}>
      <circle cx="50" cy="50" r=${r} fill="none" stroke="currentColor" stroke-opacity=".15" stroke-width="10" />
      <circle cx="50" cy="50" r=${r} fill="none" stroke=${color} stroke-width="10" stroke-linecap="round" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - p)} transform="rotate(-90 50 50)" style="transition: stroke-dashoffset .6s" />
      ${p >= 1 ? html`<path d="M38 51l8 8 16-17" fill="none" stroke=${color} stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />` : html`<text x="50" y="57" text-anchor="middle" fill="currentColor" style="font: 800 21px var(--num)">${value}</text>`}
    </svg>
    <div class="rl">${label} <span class="num">${value}/${goal}${unit}</span></div>
  </div>`
}

export function Bar({ parts, height }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  return html`<div class="bar" style=${height ? `height:${height}px` : ''}>${parts.map(p => html`<i class=${p.cls || ''} style=${`width:${(p.value / total) * 100}%`} title=${p.label}></i>`)}</div>`
}

export function Empty({ title, text, children, art = 'map' }) {
  return html`<div class="empty">
    <svg viewBox="0 0 120 80" fill="none" stroke="var(--brown)" stroke-width="1.4" aria-hidden="true">
      <path d="M10 60c15-20 30-22 45-12s30 8 55-14" stroke-dasharray="4 4"/>
      <ellipse cx="40" cy="38" rx="22" ry="14" stroke="var(--deep)"/><ellipse cx="40" cy="38" rx="13" ry="8" stroke="var(--deep)"/>
      <ellipse cx="86" cy="30" rx="16" ry="10" stroke="var(--deep)"/><circle cx="86" cy="30" r="3" fill="var(--accent)" stroke="none"/>
    </svg>
    <h3>${title}</h3>${text && html`<p class="small">${text}</p>`}${children}
  </div>`
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose?.(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  return html`<div class="modal-back" onClick=${e => e.target === e.currentTarget && onClose?.()}>
    <div class="modal" role="dialog" aria-modal="true" aria-label=${title} style=${wide ? 'width:min(860px,100%)' : ''}>
      <div class="row spread mb"><h2 style="margin:0">${title}</h2><button class="icon-btn" onClick=${onClose} aria-label="閉じる"><${Icon} name="x" /></button></div>
      ${children}
    </div>
  </div>`
}

export function Tabs({ tabs, value, onChange }) {
  return html`<div class="tabs" role="tablist">${tabs.map(t => html`<button role="tab" aria-selected=${value === t.key} class=${value === t.key ? 'on' : ''} onClick=${() => onChange(t.key)}>${t.label}${t.count != null ? html`<span class="count">${t.count}</span>` : ''}</button>`)}</div>`
}

export function Spinner() { return html`<span class="spin" aria-label="処理中"></span>` }

export function StateBadge({ item }) {
  if (item.status && item.status !== 'ready') return html`<span class="state"><i style=${item.status === 'error' ? 'background:var(--bad)' : 'background:var(--warn)'}></i>${STATUS[item.status]}</span>`
  const s = item.state || 'new'
  return html`<span class=${'state ' + s}><i></i>${ITEM_STATES[s]}</span>`
}

export function ItemRow({ item, extra }) {
  const s = item.summary || {}
  return html`<a class="li" href=${'#/item/' + item.id}>
    <div class="li-meta">
      ${item.source && html`<span class="chip sea">${item.source}</span>`}
      <span>${ITEM_KINDS[item.kind] || '記事'}</span>
      <span>${fmtDate(itemDate(item))}</span>
      <${StateBadge} item=${item} />
      ${item.later && html`<span class="chip brown">あとで</span>`}
      ${item.est_minutes && html`<span class="num">${item.est_minutes}分</span>`}
    </div>
    <div class="li-title">${item.title || item.url || '（無題）'}</div>
    ${s.tldr ? html`<div class="li-sub">${s.tldr}</div>` : item.error ? html`<div class="li-sub" style="color:var(--bad)">${item.error}</div>` : ''}
    ${extra}
  </a>`
}

export function TopBar({ title, sub, children, backTo }) {
  return html`<div class="topbar">
    ${backTo !== undefined && html`<button class="icon-btn" onClick=${() => backTo ? go(backTo) : back()} aria-label="戻る"><${Icon} name="back" /></button>`}
    <div class="grow"><h1>${title}</h1>${sub && html`<div class="sub">${sub}</div>`}</div>
    ${children}
  </div>`
}

/** 背景の等高線（ヒーロー用の飾り） */
export function Contour() {
  return html`<svg class="contour" viewBox="0 0 300 220" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
    ${[0, 1, 2, 3, 4, 5].map(i => html`<ellipse cx=${200 - i * 3} cy=${95 + i * 2} rx=${18 + i * 22} ry=${11 + i * 15} transform=${`rotate(${-14 - i * 3} 200 95)`} />`)}
  </svg>`
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました') }
  catch { toast('コピーできませんでした。手動で選択してください', 'err') }
}
export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export const relTimeText = relTime
