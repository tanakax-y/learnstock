// 時系列マップ: テーマの候補一覧と、テーマごとの年表（経緯と推移）
import { html, useState, useStore, useRun, useEvent, Icon, Empty, TopBar, Tabs, Markdown, Spinner, ItemRow, Modal, toast, go } from '../ui.js'
import * as store from '../store.js'
import { canWeb } from '../ai.js'
import {
  CHRONO_KINDS, WORD_GROUP_LABELS, themes, candidates, addTheme, findTheme, patchTheme, buildChrono, fillUseCases,
  matchedItems, matchedFeedEntries, localRows, pending, chronoState, chronoSettings,
} from '../chrono.js'
import { aiReady, fmtDate, relTime, settings, saveSettings, uniq } from '../model.js'

const CAND_TABS = [['words', '頻出ワード'], ['topics', 'トピック'], ['usecases', 'ユースケース'], ['tags', 'タグ']]
const previewHref = c => `#/chrono/new?type=${c.type}&id=${encodeURIComponent(c.id)}&name=${encodeURIComponent(c.name)}`
const splitWords = s => uniq(String(s || '').split(/[,、，\n]/).map(x => x.trim()).filter(Boolean))

function BusyLine() {
  const st = useEvent('ls-chrono', { ...chronoState })
  return st.running ? html`<div class="note mb small"><${Spinner} /> 「${st.running}」の年表を更新しています…</div>` : ''
}

// ---------- 一覧 ----------
export function ChronoList() {
  useStore()
  const [tab, setTab] = useState('words')
  const [group, setGroup] = useState('')
  const [name, setName] = useState('')
  const [kw, setKw] = useState('')
  const [busy, run] = useRun()
  const list = themes()
  const cand = candidates()
  const tracked = c => !!findTheme({ name: c.name, ref: { type: c.type, id: c.id } })
  const shown = tab === 'words' ? cand.words.filter(c => !group || c.group === group) : cand[tab]

  const create = () => run('add', async () => {
    const t = addTheme({ name, keywords: splitWords(kw) })
    setName(''); setKw('')
    go('/chrono/' + t.id)
    if (aiReady()) { const r = await buildChrono(t.id); toast(`年表を作りました（出来事 ${r.added} 件）`) }
  })

  return html`<div>
    <${TopBar} title="時系列マップ" sub="テーマを選ぶと、リリースや発表などの経緯を年表で振り返れます。追っているテーマは新しい記事と一次情報で自動更新" />
    <${BusyLine} />

    ${list.length > 0 && html`<section class="mb">
      <h2 class="small muted" style="margin:0 0 8px">追っているテーマ</h2>
      <div class="grid g3">${list.map(c => html`<${ThemeCard} c=${c} />`)}</div>
    </section>`}

    <section class="card mb">
      <h3 style="margin-top:0">テーマを追加</h3>
      <div class="grid g2" style="gap:8px">
        <input class="input" placeholder="例: Anthropic、AI エージェント、半導体の輸出規制" value=${name} onInput=${e => setName(e.target.value)} onKeyDown=${e => e.key === 'Enter' && name.trim() && create()} />
        <input class="input" placeholder="関連語（任意・読点区切り） 例: Claude、Claude Code" value=${kw} onInput=${e => setKw(e.target.value)} />
      </div>
      <div class="row mt"><button class="btn primary" disabled=${!name.trim() || busy} onClick=${create}>${busy === 'add' ? html`<${Spinner} />作っています…` : html`<${Icon} name="add" />追加して年表を作る`}</button>
        ${!aiReady() && html`<span class="hint">AI を設定すると年表を自動で作ります。いまはストックの資料を日付順に並べるだけです</span>`}</div>
    </section>

    <section class="card mb">
      <h3 style="margin-top:0">ストックから見つけた候補</h3>
      <p class="hint" style="margin-top:-6px">集めた資料に多く出てくる順です。押すと、まずストックの資料で年表を下見できます。</p>
      <${Tabs} tabs=${CAND_TABS.map(([k, l]) => ({ key: k, label: l, count: cand[k].length }))} value=${tab} onChange=${setTab} />
      ${tab === 'words' && html`<div class="chips mb">${['', ...WORD_GROUP_LABELS].map(g => html`<button class=${'chip' + (group === g ? ' on' : '')} onClick=${() => setGroup(g)}>${g || 'すべて'}</button>`)}</div>`}
      ${tab === 'usecases' && cand.missingUseCases > 0 && html`<div class="note mb small row spread"><span>ユースケースは新しく整理した資料から集めます。これまでの資料 ${cand.missingUseCases} 本からも抜き出せます。</span>
        <button class="btn sm" disabled=${!aiReady() || busy} onClick=${() => run('uc', () => fillUseCases(), 'ユースケースを抜き出しました')}>${busy === 'uc' ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}抜き出す</button></div>`}
      ${shown.length ? html`<div class="chips">${shown.map(c => html`<a class=${'chip' + (tracked(c) ? ' accent' : '')} href=${previewHref(c)} title=${c.path || `${c.count} 本の資料`} style="font-size:14px;padding:4px 12px">${tracked(c) ? '✓ ' : ''}${c.name}<span class="num" style="opacity:.7;margin-left:4px">${c.count}</span></a>`)}</div>`
        : html`<p class="muted small">${tab === 'usecases' ? 'まだユースケースがありません。' : 'まだ候補がありません。資料を AI で整理すると、ワード・トピック・タグが集まります。'}</p>`}
    </section>

    <${BackgroundSettings} />
  </div>`
}

function ThemeCard({ c }) {
  const d = c.data || {}
  const evs = d.events || []
  const last = evs[evs.length - 1]
  const p = pending(c)
  const fresh = evs.filter(e => e.auto && Date.now() - new Date(e.added_at) < 3 * 864e5).length
  return html`<a class="term-card" href=${'#/chrono/' + c.id}>
    <div class="row spread nowrap"><b>${d.name}</b>${fresh > 0 && html`<span class="chip accent">新 ${fresh}</span>`}</div>
    <div class="tiny muted">${evs.length ? `出来事 ${evs.length} 件・${fmtDate(evs[0].date)}〜${fmtDate(last.date)}` : '年表はまだありません'}</div>
    ${last && html`<p>${fmtDate(last.date)} ${last.title}</p>`}
    <div class="row tiny muted">${d.follow === false ? html`<span>自動更新オフ</span>` : html`<span><${Icon} name="refresh" size="12" /> ${d.built_at ? relTime(d.built_at) + 'に更新' : '未作成'}</span>`}
      ${(p.items + p.feeds) > 0 && html`<span>未反映 ${p.items + p.feeds}</span>`}${d.error && html`<span style="color:var(--bad)">エラー</span>`}</div>
  </a>`
}

function BackgroundSettings() {
  const s = settings()
  const cs = s.chrono || {}
  const set = patch => saveSettings({ ...s, chrono: { ...cs, ...patch } })
  const web = canWeb()
  return html`<details class="card">
    <summary style="cursor:pointer;font-weight:700">裏での更新の設定</summary>
    <div class="stack mt">
      <label class="check"><input type="checkbox" checked=${cs.auto !== false} onChange=${e => set({ auto: e.target.checked })} />追っているテーマを自動で更新する（アプリを開いている間。新しい資料は30分ほどまとめて反映）</label>
      <label class="check"><input type="checkbox" checked=${cs.web !== false} disabled=${!web} onChange=${e => set({ web: e.target.checked })} />Web 検索で公式発表などの一次情報を確かめ、資料に無い出来事も補う</label>
      ${!web && html`<p class="hint">Web 検索は Claude か Gemini（サーバー経由を含む）のときに使えます。いまの AI では、集めた資料とフォロー新着だけで更新します。</p>`}
      <label class="field"><span class="label">Web で確かめる間隔</span>
        <select class="select" style="width:auto" value=${String(cs.webEveryHours || 24)} onChange=${e => set({ webEveryHours: Number(e.target.value) })}>${[[6, '6時間ごと'], [12, '12時間ごと'], [24, '1日ごと'], [72, '3日ごと'], [168, '1週間ごと']].map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>
      <label class="check"><input type="checkbox" checked=${cs.feeds !== false} onChange=${e => set({ feeds: e.target.checked })} />フォロー中のサイトを6時間ごとに取りに行き、新着も年表に反映する</label>
      <p class="hint">Web 検索を使うと AI の利用料が少し増えます（1テーマ1回あたり検索最大8回）。テーマごとのオン・オフは各テーマの画面で切り替えられます。</p>
    </div>
  </details>`
}

// ---------- テーマの年表 ----------
export function ChronoView({ params, query }) {
  useStore()
  if (params.id === 'new') return html`<${ChronoPreview} query=${query} />`
  return html`<${ThemeMap} id=${params.id} />`
}

function ChronoPreview({ query }) {
  const [busy, run] = useRun()
  const type = query.get('type'), id = query.get('id'), name = query.get('name') || id
  const ref = type ? { type, id } : null
  const existing = findTheme({ name, ref })
  if (existing) return html`<${ThemeMap} id=${existing.id} />`
  const d = { name, keywords: [], ref }
  const rows = localRows(d)
  const start = () => run('start', async () => {
    const t = addTheme({ name, ref })
    go('/chrono/' + t.id)
    if (aiReady()) { const r = await buildChrono(t.id); toast(`年表を作りました（出来事 ${r.added} 件）`) }
  })
  return html`<div>
    <${TopBar} title=${name} sub="下見: ストックの資料を日付順に並べたもの" backTo="/chrono" />
    <div class="card mb stack">
      <p style="margin:0">「${name}」を追うと、AI が資料${canWeb() && chronoSettings().web !== false ? 'と Web の一次情報' : ''}からリリース・発表などの<b>出来事の年表</b>を作り、新しい記事が入るたびに裏で更新します。</p>
      <div class="row"><button class="btn primary" disabled=${busy} onClick=${start}>${busy ? html`<${Spinner} />作っています…` : html`<${Icon} name="clock" />このテーマを追って年表を作る`}</button>
        <span class="small muted">関連する資料 ${rows.filter(r => r.kind === 'item').length} 本</span></div>
    </div>
    <${LocalTimeline} rows=${rows} />
  </div>`
}

function LocalTimeline({ rows }) {
  if (!rows.length) return html`<${Empty} title="まだ関連する資料がありません" text="Web 検索が使える AI なら、資料が無くても一次情報から年表を作れます。" />`
  return html`<section class="card"><div class="tl">${rows.map(r => r.kind === 'item'
    ? html`<a class="tl-row item" href=${'#/item/' + r.item.id} style="display:block;text-decoration:none"><div class="tl-date">${fmtDate(r.date)}　資料</div><div style="font-weight:700">${r.item.title}</div><div class="small muted">${r.item.summary?.tldr || ''}</div></a>`
    : html`<div class="tl-row"><div class="tl-date">${fmtDate(r.date)}　出来事</div><div>${r.event.event}</div></div>`)}</div></section>`
}

const yearOf = d => String(d).slice(0, 4)
const monthOf = d => /^\d{4}-\d{2}/.test(d) ? String(d).slice(0, 7) : ''

/** 出来事の数を時期ごとに並べた帯グラフ（押すとその時期に絞る） */
function Density({ events, period, onPick }) {
  const dated = events.filter(e => /^\d{4}/.test(e.date))
  if (dated.length < 2) return ''
  const years = dated.map(e => Number(yearOf(e.date)))
  const y0 = Math.min(...years), y1 = Math.max(...years)
  const byMonth = y1 - y0 <= 2
  const bins = []
  if (byMonth) {
    for (let y = y0; y <= y1; y++) for (let m = 1; m <= 12; m++) bins.push(`${y}-${String(m).padStart(2, '0')}`)
  } else for (let y = y0; y <= y1; y++) bins.push(String(y))
  const key = e => byMonth ? (monthOf(e.date) || `${yearOf(e.date)}-01`) : yearOf(e.date)
  const counts = new Map(bins.map(b => [b, 0]))
  for (const e of dated) counts.set(key(e), (counts.get(key(e)) || 0) + 1)
  // 月ごとのときは、出来事のある範囲だけを見せる
  let list = bins
  if (byMonth) { const has = bins.filter(b => counts.get(b)); list = bins.slice(bins.indexOf(has[0]), bins.indexOf(has[has.length - 1]) + 1) }
  const max = Math.max(...list.map(b => counts.get(b)))
  const W = 640, H = 86, base = 64, gap = 2
  const slot = W / list.length
  const bw = Math.max(3, Math.min(28, slot - gap)) // 時期が少ないときに棒が太くなりすぎないようにする
  const label = b => byMonth ? (b.endsWith('-01') || b === list[0] ? `${b.slice(0, 4)}/${Number(b.slice(5))}` : b.slice(5) === '07' ? '7月' : '') : b
  return html`<div class="density mb" role="group" aria-label="時期ごとの出来事の数">
    <div style="position:relative;height:${H + 6}px">
      <svg viewBox=${`0 0 ${W} ${base + 1}`} preserveAspectRatio="none" style=${`width:100%;height:${base + 1}px;display:block`}>
        <line x1="0" x2=${W} y1=${base + 0.5} y2=${base + 0.5} stroke="var(--line)" vector-effect="non-scaling-stroke" />
        ${list.map((b, i) => {
          const n = counts.get(b), h = n ? Math.max(4, (n / max) * (base - 6)) : 0
          const x = i * slot + (slot - bw) / 2, on = period === b, dim = period && !on, r = Math.min(4, bw / 2)
          return html`<g style="cursor:pointer" onClick=${() => onPick(on ? '' : b)}>
            <title>${byMonth ? `${b.replace('-', '年')}月` : `${b}年`}: ${n} 件</title>
            <rect x=${i * slot} y="0" width=${slot} height=${base} fill="transparent" />
            ${n > 0 && html`<path d=${`M${x},${base} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z`} fill=${on ? 'var(--accent)' : 'var(--deep)'} opacity=${dim ? 0.35 : 1} />`}
          </g>`
        })}
      </svg>
      ${list.map((b, i) => label(b) && html`<span class="num" style=${`position:absolute;top:${base + 6}px;left:${((i + 0.5) * slot / W) * 100}%;transform:translateX(-50%);font-size:11px;color:var(--muted);white-space:nowrap`}>${label(b)}</span>`)}
    </div>
    <div class="row spread tiny muted"><span>${byMonth ? '月ごと' : '年ごと'}の出来事の数（棒を押すとその時期だけ表示）</span>${period && html`<button class="chip" onClick=${() => onPick('')}>絞り込みを解除</button>`}</div>
  </div>`
}

function EventRow({ e }) {
  const items = (e.item_ids || []).map(id => store.get('items', id)).filter(Boolean)
  const isNew = e.auto && Date.now() - new Date(e.added_at) < 3 * 864e5
  return html`<div class=${'tl-row' + (e.importance >= 5 ? ' me' : '')} id=${'ev-' + e.id}>
    <div class="tl-date row" style="gap:6px">${fmtDate(e.date)}<span class="chip" style="font-size:11px;line-height:16px">${CHRONO_KINDS[e.kind] || 'その他'}</span>
      <span aria-label=${`重要度 ${e.importance}`} style="color:var(--brown);letter-spacing:-1px">${'★'.repeat(e.importance || 0)}</span>
      ${isNew && html`<span class="chip accent" style="font-size:11px;line-height:16px">新</span>`}${e.origin === 'web' && html`<span class="tiny muted">Web で補足</span>`}</div>
    <div style=${`font-weight:${e.importance >= 4 ? 800 : 700}${e.importance >= 5 ? ';font-size:17px' : ''}`}>${e.title}</div>
    ${e.detail && html`<div class="small">${e.detail}</div>`}
    ${(e.sources?.length > 0 || items.length > 0) && html`<div class="row mt" style="margin-top:6px;gap:6px">
      ${(e.sources || []).map(s => html`<a class="chip sea" href=${s.url} target="_blank" rel="noopener noreferrer" title=${s.url}>${e.primary ? '一次 · ' : ''}${s.title || hostOf(s.url)}<${Icon} name="external" size="11" /></a>`)}
      ${items.map(it => html`<a class="chip brown" href=${'#/item/' + it.id} title=${it.title}>資料: ${it.title.slice(0, 24)}${it.title.length > 24 ? '…' : ''}</a>`)}
    </div>`}
  </div>`
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

function ThemeMap({ id }) {
  const [tab, setTab] = useState('map')
  const [period, setPeriod] = useState('')
  const [kinds, setKinds] = useState([])
  const [minImp, setMinImp] = useState(1)
  const [primaryOnly, setPrimaryOnly] = useState(false)
  const [order, setOrder] = useState('asc')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(false)
  const [busy, run] = useRun()
  const st = useEvent('ls-chrono', { ...chronoState })
  const c = store.get('creations', id)
  if (!c || c.kind !== 'chrono') return html`<div><${TopBar} title="時系列マップ" backTo="/chrono" /><${Empty} title="テーマが見つかりません" /></div>`
  const d = c.data
  const evs = d.events || []
  const p = pending(c)
  const items = matchedItems(d)
  const feeds = matchedFeedEntries(d)
  const updating = busy === 'build' || st.running === d.name
  const build = (opts = {}) => run('build', async () => {
    const r = await buildChrono(id, opts)
    toast(r.added || r.revised ? `出来事を ${r.added} 件追加・${r.revised} 件見直しました` : '新しい出来事はありませんでした')
  })

  const kindCount = new Map()
  for (const e of evs) kindCount.set(e.kind, (kindCount.get(e.kind) || 0) + 1)
  const ql = q.trim().toLowerCase()
  const filtered = evs.filter(e =>
    (!period || String(e.date).startsWith(period)) && (!kinds.length || kinds.includes(e.kind)) && (e.importance || 0) >= minImp &&
    (!primaryOnly || e.primary) && (!ql || `${e.title} ${e.detail}`.toLowerCase().includes(ql)))
  const sorted = order === 'asc' ? filtered : [...filtered].reverse()
  const rows = []
  let prevY = null
  for (const e of sorted) {
    const y = yearOf(e.date)
    if (y !== prevY) { rows.push(html`<h3 class="tl-day" style="margin:0">${y}年</h3>`); prevY = y }
    rows.push(html`<${EventRow} key=${e.id} e=${e} />`)
  }

  return html`<div>
    <${TopBar} title=${d.name} sub=${d.keywords?.length ? `関連語: ${d.keywords.join('、')}` : '時系列マップ'} backTo="/chrono">
      <button class="btn" disabled=${!aiReady() || updating} onClick=${() => build()} title="新しい資料・フォロー新着・Web の一次情報を反映">${updating ? html`<${Spinner} />` : html`<${Icon} name="refresh" />`}<span>${evs.length ? '更新' : '年表を作る'}</span></button>
      <button class="icon-btn" onClick=${() => setEdit(true)} aria-label="テーマの設定"><${Icon} name="settings" /></button>
    <//>

    <div class="row small muted mb">
      <button class=${'chip' + (d.follow !== false ? ' on' : '')} onClick=${() => patchTheme(id, { follow: d.follow === false })}>${d.follow !== false ? '自動で更新中' : '自動更新オフ'}</button>
      ${canWeb() && html`<button class=${'chip' + (d.web !== false && chronoSettings().web !== false ? ' on' : '')} onClick=${() => patchTheme(id, { web: d.web === false })} title="公式発表などの一次情報を Web 検索で確かめる">Web で一次情報を確認</button>`}
      ${d.built_at && html`<span>${relTime(d.built_at)}に更新${d.web_at ? `・Web 確認 ${relTime(d.web_at)}` : ''}</span>`}
      ${(p.items + p.feeds) > 0 && html`<span>未反映: 資料 ${p.items}・フォロー新着 ${p.feeds}</span>`}
    </div>
    ${d.error && html`<div class="note bad mb small">前回の更新に失敗しました: ${d.error}</div>`}

    <${Tabs} tabs=${[{ key: 'map', label: '年表', count: evs.length }, { key: 'story', label: '流れ' }, { key: 'items', label: 'ストックの資料', count: items.length }, { key: 'feeds', label: 'フォロー新着', count: feeds.length }]} value=${tab} onChange=${setTab} />

    ${tab === 'map' && (evs.length ? html`<div>
      ${d.now && html`<div class="why mb"><b class="small">いま</b><p style="margin:4px 0 0">${d.now}</p></div>`}
      <${Density} events=${evs} period=${period} onPick=${setPeriod} />
      <div class="chips mb">
        ${[...kindCount.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => html`<button class=${'chip' + (kinds.includes(k) ? ' on' : '')} onClick=${() => setKinds(ks => ks.includes(k) ? ks.filter(x => x !== k) : [...ks, k])}>${CHRONO_KINDS[k] || 'その他'} ${n}</button>`)}
      </div>
      <div class="row mb">
        <select class="select" style="width:auto;min-height:36px" value=${minImp} onChange=${e => setMinImp(Number(e.target.value))} aria-label="重要度で絞る"><option value="1">すべての出来事</option><option value="3">★3 以上</option><option value="4">★4 以上（大きな出来事）</option><option value="5">★5（転換点）</option></select>
        <button class=${'chip' + (primaryOnly ? ' on' : '')} onClick=${() => setPrimaryOnly(v => !v)}>一次情報のあるものだけ</button>
        <button class="chip" onClick=${() => setOrder(o => o === 'asc' ? 'desc' : 'asc')}>${order === 'asc' ? '古い順 ↓' : '新しい順 ↑'}</button>
        <input class="input" style="width:auto;flex:1;min-width:140px;min-height:36px" placeholder="出来事を検索" value=${q} onInput=${e => setQ(e.target.value)} />
      </div>
      <section class="card">${sorted.length ? html`<div class="tl">${rows}</div>` : html`<p class="muted">条件に合う出来事はありません。</p>`}</section>
    </div>` : html`<div>
      <div class="card mb stack"><p style="margin:0">${updating ? 'AI が年表を作っています。資料の数によっては1〜2分かかります。' : aiReady() ? '「年表を作る」を押すと、資料から出来事（リリース・発表・提携など）を抜き出して年表にします。' : 'AI を設定すると、出来事の年表を作れます。いまはストックの資料を日付順に並べています。'}</p></div>
      <${LocalTimeline} rows=${localRows(d)} />
    </div>`)}

    ${tab === 'story' && html`<div class="stack" style="gap:16px">
      ${d.phases?.length > 0 && html`<div class="phases">${d.phases.map(ph => html`<div class="phase"><b>${ph.period}</b><div style="font-weight:800">${ph.title}</div><p class="small" style="margin-top:4px">${ph.summary}</p></div>`)}</div>`}
      ${d.summary_md ? html`<section class="card"><${Markdown} text=${d.summary_md} /></section>` : html`<p class="muted">年表を作ると、経緯のまとめがここに出ます。</p>`}
      ${d.now && html`<div class="why"><b class="small">いまの状況</b><p style="margin-top:4px">${d.now}</p></div>`}
    </div>`}

    ${tab === 'items' && html`<section class="card">${items.length ? html`<div class="list">${[...items].reverse().map(i => html`<${ItemRow} item=${i} />`)}</div>` : html`<p class="muted">このテーマに当たる資料はまだありません。設定で関連語を足すと見つかりやすくなります。</p>`}</section>`}

    ${tab === 'feeds' && html`<section class="card">${feeds.length ? html`<div class="list">${[...feeds].reverse().map(e => html`<a class="li" href=${e.url} target="_blank" rel="noopener noreferrer"><div class="li-meta"><span class="chip sea">${store.get('feeds', e.feed_id)?.title || hostOf(e.url)}</span><span>${fmtDate(e.published_at)}</span></div><div class="li-title">${e.title}</div>${e.digest && html`<div class="li-sub">${e.digest}</div>`}</a>`)}</div>` : html`<p class="muted">フォロー中のサイトに、このテーマの新着はまだありません。公式ブログなどを<a href="#/feeds">フォロー</a>しておくと、一次情報がすばやく年表に入ります。</p>`}</section>`}

    ${edit && html`<${EditTheme} c=${c} onClose=${() => setEdit(false)} onRebuild=${() => { setEdit(false); build({ rebuild: true }) }} />`}
  </div>`
}

function EditTheme({ c, onClose, onRebuild }) {
  const d = c.data
  const [name, setName] = useState(d.name)
  const [kw, setKw] = useState((d.keywords || []).join('、'))
  const save = () => {
    if (!name.trim()) return toast('名前を入れてください', 'err')
    // 関連語を変えたら、当たる資料が変わるので「反映済み」を見直す
    patchTheme(c.id, { name: name.trim(), keywords: splitWords(kw) })
    toast('保存しました'); onClose()
  }
  return html`<${Modal} title="テーマの設定" onClose=${onClose}>
    <div class="stack">
      <label class="field"><span class="label">名前</span><input class="input" value=${name} onInput=${e => setName(e.target.value)} /></label>
      <label class="field"><span class="label">関連語（読点区切り）</span><textarea class="textarea" rows="3" value=${kw} onInput=${e => setKw(e.target.value)} placeholder="例: Claude、Claude Code、Opus"></textarea>
        <span class="hint">資料の題名・要約・タグ・用語にこれらが出てくると、このテーマの資料として年表に反映します。</span></label>
      <div class="row"><button class="btn primary" onClick=${save}>保存</button><button class="btn" disabled=${!aiReady()} onClick=${() => { save(); onRebuild() }}><${Icon} name="refresh" />年表を作り直す</button></div>
      <hr style="border:0;border-top:1px solid var(--line);width:100%" />
      <button class="btn ghost" style="color:var(--bad)" onClick=${() => { if (confirm(`「${d.name}」の時系列マップを削除しますか？（資料は消えません）`)) { store.remove('creations', c.id); go('/chrono') } }}><${Icon} name="trash" />このテーマを削除</button>
    </div>
  <//>`
}

/** トピック・用語の画面から時系列マップへ */
export function chronoLinkFor(ref, name) {
  const t = findTheme({ name, ref })
  return t ? '#/chrono/' + t.id : previewHref({ type: ref.type, id: ref.id, name })
}
