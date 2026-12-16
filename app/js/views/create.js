import { html, useState, useEffect, useStore, useRun, Icon, Markdown, Empty, TopBar, Spinner, toast, copyText, go } from '../ui.js'
import * as store from '../store.js'
import { createOnePager, createPodcast, createDeepDive, createImage, IMAGE_STYLES } from '../pipeline.js'
import { canImage, canCloudTts, cloudTts } from '../ai.js'
import { Podcast, canSpeak, stopSpeaking } from '../speech.js'
import { aiReady, fmtDate, relTime } from '../model.js'
import { INTERNAL_CREATION_KINDS } from '../profile.js'

export const CREATION_KINDS = { onepager: '一枚もの', podcast: 'ポッドキャスト', deepdive: '深掘り解説', image: '画像', weekly: '週次ふりかえり' }

/** 資料・トピックのページに置く「生成」パネル */
export function CreatePanel({ refObj }) {
  useStore()
  const [busy, run] = useRun()
  const [style, setStyle] = useState('infographic')
  const list = store.where('creations', c => !INTERNAL_CREATION_KINDS.has(c.kind) && c.ref_type === refObj.type && c.ref_id === refObj.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const ok = aiReady()
  const make = (key, fn) => run(key, async () => { const c = await fn(); go('/create/' + c.id) })
  return html`<div class="stack">
    ${!ok && html`<p class="note warn">生成には AI の接続が必要です（<a href="#/settings">設定</a>）。</p>`}
    <div class="grid g2">
      <button class="card flat" style="text-align:left;cursor:pointer" disabled=${!ok || busy} onClick=${() => make('op', () => createOnePager(refObj))}>
        <div class="row"><${Icon} name="file" /><b>一枚もの</b>${busy === 'op' && html`<${Spinner} />`}</div>
        <p class="small muted mt">数字・流れ・要点・用語を1枚の図解サマリーに。印刷・共有向き。</p>
      </button>
      <button class="card flat" style="text-align:left;cursor:pointer" disabled=${!ok || busy} onClick=${() => make('pod', () => createPodcast(refObj, 5))}>
        <div class="row"><${Icon} name="podcast" /><b>ポッドキャスト（約5分）</b>${busy === 'pod' && html`<${Spinner} />`}</div>
        <p class="small muted mt">案内役と聞き手の対話台本を作り、端末の声で再生。通勤中に聞く用。</p>
      </button>
      <button class="card flat" style="text-align:left;cursor:pointer" disabled=${!ok || busy} onClick=${() => make('dd', () => createDeepDive(refObj))}>
        <div class="row"><${Icon} name="sparkles" /><b>深掘り解説</b>${busy === 'dd' && html`<${Spinner} />`}</div>
        <p class="small muted mt">背景・仕組み・事例・反論・事実確認・今後の見立てまで。</p>
      </button>
      <div class="card flat">
        <div class="row"><${Icon} name="image" /><b>画像</b>${busy === 'img' && html`<${Spinner} />`}</div>
        <div class="row mt">
          <select class="select" style="width:auto;min-height:36px;padding:4px 10px" value=${style} onChange=${e => setStyle(e.target.value)} aria-label="画像のスタイル">
            <option value="infographic">図解（インフォグラフィック）</option><option value="metaphor">たとえの絵</option><option value="map">知の地図</option>
          </select>
          <button class="btn sm" disabled=${!ok || !canImage() || busy} onClick=${() => make('img', () => createImage(refObj, style))}>作る</button>
        </div>
        ${!canImage() && html`<p class="hint mt">画像には OpenAI か Gemini のキーが必要です。</p>`}
      </div>
    </div>
    ${list.length > 0 && html`<section class="card"><h3>作ったもの</h3><div class="list mt">${list.map(c => html`<a class="li" href=${'#/create/' + c.id}><div class="li-meta"><span class="chip sea">${CREATION_KINDS[c.kind]}</span><span>${relTime(c.created_at)}</span></div><div class="li-title">${c.title}</div></a>`)}</div></section>`}
  </div>`
}

export function OnePager({ data, source }) {
  return html`<article class="onepager">
    <header><h1>${data.title}</h1>${data.subtitle && html`<p class="op-sub">${data.subtitle}</p>`}</header>
    ${data.lead && html`<p class="op-lead">${data.lead}</p>`}
    ${data.numbers?.length > 0 && html`<div class="op-nums">${data.numbers.map(n => html`<div class="op-num"><b>${n.value}</b><span>${n.label}</span></div>`)}</div>`}
    ${data.flow?.length > 0 && html`<div class="op-flow">${data.flow.map((f, i) => html`<div class="op-step"><b>${i + 1}. ${f.step}</b>${f.text}</div>`)}</div>`}
    <div class="op-secs">${(data.sections || []).map(s => html`<section class="op-sec"><h3>${s.heading}</h3><ul>${(s.bullets || []).map(b => html`<li>${b}</li>`)}</ul></section>`)}</div>
    ${data.takeaways?.length > 0 && html`<div class="op-take"><b>持ち帰ること</b><ol>${data.takeaways.map(t => html`<li>${t}</li>`)}</ol></div>`}
    ${data.glossary?.length > 0 && html`<div class="op-secs">${data.glossary.map(g => html`<div><b>${g.term}</b>　<span class="small">${g.def}</span></div>`)}</div>`}
    <p class="op-foot">LearnStock で作成${source ? `　出典: ${source}` : ''}</p>
  </article>`
}

function PodcastView({ c }) {
  const lines = c.data.lines || []
  const [cur, setCur] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [player] = useState(() => new Podcast(lines, i => { setCur(i); if (i === -1) setPlaying(false) }))
  const playFrom = i => { setPlaying(true); player.play(i) }
  const toggle = () => { if (playing) { player.pause(); setPlaying(false) } else playFrom(cur >= 0 ? cur : 0) }
  const [audio, setAudio] = useState(null)
  const [busy, run] = useRun()
  const [prog, setProg] = useState('')
  useEffect(() => { store.getMedia(c.id).then(m => m && setAudio(URL.createObjectURL(m.blob))); return () => { player.pause(); stopSpeaking() } }, [c.id])
  const makeAudio = () => run('tts', async () => {
    const parts = []
    for (let i = 0; i < lines.length; i++) { setProg(`${i + 1}/${lines.length}`); parts.push(await cloudTts(lines[i].text, lines[i].speaker === 'B' ? 'nova' : 'alloy')) }
    const blob = new Blob(parts, { type: 'audio/mpeg' })
    await store.putMedia(c.id, blob, { kind: 'podcast' })
    setAudio(URL.createObjectURL(blob)); setProg('')
  }, '音声を作りました')
  return html`<div class="stack">
    ${audio && html`<audio controls src=${audio} style="width:100%"></audio>`}
    <div class="row">
      ${canSpeak() && html`<button class="btn primary" onClick=${toggle}><${Icon} name=${playing ? 'pause' : 'play'} />${playing ? '一時停止' : '端末の声で再生'}</button>`}
      ${canCloudTts() && !audio && html`<button class="btn" disabled=${busy} onClick=${makeAudio}>${busy ? html`<${Spinner} />${prog}` : html`<${Icon} name="speaker" />高品質の音声を作る（OpenAI）`}</button>`}
      <button class="btn ghost" onClick=${() => copyText(lines.map(l => `${l.speaker === 'B' ? '聞き手' : '案内役'}: ${l.text}`).join('\n'))}><${Icon} name="copy" />台本をコピー</button>
    </div>
    <p class="hint">端末の声は設定で選べます。iPhone では「設定 > アクセシビリティ > 読み上げコンテンツ > 声」で高品質の声を追加できます。</p>
    <div class="card">${lines.map((l, i) => html`<div class=${'pod-line ' + (l.speaker === 'B' ? 'B' : 'A') + (cur === i ? ' on' : '')} onClick=${() => canSpeak() && playFrom(i)} style="cursor:pointer"><span class="pod-who">${l.speaker === 'B' ? '聞き手' : '案内役'}</span><span>${l.text}</span></div>`)}</div>
  </div>`
}

function WeeklyView({ d }) {
  return html`<div class="stack">
    <section class="hero"><div class="muted small">${d.period}</div><h2>${d.headline}</h2>${d.cheer && html`<p class="mt">${d.cheer}</p>`}
      <div class="kpis mt">${[['消化', d.stats?.read, '本'], ['復習', d.stats?.review, '枚'], ['新語', d.stats?.terms, '語'], ['XP', d.stats?.xp, '']].map(([l, v, u]) => html`<div class="kpi" style="background:rgba(255,255,255,.08);border-color:transparent;color:#fff"><b class="num">${v ?? 0}<small>${u}</small></b><span style="color:#a9d6e3">${l}</span></div>`)}</div>
    </section>
    <section class="card"><h2>今週学んだこと</h2><${Markdown} text=${d.learned_md} /></section>
    <section class="card"><h2>つながり・大きな流れ</h2><${Markdown} text=${d.connections_md} /></section>
    <div class="grid g2">
      <section class="card"><h2>まだ浅いところ</h2><ul>${(d.gaps || []).map(g => html`<li>${g}</li>`)}</ul></section>
      <section class="card"><h2>来週やること</h2><ol>${(d.next || []).map(g => html`<li>${g}</li>`)}</ol></section>
    </div>
  </div>`
}

export function CreationView({ params }) {
  useStore()
  const c = store.get('creations', params.id)
  if (!c) return html`<${Empty} title="見つかりません" />`
  const refItem = c.ref_type === 'item' ? store.get('items', c.ref_id) : null
  const refTopic = c.ref_type === 'topic' ? store.get('topics', c.ref_id) : null
  const del = () => { if (confirm('この生成物を削除しますか？')) { store.remove('creations', c.id); history.back() } }
  return html`<div>
    <${TopBar} title=${CREATION_KINDS[c.kind]} sub=${fmtDate(c.created_at)} backTo="">
      ${c.kind === 'onepager' && html`<button class="icon-btn" onClick=${() => print()} aria-label="印刷"><${Icon} name="print" /></button>`}
      <button class="icon-btn" onClick=${del} aria-label="削除"><${Icon} name="trash" /></button>
    <//>
    ${(refItem || refTopic) && html`<p class="small mb">元: <a href=${refItem ? '#/item/' + refItem.id : '#/topic/' + refTopic.id}>${refItem?.title || refTopic?.name}</a></p>`}
    ${c.kind === 'onepager' && html`<${OnePager} data=${c.data} source=${refItem?.source} />`}
    ${c.kind === 'podcast' && html`<${PodcastView} c=${c} />`}
    ${c.kind === 'deepdive' && html`<section class="card"><${Markdown} text=${c.data.markdown} /><div class="row mt"><button class="btn sm" onClick=${() => copyText(c.data.markdown)}><${Icon} name="copy" />Markdown をコピー</button></div></section>`}
    ${c.kind === 'image' && html`<section class="card"><img src=${c.data.image} alt=${c.data.caption || c.title} style="border-radius:12px;width:100%" /><p class="mt">${c.data.caption}</p><details class="more mt"><summary>画像プロンプト</summary><p class="small mt">${c.data.prompt}</p></details><a class="btn sm mt" href=${c.data.image} download=${(c.title || 'image') + '.jpg'}><${Icon} name="download" />保存</a></section>`}
    ${c.kind === 'weekly' && html`<${WeeklyView} d=${c.data} />`}
  </div>`
}

export function CreationsList() {
  useStore()
  const list = store.where('creations', c => !INTERNAL_CREATION_KINDS.has(c.kind)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  return list.length ? html`<div class="list">${list.map(c => html`<a class="li" href=${'#/create/' + c.id}><div class="li-meta"><span class="chip sea">${CREATION_KINDS[c.kind]}</span><span>${relTime(c.created_at)}</span></div><div class="li-title">${c.title}</div></a>`)}</div>` : html`<p class="muted small">まだありません。資料やトピックのページの「生成」から作れます。</p>`
}
export { toast }
