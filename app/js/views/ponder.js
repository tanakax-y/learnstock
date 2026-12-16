// 問い・要点を深める: 保存した「考えを深める問い」や「要点」ごとに、自分の考え・AI の仮説・壁打ち・結論を残す
import { html, useState, useEffect, useRef, useStore, useRun, Icon, TopBar, Markdown, Spinner, Empty, toast, go } from '../ui.js'
import * as store from '../store.js'
import { savePonder, patchPonder, ponderHypothesis, ponderSend, ponderConclude, addQuestionHypothesis, regenerateQuestions } from '../pipeline.js'
import { profileText } from '../profile.js'
import { aiReady, relTime } from '../model.js'

export const PONDER_TYPES = { question: '問い', point: '要点' }
const ponders = () => store.where('creations', c => c.kind === 'ponder' && c.data)

/** 一覧 */
export function PonderList({ query }) {
  useStore()
  const [filter, setFilter] = useState(query.get('type') || 'all')
  const [text, setText] = useState('')
  const all = ponders().sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
  const list = filter === 'all' ? all : all.filter(c => c.data.type === filter)
  const add = e => {
    e.preventDefault()
    if (!text.trim()) return
    const row = savePonder({ type: 'question', text })
    setText('')
    go('/ponder/' + row.id)
  }
  return html`<div>
    <${TopBar} title="問い・要点" sub="保存した問いと要点。自分の考えを書き、AI の仮説や壁打ちで深めます" />
    <form class="card row nowrap mb" onSubmit=${add}>
      <input class="input grow" placeholder="自分の問いを追加（例: うちの部署で AI エージェントに任せられる仕事は？）" value=${text} onInput=${e => setText(e.target.value)} aria-label="新しい問い" />
      <button class="btn primary" disabled=${!text.trim()}><${Icon} name="add" />追加</button>
    </form>
    <div class="chips mb">
      ${[['all', 'すべて'], ['question', '問い'], ['point', '要点']].map(([k, l]) => html`<button class=${'chip' + (filter === k ? ' on' : '')} onClick=${() => setFilter(k)}>${l} ${k === 'all' ? all.length : all.filter(c => c.data.type === k).length}</button>`)}
    </div>
    ${list.length === 0 ? html`<${Empty} title="まだ保存していません" text="資料の「要約」タブで、要点や「考えを深める問い」の ☆ を押すとここに集まります。" />` : html`<section class="card"><div class="list">
      ${list.map(c => {
        const d = c.data, it = c.ref_id ? store.get('items', c.ref_id) : null
        return html`<a class="li" href=${'#/ponder/' + c.id}>
          <div class="li-meta">
            <span class=${'chip ' + (d.type === 'point' ? 'sea' : 'brown')}>${PONDER_TYPES[d.type]}</span>
            ${d.my_view?.trim() && html`<span>自分の考えあり</span>`}
            ${d.hypothesis && html`<span>${d.type === 'point' ? '掘り下げ' : '仮説'}あり</span>`}
            ${d.chat?.length > 0 && html`<span>壁打ち ${Math.ceil(d.chat.length / 2)}回</span>`}
            ${d.conclusion_md && html`<span>結論あり</span>`}
            <span>${relTime(c.updated_at)}</span>
          </div>
          <div class="li-title">${d.text}</div>
          ${it && html`<div class="small muted">${it.title}</div>`}
        </a>`
      })}
    </div></section>`}
  </div>`
}

/** 1つの問い・要点 */
export function PonderView({ params, query }) {
  useStore()
  const c = store.get('creations', params.id)
  const [busy, run] = useRun()
  const [view, setView] = useState(c?.data?.my_view || '')
  const [msg, setMsg] = useState('')
  const [pending, setPending] = useState('')
  const chatEnd = useRef(null)
  const input = useRef(null)
  // 要約タブの「AIの仮説」「壁打ち」から来たとき
  useEffect(() => {
    if (!c) return
    const act = query.get('do')
    if (act === 'hyp' && !c.data.hypothesis && aiReady()) run('hyp', () => ponderHypothesis(c.id))
    if (act === 'chat') setTimeout(() => input.current?.focus(), 50)
  }, [params.id])
  useEffect(() => { if (pending || c?.data?.chat?.length) chatEnd.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [c?.data?.chat?.length, pending])
  if (!c || c.kind !== 'ponder') return html`<${Empty} title="見つかりません" text="削除されたか、まだ同期されていません。"><a class="btn" href="#/ponder">問い・要点へ</a><//>`
  const d = c.data, it = c.ref_id ? store.get('items', c.ref_id) : null
  const isPoint = d.type === 'point'
  const saveView = () => { if (view !== (d.my_view || '')) { patchPonder(c.id, { my_view: view }); toast('自分の考えを保存しました') } }
  const send = () => {
    const m = msg.trim()
    if (!m || busy) return
    saveView()
    setMsg(''); setPending(m)
    run('chat', async () => { try { await ponderSend(c.id, m) } catch (e) { setMsg(m); throw e } finally { setPending('') } })
  }
  const del = () => { if (confirm(`この${PONDER_TYPES[d.type]}と、書いた考え・壁打ちを削除しますか？`)) { store.remove('creations', c.id); go('/ponder') } }
  const h = d.hypothesis
  // 保存済みの会話のうち、送信直後で AI の返事待ちのものは pending として出す
  const chat = (d.chat || []).filter((m, i, arr) => !(pending && i === arr.length - 1 && m.role === 'user' && m.text === pending))

  return html`<div class="stack" style="gap:16px">
    <${TopBar} title=${PONDER_TYPES[d.type]} sub=${'保存 ' + relTime(c.created_at)} backTo="">
      <button class="icon-btn" onClick=${del} aria-label="削除" title="削除"><${Icon} name="trash" /></button>
    <//>
    <section class="card">
      <p class="tldr">${d.text}</p>
      ${it && html`<p class="small mt">出典: <a href=${'#/item/' + it.id}>${it.title}</a></p>`}
    </section>

    <section class="card">
      <h2 class="mb">自分の考え</h2>
      <textarea class="textarea" style="min-height:120px" value=${view} onInput=${e => setView(e.target.value)} onBlur=${saveView} placeholder=${isPoint ? 'この要点について思うこと・自分の仕事への当てはめ・疑問など' : 'まず自分なりの答えを書いてみる（箇条書きでも OK）'} aria-label="自分の考え"></textarea>
      <div class="row mt"><button class="btn sm" onClick=${saveView}>保存</button><span class="hint">AI の仮説や壁打ちは、ここに書いた考えを踏まえて返します。</span></div>
    </section>

    <section class="card">
      <div class="row spread mb"><h2>${isPoint ? 'AI の掘り下げ' : 'AI の仮説'}</h2>
        <button class=${'btn sm ' + (h ? 'ghost' : 'primary')} disabled=${!aiReady() || busy} onClick=${() => { saveView(); run('hyp', () => ponderHypothesis(c.id), h ? '作り直しました' : '') }}>${busy === 'hyp' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}${h ? '作り直す' : isPoint ? '掘り下げてもらう' : '仮説の回答を作る'}</button>
      </div>
      ${!aiReady() && html`<p class="note warn">AI が未接続です（<a href="#/settings">設定</a>）。</p>`}
      ${busy === 'hyp' && !h && html`<p class="row muted"><${Spinner} /> 考えています…</p>`}
      ${!h && busy !== 'hyp' && aiReady() && html`<p class="small muted">${isPoint ? '背景・反対の見方・仕事への効き方を AI が掘り下げます。' : '自分の考えを書いてから作ると、良い点と見落としも指摘します。'}</p>`}
      ${h && html`<div class="stack">
        <${Markdown} text=${h.answer_md} />
        ${h.assumptions?.length > 0 && html`<div><b class="small">前提</b><ul class="mt">${h.assumptions.map(x => html`<li>${x}</li>`)}</ul></div>`}
        ${h.counterpoints?.length > 0 && html`<div class="why"><b class="small">反対の見方・弱点</b><ul class="mt" style="margin-top:4px">${h.counterpoints.map(x => html`<li>${x}</li>`)}</ul></div>`}
        ${h.next_questions?.length > 0 && html`<div><b class="small">さらに考える問い</b>（押すと壁打ちに入れます）<div class="chips mt">${h.next_questions.map(q => html`<button class="chip" onClick=${() => { setMsg(q); input.current?.focus() }}>${q}</button>`)}</div></div>`}
        <p class="hint">AI の回答は仮説です。誤りを含むことがあります。</p>
      </div>`}
    </section>

    <section class="card">
      <h2 class="mb">壁打ち</h2>
      ${chat.length === 0 && !pending && html`<p class="small muted mb">考えをぶつけると、AI が良い点・弱い点・別の見方を返し、次の問いを投げかけます。</p>`}
      <div class="ponder-chat">
        ${chat.map(m => html`<div class=${'ponder-msg ' + m.role}>${m.role === 'ai' ? html`<${Markdown} text=${m.text} />` : m.text}</div>`)}
        ${pending && html`<div class="ponder-msg user">${pending}</div><div class="ponder-msg ai"><span class="row muted"><${Spinner} /> 考えています…</span></div>`}
        <div ref=${chatEnd}></div>
      </div>
      <textarea ref=${input} class="textarea mt" style="min-height:80px" value=${msg} onInput=${e => setMsg(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() } }} placeholder="自分の考えや疑問をぶつける（Ctrl＋Enter で送信）" aria-label="壁打ちの発言"></textarea>
      <div class="row mt">
        <button class="btn primary" disabled=${!aiReady() || busy || !msg.trim()} onClick=${send}>${busy === 'chat' ? html`<${Spinner} />` : html`<${Icon} name="ask" />`}送る</button>
        ${d.chat?.length >= 2 && html`<button class="btn sm ghost" disabled=${!aiReady() || busy} onClick=${() => run('sum', () => ponderConclude(c.id), '結論をまとめました')}>${busy === 'sum' ? html`<${Spinner} />` : html`<${Icon} name="check" />`}ここまでを結論にまとめる</button>`}
      </div>
    </section>

    ${d.conclusion_md && html`<section class="card">
      <h2 class="mb">今の結論</h2>
      <${Markdown} text=${d.conclusion_md} />
      <p class="hint mt">${relTime(d.conclusion_at)} にまとめました。壁打ちを続けたら、もう一度まとめ直せます。</p>
    </section>`}
  </div>`
}

/** 要約タブの要点・問いの横に置く操作（hypothesisMd: 要約タブで見ている仮説。保存時に引き継ぐ） */
export function PonderActions({ itemId, type, text, hypothesisMd = '' }) {
  useStore()
  const saved = store.find('creations', c => c.kind === 'ponder' && c.ref_id === itemId && c.data?.type === type && c.data?.text === text)
  const open = (act = '') => { const row = savePonder({ itemId, type, text, hypothesisMd }); go('/ponder/' + row.id + (act ? '?do=' + act : '')) }
  const save = () => { if (saved) return open(); savePonder({ itemId, type, text, hypothesisMd }); toast(`${PONDER_TYPES[type]}を保存しました`) }
  const star = html`<button class=${'ponder-star' + (saved ? ' on' : '')} onClick=${save} aria-label=${saved ? '保存済み（開く）' : '保存'} title=${saved ? '保存済み・押すと開きます' : '保存'}><${Icon} name="star" /></button>`
  if (type === 'point') return star
  return html`<span class="ponder-acts">${star}
    <button class="btn sm ghost" onClick=${() => open('chat')}><${Icon} name="ask" />壁打ち</button>
  </span>`
}

/** 要約タブの「考えを深める問い」1つ分: 問い・操作・折りたたみの AI の仮説（何案でも） */
export function SummaryQuestion({ item, i }) {
  const q = item.summary.questions[i]
  const hyps = item.summary.q_hyps?.[i] || []
  const [open, setOpen] = useState(false)
  const [k, setK] = useState(0)
  const [busy, run] = useRun()
  const cur = Math.min(k, Math.max(0, hyps.length - 1))
  const md = hyps[cur] || ''
  const more = () => run('alt', async () => { const n = await addQuestionHypothesis(item.id, i); setK(n) }, hyps.length ? '別の回答を作りました' : '仮説を作りました')
  return html`<div class="ponder-q">
    <p>${q}</p>
    <${PonderActions} itemId=${item.id} type="question" text=${q} hypothesisMd=${md} />
    <details class="more qhyp" open=${open} onToggle=${e => setOpen(e.currentTarget.open)}>
      <summary>AIの仮説${hyps.length > 1 ? `（${hyps.length}案）` : ''}</summary>
      ${hyps.length === 0 ? html`<p class="small muted mt">${busy ? '考えています…' : 'この資料には、まだ仮説がありません（仮説を作る前に整理した資料です）。'}</p>`
        : html`<div class="mt">
          ${hyps.length > 1 && html`<div class="row qhyp-pager">
            <button class="icon-btn" disabled=${cur === 0} onClick=${() => setK(cur - 1)} aria-label="前の仮説"><${Icon} name="back" /></button>
            <span class="small num">仮説 ${cur + 1} / ${hyps.length}</span>
            <button class="icon-btn" disabled=${cur >= hyps.length - 1} onClick=${() => setK(cur + 1)} aria-label="次の仮説"><${Icon} name="next" /></button>
          </div>`}
          <${Markdown} text=${md} />
        </div>`}
      <div class="row mt">
        <button class="btn sm" disabled=${!aiReady() || busy} onClick=${more}>${busy ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}${hyps.length ? '別の回答を作る' : '仮説を作る'}</button>
        ${md && html`<button class="btn sm ghost" onClick=${() => { const row = savePonder({ itemId: item.id, type: 'question', text: q, hypothesisMd: md }); go('/ponder/' + row.id + '?do=chat') }}><${Icon} name="ask" />この仮説で壁打ち</button>`}
      </div>
      ${md && html`<p class="hint mt">AI の仮説です。誤りを含むことがあります。</p>`}
    </details>
  </div>`
}

/** #/ponder は一覧、#/ponder/:id は1件 */
export function Ponder(props) { return props.params.id ? html`<${PonderView} ...${props} />` : html`<${PonderList} ...${props} />` }

/** 要約タブの「考えを深める問い」の枠（問いの一覧と「自分向けに問いを作り直す」） */
export function QuestionsSection({ item }) {
  const [busy, run] = useRun()
  const qs = item.summary?.questions || []
  const hasProfile = !!profileText()
  const redo = () => {
    if (qs.length && !confirm(`今の「あなたについて」を踏まえて、問いと仮説を作り直しますか？\n今の問い・足した仮説は置き換わります（☆ で保存した問いは「問い・要点」に残ります）。`)) return
    run('redo', () => regenerateQuestions(item.id), '問いを作り直しました')
  }
  return html`<section class="card flat">
    <h3>考えを深める問い</h3>
    ${qs.length > 0 ? html`<div class="ponder-qs mt">${qs.map((x, i) => html`<${SummaryQuestion} key=${x} item=${item} i=${i} />`)}</div>`
      : html`<p class="small muted mt">${busy ? '問いを作っています…' : 'この資料には、まだ問いがありません。'}</p>`}
    <div class="row mt">
      <button class="btn sm" disabled=${!aiReady() || busy} onClick=${redo}>${busy === 'redo' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}${qs.length ? '自分向けに問いを作り直す' : '問いを作る'}</button>
      ${!hasProfile && html`<span class="hint"><a href="#/settings?sec=me">設定の「あなたについて」</a>に仕事や関心を書くと、あなた向けの問いになります。</span>`}
    </div>
    ${qs.length > 0 && html`<p class="hint mt">「AIの仮説」を開くと整理のときに作った仮説が読めます。「別の回答を作る」で違う見方の仮説を足せます。☆ で保存、「壁打ち」で AI と考えを深められます（<a href="#/ponder">問い・要点</a>に集まります）。</p>`}
  </section>`
}
