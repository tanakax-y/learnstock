import { html, useState, useStore, useEvent, Icon, ItemRow, Empty, TopBar, Spinner, useRun, toast } from '../ui.js'
import * as store from '../store.js'
import { queue, processQueue, processItem, requeueErrors } from '../pipeline.js'
import { ITEM_KINDS, ITEM_STATES, aiReady, itemDate, uniq } from '../model.js'
import { topicPath } from '../actions.js'
import { archiveItem, setItemState } from '../actions.js'

export function Inbox() {
  useStore()
  const q = useEvent('ls-queue', queue)
  const [busy, run] = useRun()
  const items = store.all('items')
  const pending = items.filter(i => i.status !== 'ready').sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const unread = items.filter(i => i.status === 'ready' && (i.state || 'new') === 'new').sort((a, b) => (a.captured_at < b.captured_at ? 1 : -1))
  return html`<div>
    <${TopBar} title="受信箱" sub="届いたものを AI が整理します。整理済みで未読のものは「サクッと」で消化できます。">
      <a class="btn primary" href="#/add"><${Icon} name="add" /><span>追加</span></a>
    <//>
    <section class="card">
      <div class="card-head">
        <h2>処理待ち・処理中・エラー <span class="num muted">${pending.length}</span></h2>
        <div class="row">
        ${pending.some(i => i.status === 'error') && html`<button class="btn sm ghost" disabled=${!aiReady() || busy} onClick=${() => run('retry', () => { const n = requeueErrors(); toast(`${n}件を処理待ちに戻しました`); processQueue() })}><${Icon} name="refresh" />エラーをまとめて再実行</button>`}
        ${pending.some(i => i.status === 'queued') && html`<button class="btn sm" disabled=${q.running || !aiReady() || busy} onClick=${() => run('all', processQueue)}>${q.running ? html`<${Spinner} />${q.step}（${q.done + 1}/${q.total}）` : 'すべて整理'}</button>`}
        </div>
      </div>
      ${!q.running && q.pausedUntil > Date.now() && html`<p class="note">${q.pauseReason}、${new Date(q.pausedUntil).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}ごろに自動で整理を再開します（アプリを開いている間）。すぐ試すなら「すべて整理」を押してください。</p>`}
      ${!aiReady() && pending.length > 0 && html`<p class="note warn">AI が未接続です。<a href="#/settings">設定</a>でキーを入れるか、Supabase のサーバー経由を選ぶと自動で整理されます。</p>`}
      ${pending.length ? html`<div class="list">${pending.map(i => html`<${ItemRow} item=${i} extra=${html`<div class="row" onClick=${e => e.preventDefault()}>
          ${i.status === 'error' && html`<button class="btn sm" disabled=${!aiReady() || busy === i.id} onClick=${() => run(i.id, () => processItem(i.id), '整理しました')}>${busy === i.id ? html`<${Spinner} />` : html`<${Icon} name="refresh" />`}再実行</button>`}
          ${i.status === 'processing' && html`<span class="row small muted"><${Spinner} />${q.current === i.id ? q.step : '処理中'}</span>`}
          <button class="btn sm ghost" onClick=${() => { store.remove('items', i.id); toast('削除しました') }}><${Icon} name="trash" />削除</button>
        </div>`} />`)}</div>` : html`<p class="muted small">処理待ちはありません。</p>`}
    </section>
    <section class="card mt">
      <div class="card-head"><h2>未読（整理済み）<span class="num muted">${unread.length}</span></h2><a href="#/quick">サクッと読む ›</a></div>
      ${unread.length ? html`<div class="list">${unread.map(i => html`<${ItemRow} item=${i} extra=${html`<div class="row" onClick=${e => e.preventDefault()}>
          <button class="btn sm" onClick=${() => setItemState(i, 'skimmed')}><${Icon} name="check" />要約で十分</button>
          <button class="btn sm ghost" onClick=${() => archiveItem(i)}><${Icon} name="archive" />不要</button>
        </div>`} />`)}</div>`
        : html`<${Empty} title="受信箱ゼロ" text="すべて消化しました。" />`}
    </section>
  </div>`
}

const SORTS = { captured: '追加順', published: '公開日順', importance: '重要度順' }
export function Library({ query }) {
  useStore()
  const [state, setState] = useState(query.get('state') || 'all')
  const [kind, setKind] = useState('all')
  const [source, setSource] = useState('all')
  const [topic, setTopic] = useState(query.get('topic') || 'all')
  const [sort, setSort] = useState('captured')
  const [text, setText] = useState(query.get('q') || '')
  const items = store.all('items')
  const sources = uniq(items.map(i => i.source)).sort()
  const topics = store.all('topics').filter(t => items.some(i => (i.topic_ids || []).includes(t.id)))
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  let list = items.filter(i =>
    (state === 'all' ? i.state !== 'archived' : state === 'later' ? i.later : (i.state || 'new') === state) &&
    (kind === 'all' || i.kind === kind) && (source === 'all' || i.source === source) &&
    (topic === 'all' || (i.topic_ids || []).includes(topic)) &&
    (!words.length || words.every(w => [i.title, i.summary?.tldr, i.source, (i.tags || []).join(' '), i.note].join(' ').toLowerCase().includes(w))))
  list = list.sort((a, b) => sort === 'importance' ? (b.importance || 0) - (a.importance || 0) : String(sort === 'published' ? itemDate(b) : b.captured_at || b.created_at).localeCompare(String(sort === 'published' ? itemDate(a) : a.captured_at || a.created_at)))
  const counts = { all: items.filter(i => i.state !== 'archived').length, later: items.filter(i => i.later).length }
  for (const k of Object.keys(ITEM_STATES)) counts[k] = items.filter(i => (i.state || 'new') === k).length
  return html`<div>
    <${TopBar} title="ライブラリ" sub=${`${items.length} 件のストック`}>
      <a class="btn primary" href="#/add"><${Icon} name="add" /><span>追加</span></a>
    <//>
    <div class="row mb nowrap">
      <div class="grow" style="position:relative"><input class="input" type="search" placeholder="タイトル・要約・タグで検索" value=${text} onInput=${e => setText(e.target.value)} aria-label="検索" /></div>
      <select class="select" style="width:auto" value=${sort} onChange=${e => setSort(e.target.value)} aria-label="並び順">${Object.entries(SORTS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>
    </div>
    <div class="filters mb">
      ${[['all', 'すべて'], ['new', '未読'], ['skimmed', '要約を読んだ'], ['read', '読了'], ['studied', '学習済'], ['later', 'あとでじっくり'], ['archived', 'アーカイブ']].map(([k, v]) => html`<button class=${'chip' + (state === k ? ' on' : '')} onClick=${() => setState(k)}>${v} <span class="num">${counts[k] ?? 0}</span></button>`)}
    </div>
    <div class="row mb">
      <select class="select" style="width:auto;min-height:36px;padding:4px 10px" value=${kind} onChange=${e => setKind(e.target.value)} aria-label="種類"><option value="all">種類: すべて</option>${Object.entries(ITEM_KINDS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>
      <select class="select" style="width:auto;min-height:36px;padding:4px 10px" value=${source} onChange=${e => setSource(e.target.value)} aria-label="ソース"><option value="all">ソース: すべて</option>${sources.map(s => html`<option value=${s}>${s}</option>`)}</select>
      <select class="select" style="width:auto;min-height:36px;padding:4px 10px" value=${topic} onChange=${e => setTopic(e.target.value)} aria-label="トピック"><option value="all">トピック: すべて</option>${topics.map(t => html`<option value=${t.id}>${topicPath(t.id).map(x => x.name).join(' › ')}</option>`)}</select>
    </div>
    <section class="card">
      ${list.length ? html`<div class="list">${list.slice(0, 300).map(i => html`<${ItemRow} item=${i} />`)}</div>` : html`<${Empty} title="該当する資料はありません" text="絞り込みを変えるか、新しく追加してください。" />`}
      ${list.length > 300 && html`<p class="muted small mt">先頭の300件を表示しています。検索で絞り込んでください。</p>`}
    </section>
  </div>`
}
