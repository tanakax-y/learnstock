import { html, useState, useStore, useRun, Icon, Empty, TopBar, Markdown, Spinner, toast, go } from '../ui.js'
import * as store from '../store.js'
import { refreshFeed, addItem } from '../ingest.js'
import { digestEntries, processQueue } from '../pipeline.js'
import { log } from '../gamify.js'
import { aiReady, relTime, fmtDate, isUrl, sourceFromUrl, settings } from '../model.js'

const SORTS = { new: '新しい順', old: '古い順', importance: '重要度順', unread: '未読を先に', stocked: 'ストック済みを先に' }
const SORT_KEY = 'ls.feedSort'
const byDateDesc = (a, b) => String(b.published_at || '').localeCompare(String(a.published_at || ''))
const SORT_FNS = {
  new: byDateDesc,
  old: (a, b) => -byDateDesc(a, b),
  importance: (a, b) => (b.importance || 0) - (a.importance || 0) || byDateDesc(a, b),
  unread: (a, b) => (a.status === 'new' ? 0 : 1) - (b.status === 'new' ? 0 : 1) || byDateDesc(a, b),
  stocked: (a, b) => (a.item_id ? 0 : 1) - (b.item_id ? 0 : 1) || byDateDesc(a, b),
}
const loadSort = () => { try { const v = localStorage.getItem(SORT_KEY); return SORTS[v] ? v : 'new' } catch { return 'new' } }

export function Feeds() {
  useStore()
  const [sort, setSortState] = useState(loadSort)
  const setSort = v => { setSortState(v); try { localStorage.setItem(SORT_KEY, v) } catch {} }
  const [url, setUrl] = useState('')
  const [busy, run] = useRun()
  const [open, setOpen] = useState(null)
  const feeds = store.all('feeds').sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  const entries = store.all('feed_entries')
  const canFetch = !!(settings().supabase.url || settings().readerProxy)

  const refresh = async f => {
    const fresh = await refreshFeed(f)
    if (fresh.length && aiReady()) await digestEntries(store.get('feeds', f.id), fresh)
    return fresh.length
  }
  const refreshAll = () => run('all', async () => {
    let n = 0
    for (const f of store.all('feeds')) { try { n += await refresh(f) } catch (e) { store.patch('feeds', f.id, { error: String(e.message || e) }) } }
    if (n) log('feed_skim', { meta: { count: n } })
    toast(n ? `${n}件の新着` : '新着はありません')
  })
  const add = () => run('add', async () => {
    if (!isUrl(url)) throw new Error('サイトか RSS の URL を入れてください')
    const f = store.insert('feeds', { url: url.trim(), site_url: url.trim(), title: sourceFromUrl(url), active: true, overview_md: '', error: '' })
    setUrl('')
    const n = await refresh(f)
    toast(`登録しました（${n}件）`)
  })

  const byFeed = f => entries.filter(e => e.feed_id === f.id && e.status !== 'dismissed').sort(SORT_FNS[sort] || byDateDesc)
  return html`<div>
    <${TopBar} title="フォロー" sub="サイトの新着を AI がひとことで要約。気になるものだけストックへ">
      <select class="select" style="width:auto" value=${sort} onChange=${e => setSort(e.target.value)} aria-label="記事の並び順">${Object.entries(SORTS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>
      <button class="btn" disabled=${busy || !feeds.length || !canFetch} onClick=${refreshAll}>${busy === 'all' ? html`<${Spinner} />` : html`<${Icon} name="refresh" />`}<span>すべて更新</span></button>
    <//>
    ${!canFetch && html`<p class="note warn mb">サイトの取得には Supabase 連携（ls-fetch）かリーダープロキシの設定が必要です（<a href="#/settings">設定</a>）。</p>`}
    <section class="card mb">
      <div class="row nowrap"><input class="input grow" type="url" placeholder="https://… サイトの URL か RSS の URL" value=${url} onInput=${e => setUrl(e.target.value)} aria-label="フォローする URL" />
      <button class="btn primary" disabled=${!url || busy || !canFetch} onClick=${add}>${busy === 'add' ? html`<${Spinner} />` : ''}フォロー</button></div>
      <p class="hint mt">サイトの URL を入れると RSS を自動で探します。例: 企業のブログ、ニュースサイトのカテゴリ、Gartner のプレスリリース など。</p>
    </section>
    ${feeds.length === 0 ? html`<${Empty} title="まだフォローしていません" text="よく見るサイトを登録すると、新着をざっくり把握できます。" />` :
      feeds.map(f => {
        const list = byFeed(f)
        const isOpen = open === f.id || feeds.length === 1
        return html`<section class="card mb">
          <div class="card-head">
            <div><h2>${f.title || f.url}</h2><div class="tiny muted">${f.last_fetched_at ? `更新 ${relTime(f.last_fetched_at)}` : '未取得'}・新着 ${list.filter(e => e.status === 'new').length}件</div></div>
            <div class="row">
              <button class="icon-btn" disabled=${busy} onClick=${() => run(f.id, async () => { const n = await refresh(f); toast(n ? `${n}件の新着` : '新着はありません') })} aria-label="更新">${busy === f.id ? html`<${Spinner} />` : html`<${Icon} name="refresh" />`}</button>
              <button class="icon-btn" onClick=${() => { if (confirm('フォローをやめますか？')) { store.remove('feeds', f.id); for (const e of store.where('feed_entries', e => e.feed_id === f.id)) store.remove('feed_entries', e.id) } }} aria-label="フォローをやめる"><${Icon} name="trash" /></button>
            </div>
          </div>
          ${f.error && html`<p class="note bad small mb">${f.error}</p>`}
          ${f.overview_md && html`<div class="note mb"><b class="small">最近の動き</b><${Markdown} text=${f.overview_md} /></div>`}
          <div class="list">${(isOpen ? list.slice(0, 30) : list.slice(0, 5)).map(e => html`<div class="li" style=${e.status === 'seen' ? 'opacity:.6' : ''}>
            <div class="li-meta"><span>${fmtDate(e.published_at)}</span>${e.importance && html`<span>${'★'.repeat(e.importance)}</span>`}${(e.tags || []).map(t => html`<span class="chip">${t}</span>`)}${e.item_id && html`<a class="chip accent" href=${'#/item/' + e.item_id}>ストック済み</a>`}</div>
            <a class="li-title" href=${e.url} target="_blank" rel="noopener noreferrer" style="text-decoration:none" onClick=${() => store.patch('feed_entries', e.id, { status: 'seen' })}>${e.title}</a>
            ${e.digest ? html`<div class="li-sub" style="-webkit-line-clamp:3">${e.digest}</div>` : e.snippet && html`<div class="li-sub">${e.snippet}</div>`}
            <div class="row">
              ${!e.item_id && html`<button class="btn sm" onClick=${() => { const { item } = addItem({ url: e.url, title: e.title, via: 'feed', source: f.title }); store.patch('feed_entries', e.id, { item_id: item.id, status: 'seen' }); toast('ストックしました'); if (settings().autoProcess) processQueue({ auto: true }) }}><${Icon} name="add" />ストック</button>`}
              ${e.status === 'new' && html`<button class="btn sm ghost" onClick=${() => store.patch('feed_entries', e.id, { status: 'seen' })}><${Icon} name="check" />見た</button>`}
              <button class="btn sm ghost" onClick=${() => store.patch('feed_entries', e.id, { status: 'dismissed' })}><${Icon} name="x" />不要</button>
            </div>
          </div>`)}</div>
          ${!isOpen && list.length > 5 && html`<button class="btn sm mt" onClick=${() => setOpen(f.id)}>ほか ${list.length - 5} 件</button>`}
          ${aiReady() && list.some(e => !e.digest) && html`<button class="btn sm ghost mt" disabled=${busy} onClick=${() => run('dg' + f.id, () => digestEntries(f, list.filter(e => !e.digest)), '要約しました')}><${Icon} name="sparkles" />未要約をひとことにする</button>`}
        </section>`
      })}
  </div>`
}
