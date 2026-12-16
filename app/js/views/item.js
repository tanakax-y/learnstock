import { html, useState, useEffect, useStore, useEvent, useAsync, useRun, Icon, Markdown, Empty, Tabs, TopBar, StateBadge, Spinner, toast, go } from '../ui.js'
import * as store from '../store.js'
import { processItem, queue } from '../pipeline.js'
import { setItemState, toggleLater, archiveItem, deleteItem, topicPath } from '../actions.js'
import { relatedItems, topicTimeline } from '../related.js'
import { QuizRunner } from './review.js'
import { CreatePanel } from './create.js'
import { PonderActions, SummaryQuestion } from './ponder.js'
import { log } from '../gamify.js'
import { stage, STAGE_LABEL } from '../srs.js'
import { ITEM_KINDS, ITEM_REL, TERM_KINDS, VIA, aiReady, isYouTube, fmtDate, itemDate, relTime } from '../model.js'

export function ItemView({ params, query }) {
  useStore()
  const q = useEvent('ls-queue', queue)
  const [tab, setTab] = useState(query.get('tab') || 'summary')
  const [busy, run] = useRun()
  const item = store.get('items', params.id)
  useEffect(() => {
    if (!item) return
    if (!item.opened_at) store.patch('items', item.id, { opened_at: new Date().toISOString() })
    // 学習履歴用に「開いた」を残す（同じ資料は30分に1回まで）
    const last = store.where('activity', a => a.type === 'item_viewed' && a.ref_id === item.id).reduce((m, a) => a.occurred_at > m ? a.occurred_at : m, '')
    if (!last || Date.now() - new Date(last) > 30 * 60e3) log('item_viewed', { ref_id: item.id, ref_table: 'items', xp: 0 })
  }, [params.id])
  if (!item) return html`<${Empty} title="資料が見つかりません" text="削除されたか、まだ同期されていません。"><a class="btn" href="#/library">ライブラリへ</a><//>`
  const s = item.summary || {}
  const cards = store.where('cards', c => c.item_id === item.id)
  const terms = (item.term_ids || []).map(id => store.get('terms', id)).filter(Boolean)
  const rel = relatedItems(item)
  const ready = item.status === 'ready'
  const tabs = [
    { key: 'summary', label: '要約' }, { key: 'body', label: '原文' },
    { key: 'terms', label: '用語', count: terms.length }, { key: 'quiz', label: 'クイズ', count: cards.length },
    { key: 'links', label: 'つながり', count: rel.length }, { key: 'create', label: '生成' }, { key: 'note', label: 'メモ' },
  ]
  const st = item.state || 'new'
  return html`<div>
    <${TopBar} title="" backTo="">
      ${item.url && html`<a class="btn sm" href=${item.url} target="_blank" rel="noopener noreferrer"><${Icon} name="external" />元の記事</a>`}
      <button class=${'icon-btn' + (item.later ? ' on' : '')} onClick=${() => toggleLater(item)} aria-label="あとでじっくり" title="あとでじっくり"><${Icon} name="later" /></button>
      <button class="icon-btn" onClick=${() => { if (confirm('この資料と、まだ解いていないカードを削除しますか？')) { deleteItem(item); toast('削除しました'); go('/library') } }} aria-label="削除"><${Icon} name="trash" /></button>
    <//>
    <div class="li-meta mb">
      ${item.source && html`<span class="chip sea">${item.source}</span>`}
      <span>${ITEM_KINDS[item.kind]}</span><span>公開 ${fmtDate(item.published_at) || '不明'}</span><span>追加 ${relTime(item.captured_at)}（${VIA[item.via] || item.via}）</span>
      <${StateBadge} item=${item} />
      ${item.est_minutes && html`<span>原文 ${item.est_minutes}分</span>`}
      ${item.importance && html`<span title="重要度">${'★'.repeat(item.importance)}<span style="opacity:.25">${'★'.repeat(5 - item.importance)}</span></span>`}
    </div>
    <h1 style="font-size:clamp(21px,3.2vw,30px);line-height:1.35;margin-bottom:12px">${item.title || item.url || '（無題）'}</h1>

    ${!ready && html`<section class=${'card mb ' + (item.status === 'error' ? '' : 'sea')}>
      ${item.status === 'error' ? html`<p class="note bad">${item.error}</p>` : html`<p class="row">${item.status === 'processing' ? html`<${Spinner} /> ${q.current === item.id ? q.step : 'AI が整理中です'}` : 'AI の整理待ちです'}</p>`}
      ${item.status !== 'processing' && html`<div class="row mt"><button class="btn primary" disabled=${!aiReady() || busy} onClick=${() => run('p', () => processItem(item.id), '整理しました')}>${busy === 'p' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}いま整理する</button>${!aiReady() && html`<a href="#/settings" class="small">AI を接続</a>`}</div>`}
    </section>`}

    ${ready && html`<div class="row mb">
      ${[['skimmed', '要約を読んだ'], ['read', '読了'], ['studied', '学習済']].map(([k, l]) => html`<button class=${'btn sm' + (st === k ? ' deep' : '')} onClick=${() => setItemState(item, k)}><${Icon} name="check" />${l}</button>`)}
      ${st !== 'archived' ? html`<button class="btn sm ghost" onClick=${() => archiveItem(item)}><${Icon} name="archive" />アーカイブ</button>` : html`<button class="btn sm ghost" onClick=${() => store.patch('items', item.id, { state: 'new' })}>アーカイブから戻す</button>`}
      <button class="btn sm ghost" disabled=${!aiReady() || busy} title=${aiReady() ? '今の原文と設定で、要約・用語・クイズを作り直します' : '設定で AI を接続してください'} onClick=${() => {
        if (!confirm('要約を作り直しますか？\nまだ解いていないクイズ・つながり・年表も作り直します（解いたクイズは残ります）。')) return
        run('re', () => processItem(item.id), '要約を作り直しました')
      }}>${busy === 're' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}要約を作り直す</button>
    </div>`}

    <${Tabs} tabs=${tabs} value=${tab} onChange=${setTab} />
    ${tab === 'summary' && html`<${SummaryTab} item=${item} s=${s} />`}
    ${tab === 'body' && html`<${BodyTab} item=${item} />`}
    ${tab === 'terms' && html`<${TermsTab} item=${item} terms=${terms} />`}
    ${tab === 'quiz' && html`<${QuizTab} item=${item} cards=${cards} />`}
    ${tab === 'links' && html`<${LinksTab} item=${item} rel=${rel} />`}
    ${tab === 'create' && html`<${CreatePanel} refObj=${{ type: 'item', id: item.id }} />`}
    ${tab === 'note' && html`<${NoteTab} item=${item} />`}
  </div>`
}

function SummaryTab({ item, s }) {
  if (!s.tldr) return html`<p class="muted">まだ要約がありません。</p>`
  const topics = (item.topic_ids || []).map(id => store.get('topics', id)).filter(Boolean)
  return html`<div class="stack" style="gap:16px">
    <section class="card">
      <p class="tldr">${s.tldr}</p>
      ${s.short && html`<p class="mt" style="white-space:pre-line;line-height:1.8">${s.short}</p>`}
    </section>
    ${s.points?.length > 0 && html`<section class="card"><h2 class="mb">要点</h2><ol class="points ponderable">${s.points.map(p => html`<li><span>${p}</span><${PonderActions} itemId=${item.id} type="point" text=${p} /></li>`)}</ol><p class="hint mt">☆ で要点を保存すると「問い・要点」で考えを深められます。</p></section>`}
    ${s.why_it_matters && html`<div class="why"><b class="small">なぜ重要か</b><p class="mt" style="margin-top:4px">${s.why_it_matters}</p></div>`}
    ${s.detail_md && html`<details class="more" open=${innerWidth > 900}><summary>詳しい要約</summary><${Markdown} text=${s.detail_md} /></details>`}
    ${s.questions?.length > 0 && html`<section class="card flat"><h3>考えを深める問い</h3><div class="ponder-qs mt">${s.questions.map((x, i) => html`<${SummaryQuestion} key=${x} item=${item} i=${i} />`)}</div><p class="hint mt">「AIの仮説」を開くと整理のときに作った仮説が読めます。「別の回答を作る」で違う見方の仮説を足せます。☆ で保存、「壁打ち」で AI と考えを深められます（<a href="#/ponder">問い・要点</a>に集まります）。</p></section>`}
    <div class="chips">
      ${topics.map(t => html`<a class="chip on" href=${'#/topic/' + t.id}>${topicPath(t.id).map(x => x.name).join(' › ')}</a>`)}
      ${(item.tags || []).map(t => html`<a class="chip" href=${'#/library?q=' + encodeURIComponent(t)}>#${t}</a>`)}
    </div>
    ${item.ai_meta && html`<p class="hint">整理: ${item.ai_meta.provider} ${item.ai_meta.model || ''}${item.ai_meta.truncated ? '（本文が長いため前半のみで整理）' : ''}　AI の要約は誤りを含むことがあります。重要な判断は原文で確認してください。</p>`}
  </div>`
}

function BodyTab({ item }) {
  const [ver, setVer] = useState(0)
  const body = useAsync(() => store.getBody(item.id), [item.id, ver])
  const [text, setText] = useState('')
  const [busy, run] = useRun()
  if (body.loading) return html`<p class="row muted"><${Spinner} /> 読み込み中</p>`
  const t = body.value?.text
  return html`<div class="stack">
    ${t && item.ai_meta?.transcript && html`<p class="hint">この原文は AI（Gemini）が動画から書き起こしたものです。聞き間違いや抜けを含むことがあります。</p>`}
    ${t ? html`<section class="card"><div class="bodytext">${t}</div></section>` : html`<p class="muted">本文は保存されていません。${item.url && !isYouTube(item.url) ? '有料記事やログインが必要なページは、本文をコピーして貼り付けてください。' : ''}</p>`}
    ${!t && isYouTube(item.url) && html`<div class="row"><button class="btn primary" disabled=${!aiReady() || busy || item.status === 'processing'} onClick=${() => run('tr', async () => {
        await processItem(item.id); setVer(v => v + 1)
      }, '文字起こしして整理し直しました')}>${busy === 'tr' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}動画から文字起こしして整理し直す</button>
      <span class="small muted">Gemini が動画を見て書き起こします（長い動画は数分かかります）</span></div>`}
    <details class="more" open=${!t}>
      <summary>${t ? '本文を差し替える' : '本文を貼り付ける'}</summary>
      <textarea class="textarea mt" placeholder="本文をここに貼り付け" value=${text} onInput=${e => setText(e.target.value)} aria-label="本文"></textarea>
      <div class="row mt"><button class="btn primary" disabled=${text.trim().length < 50 || busy} onClick=${() => run('save', async () => {
        store.putBody(item.id, text.trim())
        store.patch('items', item.id, { status: 'queued', error: '', ai_meta: { ...item.ai_meta, transcript: false } })
        setText(''); setVer(v => v + 1)
        if (aiReady()) await processItem(item.id)
      }, '保存して整理しました')}>${busy === 'save' ? html`<${Spinner} />` : ''}保存して整理し直す</button></div>
    </details>
  </div>`
}

function TermsTab({ item, terms }) {
  if (!terms.length) return html`<p class="muted">この資料から取り出した用語はまだありません。</p>`
  return html`<div class="grid g2">${terms.map(t => {
    const ctx = (t.contexts || []).find(c => c.item_id === item.id)
    return html`<a class="term-card" href=${'#/term/' + t.id}>
      <div class="row spread"><b>${t.name}</b><span class="chip">${TERM_KINDS[t.kind] || ''}</span></div>
      <p>${t.kind === 'english' ? t.meaning_ja : t.definition}</p>
      ${ctx && html`<p style="-webkit-line-clamp:3;color:var(--ink)"><span class="tiny" style="color:var(--brown)">この資料では：</span>${ctx.text}</p>`}
      ${(t.item_ids || []).length > 1 && html`<span class="tiny muted">ほかの ${(t.item_ids || []).length - 1} 本にも登場</span>`}
    </a>`
  })}</div>`
}

function QuizTab({ item, cards }) {
  const [on, setOn] = useState(false)
  if (!cards.length) return html`<p class="muted">この資料のクイズはまだありません。</p>`
  if (on) return html`<${QuizRunner} cards=${cards} onExit=${() => setOn(false)} />`
  const stages = { new: 0, learn: 0, young: 0, master: 0 }
  for (const c of cards) stages[stage(c)]++
  return html`<section class="card">
    <h2>この資料のクイズ <span class="num muted">${cards.length}問</span></h2>
    <div class="legend mt">${Object.entries(stages).map(([k, v]) => html`<span>${STAGE_LABEL[k]} <b class="num">${v}</b></span>`)}</div>
    <p class="small mt">解いたカードは復習スケジュールに入り、忘れかけたころに「復習」に出てきます。</p>
    <button class="btn primary block mt" onClick=${() => setOn(true)}><${Icon} name="play" />全${cards.length}問を解く</button>
  </section>`
}

function LinksTab({ item, rel }) {
  const topics = (item.topic_ids || []).map(id => store.get('topics', id)).filter(Boolean)
  return html`<div class="stack" style="gap:16px">
    <section class="card">
      <h2 class="mb">関連する資料</h2>
      ${rel.length ? html`<div class="list">${rel.map(r => html`<a class="li" href=${'#/item/' + r.item.id}>
        <div class="li-meta">${r.type ? html`<span class="chip accent">${r.dir === 'in' ? '←' : ''}${ITEM_REL[r.type] || r.type}</span>` : html`<span class="chip">近い内容</span>`}<span>${fmtDate(itemDate(r.item))}</span><span>${r.item.source}</span></div>
        <div class="li-title">${r.item.title}</div>
        ${r.reason && html`<div class="li-sub">${r.reason}</div>`}
      </a>`)}</div>` : html`<p class="muted small">まだ見つかっていません。資料が増えると自動でつながります。</p>`}
    </section>
    ${topics.map(t => {
      const rows = topicTimeline([t.id])
      const idx = rows.findIndex(r => r.kind === 'item' && r.item.id === item.id)
      const view = rows.slice(Math.max(0, idx - 4), idx + 5)
      return html`<section class="card">
        <div class="card-head"><h2>年表: ${t.name}</h2><a href=${'#/topic/' + t.id}>トピックへ ›</a></div>
        <div class="tl">${view.map(r => r.kind === 'item'
          ? html`<a class=${'tl-row item' + (r.item.id === item.id ? ' me' : '')} href=${'#/item/' + r.item.id} style="text-decoration:none;display:block"><div class="tl-date">${fmtDate(r.date)}</div><div style=${r.item.id === item.id ? 'font-weight:800' : ''}>${r.item.title}${r.item.id === item.id ? '（この資料）' : ''}</div></a>`
          : html`<div class="tl-row"><div class="tl-date">${fmtDate(r.date)}</div><div class="small">${r.event.event}</div></div>`)}</div>
      </section>`
    })}
  </div>`
}

function NoteTab({ item }) {
  const [v, setV] = useState(item.note || '')
  const save = () => { if (v !== (item.note || '')) { store.patch('items', item.id, { note: v }); toast('メモを保存しました') } }
  return html`<section class="card">
    <p class="small muted mb">読んで考えたこと・自分の仕事への当てはめ・反論などを書いておくと、記憶に残りやすくなります。</p>
    <textarea class="textarea" style="min-height:220px" value=${v} onInput=${e => setV(e.target.value)} onBlur=${save} placeholder="自分の言葉でまとめる" aria-label="メモ"></textarea>
    <div class="row mt"><button class="btn primary" onClick=${save}>保存</button></div>
  </section>`
}
