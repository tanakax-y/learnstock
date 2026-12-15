import { html, useState, useEffect, useRef, useStore, useEvent, useRun, Icon, TopBar, Spinner, ItemRow, toast, go, copyText } from '../ui.js'
import * as store from '../store.js'
import { addItem, parseFile } from '../ingest.js'
import { processQueue, queue } from '../pipeline.js'
import { AddTermModal } from './terms.js'
import { ITEM_KINDS, isUrl, firstUrl, settings, aiReady } from '../model.js'

const after = () => { if (settings().autoProcess && aiReady()) processQueue({ auto: true }) }

export function Add() {
  useStore()
  const [url, setUrl] = useState('')
  const [urlText, setUrlText] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [source, setSource] = useState('')
  const [kind, setKind] = useState('article')
  const [term, setTerm] = useState(false)
  const [drag, setDrag] = useState(false)
  const [busy, run] = useRun()
  const [recent, setRecent] = useState([])
  const fileRef = useRef(null)
  const done = items => { setRecent(r => [...items, ...r].slice(0, 8)); after() }

  const addUrl = e => { e.preventDefault(); const { item, duplicate } = addItem({ url: url.trim(), text: urlText.trim(), via: 'manual' }); toast(duplicate ? 'すでにストックにあります' : 'ストックしました'); setUrl(''); setUrlText(''); done([item]) }
  const addText = e => { e.preventDefault(); const { item } = addItem({ title, text, source, kind, via: 'manual', url: firstUrl(source) }); toast('ストックしました'); setTitle(''); setText(''); setSource(''); done([item]) }
  const addFiles = files => run('files', async () => {
    const out = []
    for (const f of files) {
      if (/\.json$/i.test(f.name)) {
        const data = JSON.parse(await f.text())
        const n = await store.importAll(data)
        toast(`${n}件を読み込みました`)
        continue
      }
      const p = await parseFile(f)
      if (!p.text || p.text.length < 30) { toast(`${f.name}: 本文がありませんでした`, 'err'); continue }
      out.push(addItem({ title: p.title, text: p.text, kind: p.kind, via: 'import', source: 'ファイル', published_at: p.published_at || null }).item)
    }
    if (out.length) { toast(`${out.length}件をストックしました`); done(out) }
  })

  return html`<div>
    <${TopBar} title="追加" sub="URL・本文・ファイル・気になる言葉。ほかのアプリからの「共有」もここに届きます" />
    <div class="grid g2">
      <form class="card stack" onSubmit=${addUrl}>
        <h2>URL から</h2>
        <input class="input" type="url" placeholder="https://www.nikkei.com/… YouTube も可" value=${url} onInput=${e => setUrl(e.target.value)} aria-label="URL" />
        <details class="more"><summary class="small">有料記事など、本文も貼り付ける</summary><textarea class="textarea mt" placeholder="本文（任意）" value=${urlText} onInput=${e => setUrlText(e.target.value)} aria-label="本文"></textarea></details>
        <button class="btn primary" disabled=${!isUrl(url)}><${Icon} name="add" />ストック</button>
        <p class="hint">本文の取得は Supabase の ls-fetch（またはリーダープロキシ）経由です。YouTube は Gemini を選ぶと動画から直接要約できます。</p>
      </form>

      <div class=${'card stack'} style=${drag ? 'outline:3px dashed var(--accent)' : ''}
        onDragOver=${e => { e.preventDefault(); setDrag(true) }} onDragLeave=${() => setDrag(false)}
        onDrop=${e => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]) }}>
        <h2>ファイルから</h2>
        <p class="small">Markdown・HTML・テキスト・字幕（VTT/SRT）。YouTube や NewsPicks の文字起こし、AI に作らせた調査レポート（Google Drive の HTML など）を複数まとめて。</p>
        <input ref=${fileRef} type="file" multiple accept=".md,.markdown,.txt,.html,.htm,.vtt,.srt,.json,text/*" style="display:none" onChange=${e => { addFiles([...e.target.files]); e.target.value = '' }} />
        <button class="btn" disabled=${busy} onClick=${() => fileRef.current.click()}>${busy ? html`<${Spinner} />` : html`<${Icon} name="upload" />`}ファイルを選ぶ</button>
        <p class="hint">PC はここへドラッグ＆ドロップ。iPhone は「ファイル」アプリ経由で Google Drive からも選べます。LearnStock の書き出し（JSON）もここで読み込めます。</p>
      </div>

      <form class="card stack" onSubmit=${addText}>
        <h2>本文を貼り付け</h2>
        <input class="input" placeholder="タイトル（空なら AI が付けます）" value=${title} onInput=${e => setTitle(e.target.value)} aria-label="タイトル" />
        <div class="row nowrap">
          <input class="input grow" placeholder="出典（例: NewsPicks、Gartner、URL）" value=${source} onInput=${e => setSource(e.target.value)} aria-label="出典" />
          <select class="select" style="width:auto" value=${kind} onChange=${e => setKind(e.target.value)} aria-label="種類">${Object.entries(ITEM_KINDS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>
        </div>
        <textarea class="textarea" style="min-height:160px" placeholder="記事・文字起こし・メモの本文" value=${text} onInput=${e => setText(e.target.value)} aria-label="本文"></textarea>
        <button class="btn primary" disabled=${text.trim().length < 30}><${Icon} name="add" />ストック</button>
      </form>

      <div class="card stack">
        <h2>気になる言葉</h2>
        <p class="small">ニュースで見かけた言葉・フレームワーク・英単語を、背景や関連語ごとワード帳へ。</p>
        <button class="btn" onClick=${() => setTerm(true)}><${Icon} name="sparkles" />言葉を調べて追加</button>
        <div class="sep"></div>
        <h2>ほかのアプリから送る</h2>
        <ul class="small" style="padding-left:1.2em;margin:0">
          <li><b>iPhone</b>: 共有シートの「LearnStock に送る」ショートカット（日経・SmartNews・LINE・YouTube・NewsPicks から）</li>
          <li><b>メール</b>: 自分宛ての <code>+learn</code> アドレスに転送 → Gmail の Apps Script が取り込み</li>
          <li><b>Google Drive</b>: 「LearnStock 取り込み」フォルダに置くだけ</li>
          <li><b>PC</b>: ブックマークレット</li>
        </ul>
        <a class="btn sm" href="#/settings?sec=share">設定方法を見る</a>
      </div>
    </div>
    ${recent.length > 0 && html`<section class="card mt"><h2>いま追加したもの</h2><div class="list mt">${recent.map(i => { const it = store.get('items', i.id); return it && html`<${ItemRow} item=${it} />` })}</div></section>`}
    ${term && html`<${AddTermModal} onClose=${() => setTerm(false)} />`}
  </div>`
}

/** 共有で届いたとき（#/share?url=…&title=…&text=…） */
export function Share({ query }) {
  useStore()
  const q = useEvent('ls-queue', queue)
  const [id, setId] = useState(null)
  const [dup, setDup] = useState(false)
  useEffect(() => {
    const key = 'ls-share:' + location.hash
    const prev = sessionStorage.getItem(key)
    if (prev) { setId(prev); return }
    const rawText = query.get('text') || ''
    const url = query.get('url') || firstUrl(rawText)
    const body = rawText.replace(url, '').trim()
    if (!url && body.length < 30) return
    const { item, duplicate } = addItem({ url, title: query.get('title') || '', text: body.length > 300 ? body : '', note: body.length <= 300 ? body : '', via: query.get('via') || 'share' })
    sessionStorage.setItem(key, item.id)
    setId(item.id); setDup(duplicate)
    after()
  }, [])
  const item = id && store.get('items', id)
  return html`<div>
    <${TopBar} title="ストックしました" sub=${dup ? 'すでにストックにありました' : '共有から届きました'} />
    ${item ? html`<section class="card"><${ItemRow} item=${item} />
      ${q.running && q.current === item.id && html`<p class="row small mt"><${Spinner} />${q.step}</p>`}
    </section>` : html`<p class="muted">共有された内容に URL や本文が見つかりませんでした。</p>`}
    <div class="row mt">
      ${item && html`<a class="btn primary" href=${'#/item/' + item.id}>開く</a>`}
      <a class="btn" href="#/today">今日へ</a>
      <a class="btn ghost" href="#/add">続けて追加</a>
    </div>
  </div>`
}
export { copyText }
