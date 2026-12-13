import { html, useState, useRun, Icon, TopBar, Markdown, Spinner, Empty } from '../ui.js'
import * as store from '../store.js'
import { askStock } from '../pipeline.js'
import { aiReady, fmtDate } from '../model.js'

export function Ask() {
  const [q, setQ] = useState('')
  const [log, setLog] = useState([])
  const [busy, run] = useRun()
  const submit = e => {
    e.preventDefault()
    const question = q.trim()
    if (!question) return
    run('ask', async () => { const r = await askStock(question); setLog(l => [{ question, ...r }, ...l]); setQ('') })
  }
  const saveNote = r => {
    const it = store.insert('items', { kind: 'note', title: `Q: ${r.question}`, source: 'ストックへの質問', via: 'manual', captured_at: new Date().toISOString(), status: 'queued', state: 'new', summary: null, tags: [], topic_ids: [], term_ids: [], importance: 3, note: '' })
    store.putBody(it.id, `# ${r.question}\n\n${r.answer_md}`)
  }
  return html`<div>
    <${TopBar} title="ストックに質問" sub="これまでに集めた資料と言葉をもとに AI が答えます（出典つき）" />
    <form class="card stack" onSubmit=${submit}>
      <textarea class="textarea" style="min-height:90px" placeholder="例: AI エージェントの導入で、企業がつまずきやすい点は？ / RAG とファインチューニングはどう使い分ける？" value=${q} onInput=${e => setQ(e.target.value)} aria-label="質問"></textarea>
      <button class="btn primary" disabled=${!aiReady() || busy || !q.trim()}>${busy ? html`<${Spinner} />考えています…` : html`<${Icon} name="ask" />質問する`}</button>
      ${!aiReady() && html`<p class="note warn">AI が未接続です（<a href="#/settings">設定</a>）。</p>`}
    </form>
    ${log.length === 0 && html`<${Empty} title="知識を引き出す" text="ストックが増えるほど、答えが自分の学びに沿ったものになります。" />`}
    ${log.map(r => html`<section class="card mt">
      <h2 class="mb">${r.question}</h2>
      <${Markdown} text=${r.answer_md} />
      <div class="sep"></div>
      <div class="qa-src"><b>参照した資料</b><ol>${r.sources.filter(s => (r.used || []).map(Number).includes(s.i) || !(r.used || []).length).map(s => html`<li value=${s.i}>${s.id ? html`<a href=${'#/item/' + s.id}>${s.title}</a>` : html`<a href=${'#/term/' + s.term}>${s.title}</a>`} <span class="muted">${fmtDate(s.date)}</span></li>`)}</ol></div>
      ${r.followups?.length > 0 && html`<div class="chips mt">${r.followups.map(f => html`<button class="chip" onClick=${() => setQ(f)}>${f}</button>`)}</div>`}
      <button class="btn sm ghost mt" onClick=${() => saveNote(r)}><${Icon} name="add" />この答えをメモとしてストック</button>
    </section>`)}
  </div>`
}
