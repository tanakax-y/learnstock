import { html, useState, useMemo, useRef, useEffect, useStore, Icon, Empty, TopBar, go } from '../ui.js'
import * as store from '../store.js'
import { termMastery } from '../gamify.js'
import { topicDescendants } from '../actions.js'

const COLOR = { new: 'var(--new)', learn: 'var(--learn)', young: 'var(--young)', master: 'var(--master)' }

function layout(nodes, edges, iters = 260) {
  const n = nodes.length
  const idx = new Map(nodes.map((d, i) => [d.id, i]))
  nodes.forEach((d, i) => { const a = i * 2.399, r = 30 + 12 * Math.sqrt(i); d.x = Math.cos(a) * r; d.y = Math.sin(a) * r; d.vx = 0; d.vy = 0 })
  const E = edges.map(e => [idx.get(e.s), idx.get(e.t), e.len || 70]).filter(([a, b]) => a != null && b != null)
  for (let k = 0; k < iters; k++) {
    const alpha = 1 - k / iters
    for (let i = 0; i < n; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j]
        let dx = a.x - b.x, dy = a.y - b.y
        let d2 = dx * dx + dy * dy || 0.01
        if (d2 > 90000) continue
        const f = (a.r + b.r + 18) * 60 / d2 * alpha
        dx *= f; dy *= f
        a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy
      }
    }
    for (const [i, j, L] of E) {
      const a = nodes[i], b = nodes[j]
      const dx = b.x - a.x, dy = b.y - a.y
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01
      const f = (d - L) / d * 0.06 * alpha
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f
    }
    for (const d of nodes) {
      d.vx -= d.x * 0.004 * alpha; d.vy -= d.y * 0.004 * alpha
      d.x += Math.max(-20, Math.min(20, d.vx)); d.y += Math.max(-20, Math.min(20, d.vy))
      d.vx *= 0.6; d.vy *= 0.6
    }
  }
  return nodes
}

export function MapView() {
  const v = useStore()
  const [root, setRoot] = useState('all')
  const [showItems, setShowItems] = useState(false)
  const [view, setView] = useState(null)
  const drag = useRef(null)
  const svgRef = useRef(null)
  const [box, setBox] = useState({ w: 800, h: 560 })
  const roRef = useRef(null)
  useEffect(() => {
    const el = svgRef.current
    if (!el || roRef.current?.el === el || typeof ResizeObserver === 'undefined') return
    roRef.current?.ro.disconnect()
    const ro = new ResizeObserver(([e]) => { const r = e.contentRect; if (r.width && r.height) setBox(b => (Math.abs(b.w - r.width) < 1 && Math.abs(b.h - r.height) < 1 ? b : { w: r.width, h: r.height })) })
    ro.observe(el)
    roRef.current = { el, ro }
  })
  useEffect(() => () => roRef.current?.ro.disconnect(), [])
  const roots = store.all('topics').filter(t => !t.parent_id)

  const data = useMemo(() => {
    const ids = root === 'all' ? null : topicDescendants(root)
    const topics = store.all('topics').filter(t => !ids || ids.has(t.id))
    const tset = new Set(topics.map(t => t.id))
    const cards = store.all('cards')
    let terms = store.all('terms').filter(t => !ids || tset.has(t.topic_id))
    terms = terms.sort((a, b) => (b.starred ? 3 : 0) + (b.item_ids?.length || 0) - ((a.starred ? 3 : 0) + (a.item_ids?.length || 0))).slice(0, 140)
    const termSet = new Set(terms.map(t => t.id))
    const itemCount = new Map()
    for (const it of store.all('items')) for (const x of it.topic_ids || []) itemCount.set(x, (itemCount.get(x) || 0) + 1)
    const nodes = [
      ...topics.map(t => ({ id: t.id, kind: 'topic', label: t.name, r: 9 + Math.sqrt(itemCount.get(t.id) || 0) * 3 })),
      ...terms.map(t => ({ id: t.id, kind: 'term', label: t.name, r: 4 + Math.sqrt(t.item_ids?.length || 0) * 2, m: termMastery(t, cards), star: t.starred, big: (t.item_ids?.length || 0) >= 2 || t.starred })),
    ]
    const edges = []
    for (const t of topics) if (t.parent_id && tset.has(t.parent_id)) edges.push({ s: t.id, t: t.parent_id, len: 110 })
    for (const t of terms) if (t.topic_id && tset.has(t.topic_id)) edges.push({ s: t.id, t: t.topic_id, len: 70 })
    for (const l of store.where('links', l => l.from_type === 'term' && termSet.has(l.from_id) && termSet.has(l.to_id))) edges.push({ s: l.from_id, t: l.to_id, len: 55, rel: true })
    if (showItems) {
      const items = store.where('items', it => (it.topic_ids || []).some(x => tset.has(x))).slice(0, 80)
      for (const it of items) {
        nodes.push({ id: it.id, kind: 'item', label: it.title, r: 3.5 })
        edges.push({ s: it.id, t: it.topic_ids.find(x => tset.has(x)), len: 50 })
      }
    }
    return { nodes: layout(nodes, edges), edges }
  }, [v, root, showItems])

  if (!data.nodes.length) return html`<div><${TopBar} title="知識マップ" /><${Empty} title="地図はまだ白紙です" text="資料を整理すると、トピックと用語が島と航路のようにつながっていきます。" /></div>`
  const xs = data.nodes.map(d => d.x), ys = data.nodes.map(d => d.y)
  const fit = { x: Math.min(...xs) - 90, y: Math.min(...ys) - 40, w: Math.max(...xs) - Math.min(...xs) + 180, h: Math.max(...ys) - Math.min(...ys) + 80 }
  // 表示枠の縦横比に合わせて広げる（スマホの縦長画面でも余白なく使う）
  const aspect = box.w / box.h
  if (fit.w / fit.h > aspect) { const h = fit.w / aspect; fit.y -= (h - fit.h) / 2; fit.h = h } else { const w = fit.h * aspect; fit.x -= (w - fit.w) / 2; fit.w = w }
  const vb = view || fit
  // 1px あたりの座標の大きさ。文字や点を画面上で読める大きさに保つ
  const s = Math.max(0.5, vb.w / box.w)
  const R = d => d.r * Math.max(1, s * 0.75)
  const pos = new Map(data.nodes.map(d => [d.id, d]))
  const zoom = k => setView({ x: vb.x + vb.w * (1 - k) / 2, y: vb.y + vb.h * (1 - k) / 2, w: vb.w * k, h: vb.h * k })
  const onDown = e => { if (e.target.closest('.node')) return; drag.current = { x: e.clientX, y: e.clientY, vb }; e.currentTarget.setPointerCapture(e.pointerId) }
  const onMove = e => {
    if (!drag.current) return
    const r = svgRef.current.getBoundingClientRect()
    const k = drag.current.vb.w / r.width
    setView({ ...drag.current.vb, x: drag.current.vb.x - (e.clientX - drag.current.x) * k, y: drag.current.vb.y - (e.clientY - drag.current.y) * k })
  }
  const onWheel = e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87) }
  const showAll = vb.w < fit.w * 0.6 || data.nodes.length <= 40
  return html`<div>
    <${TopBar} title="知識マップ" sub="トピック（濃い円）と用語（色＝習熟度）のつながり" />
    <div class="row mb">
      <select class="select" style="width:auto" value=${root} onChange=${e => { setRoot(e.target.value); setView(null) }} aria-label="範囲">
        <option value="all">全体</option>${roots.map(t => html`<option value=${t.id}>${t.name}</option>`)}
      </select>
      <label class="check"><input type="checkbox" checked=${showItems} onChange=${e => setShowItems(e.target.checked)} />資料も表示</label>
      <div class="grow"></div>
      <button class="icon-btn" onClick=${() => zoom(0.8)} aria-label="拡大">＋</button>
      <button class="icon-btn" onClick=${() => zoom(1.25)} aria-label="縮小">−</button>
      <button class="btn sm" onClick=${() => setView(null)}>全体</button>
    </div>
    <svg ref=${svgRef} class="graph" viewBox=${`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} onPointerDown=${onDown} onPointerMove=${onMove} onPointerUp=${() => (drag.current = null)} onWheel=${onWheel} role="img" aria-label="知識マップ">
      ${data.edges.map(e => { const a = pos.get(e.s), b = pos.get(e.t); return a && b && html`<line x1=${a.x} y1=${a.y} x2=${b.x} y2=${b.y} vector-effect="non-scaling-stroke" stroke-width=${e.rel ? 1.6 : 1} stroke-dasharray=${e.rel ? '' : '3 3'} />` })}
      ${data.nodes.map(d => html`<g class=${'node n-' + d.kind} onClick=${() => go(`/${d.kind}/${d.id}`)}>
        <title>${d.label}</title>
        <circle cx=${d.x} cy=${d.y} r=${R(d)} fill=${d.kind === 'term' ? COLOR[d.m] : d.kind === 'item' ? 'var(--brown)' : null} stroke=${d.star ? 'var(--accent)' : 'none'} stroke-width=${2.5 * s} />
        ${(d.kind === 'topic' || (d.kind === 'term' && (d.big || showAll))) && html`<text x=${d.x} y=${d.y + R(d) + (d.kind === 'topic' ? 14 : 12) * s} text-anchor="middle" style=${`font-size:${(d.kind === 'topic' ? 13 : 11) * s}px;stroke-width:${3 * s}px`}>${d.label.length > 18 ? d.label.slice(0, 17) + '…' : d.label}</text>`}
      </g>`)}
    </svg>
    <div class="legend mt"><span><i style="background:var(--deep)"></i>トピック</span>${Object.entries({ new: '未学習', learn: '学習中', young: '定着中', master: '習熟' }).map(([k, l]) => html`<span><i style=${'background:' + COLOR[k]}></i>${l}</span>`)}<span><i style="border:2px solid var(--accent)"></i>気になる</span></div>
  </div>`
}
