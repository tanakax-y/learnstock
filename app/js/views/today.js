import { html, useStore, useEvent, Icon, Ring, ItemRow, Contour, go, toast, useRun, Spinner } from '../ui.js'
import * as store from '../store.js'
import { totalXp, levelInfo, streak, goals, heat, totals, dayStats, weekly } from '../gamify.js'
import { isDue } from '../srs.js'
import { queue, processQueue } from '../pipeline.js'
import { settings, aiReady, localDay, daysBetween, fmtDate, TERM_KINDS } from '../model.js'
import { loadSample } from '../sample.js'
import { phraseStats, madeToday } from '../phrases.js'

export function pickToday(items, n = 3) {
  const studied = items.filter(i => i.state === 'studied' || i.state === 'read')
  const affinity = new Map()
  for (const it of studied) for (const t of it.topic_ids || []) affinity.set(t, (affinity.get(t) || 0) + 1)
  return items
    .filter(i => i.status === 'ready' && (i.state || 'new') === 'new')
    .map(i => {
      const age = daysBetween(i.captured_at || i.created_at, new Date())
      const fit = Math.min(3, (i.topic_ids || []).reduce((a, t) => a + (affinity.get(t) || 0), 0) * 0.5)
      return { i, score: (i.importance || 3) * 2 + (i.later ? 2 : 0) + (age <= 2 ? 2 : age <= 7 ? 1 : 0) + fit }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(x => x.i)
}

export function Today() {
  useStore()
  const q = useEvent('ls-queue', queue)
  const [busy, run] = useRun()
  const s = settings()
  const items = store.all('items')
  const lv = levelInfo(totalXp())
  const st = streak()
  const gs = goals()
  const t = totals()
  const cards = store.all('cards').filter(c => c.type !== 'phrase') // フレーズは下の「英会話フレーズ」で数える
  const ph = phraseStats()
  const due = cards.filter(c => isDue(c)).length
  const fresh = Math.min(Math.max(0, s.newPerDay - dayStats().newCards), cards.filter(c => !c.srs?.last && !c.suspended).length)
  const picks = pickToday(items)
  const queued = items.filter(i => i.status === 'queued' || i.status === 'processing').length
  const errors = items.filter(i => i.status === 'error').length
  const recentTerms = store.all('terms').sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 6)
  const wk = weekly(2)
  const thisWeek = wk[1] || { added: 0, consumed: 0 }
  const h = new Date().getHours()
  const hello = h < 5 ? '夜ふかしですね' : h < 11 ? 'おはようございます' : h < 18 ? 'こんにちは' : 'こんばんは'
  const hm = heat(12)

  return html`<div class="stack" style="gap:16px">
    <section class="hero">
      <${Contour} />
      <div class="row spread" style="position:relative">
        <div>
          <div class="muted small">${fmtDate(localDay())}（${'日月火水木金土'[new Date().getDay()]}）</div>
          <h2>${hello}</h2>
        </div>
        <div class="row" style="gap:14px">
          <div class="stat" style="text-align:right"><b class="num" style="color:#fff">${st.current}<span style="font-size:14px">日</span></b><span style="color:#a9d6e3">連続${st.todayDone ? '' : '（今日まだ）'}</span></div>
        </div>
      </div>
      <div class="mt" style="position:relative">
        <div class="row spread small"><span>Lv.${lv.level} ${lv.title}</span><span class="num">${lv.cur} / ${lv.need} XP</span></div>
        <div class="bar mt" style="margin-top:6px"><i style=${`width:${lv.progress * 100}%`}></i></div>
      </div>
      <div class="rings mt2" style="position:relative">
        ${gs.map((g, i) => html`<${Ring} value=${g.value} goal=${g.goal} label=${g.label} unit=${g.unit} color=${['#ff4fa8', '#bfe3ee', '#f0b44c'][i]} />`)}
      </div>
    </section>

    ${items.length === 0 && html`<section class="card sea">
      <h2>ようこそ。まずは1本ストックしてみましょう</h2>
      <p class="mt small">記事の URL や本文、文字起こしファイルを入れると、AI が要約・用語・クイズ・つながりを作ります。AI の設定前でも、サンプルで全体の動きを試せます。</p>
      <div class="row mt">
        <a class="btn primary" href="#/add"><${Icon} name="add" />資料を追加</a>
        <button class="btn" onClick=${() => { loadSample(); toast('サンプルを読み込みました') }}>サンプルで試す</button>
        ${!aiReady() && html`<a class="btn ghost" href="#/settings">AI を接続</a>`}
      </div>
    </section>`}

    <section class="card">
      <div class="card-head"><h2>英会話フレーズ</h2><a href="#/phrases">フレーズ帳 ›</a></div>
      <div class="row spread">
        <div class="small">${madeToday() ? html`今日の新しいフレーズ <b class="num">${ph.todayAdded}</b> 個` : html`<span class="muted">今日のフレーズはまだです（開くと追加されます）</span>`}<br /><span class="muted">復習 <b class="num" style="color:var(--accent)">${ph.due}</b>・未学習 <b class="num">${ph.fresh}</b>・全 ${ph.total} フレーズ</span></div>
        <a class="btn primary" href=${ph.due + ph.fresh ? '#/phrases?start=1' : '#/phrases'}><${Icon} name="speaker" />${ph.due + ph.fresh ? `${Math.min(30, ph.due + ph.fresh)}枚を練習` : '今日のフレーズへ'}</a>
      </div>
    </section>

    <div class="grid g2">
      <section class="card">
        <div class="card-head"><h2>今日の3本</h2><a href="#/quick">サクッと読む ›</a></div>
        ${picks.length ? html`<div class="list">${picks.map(i => html`<${ItemRow} item=${i} />`)}</div>`
          : html`<p class="muted small">未読の整理済み資料はありません。${queued ? 'AI が処理中のものがあります。' : '新しい資料を追加しましょう。'}</p>`}
      </section>

      <section class="card">
        <div class="card-head"><h2>復習</h2><a href="#/stats">実績 ›</a></div>
        <div class="kpis">
          <div class="kpi"><b class="num" style="color:var(--accent)">${due}</b><span>期限の復習</span></div>
          <div class="kpi"><b class="num">${fresh}</b><span>新しいカード</span></div>
          <div class="kpi"><b class="num">${Math.round(t.accuracy * 100)}<small>%</small></b><span>正答率</span></div>
        </div>
        <div class="row mt">
          <button class="btn primary grow" disabled=${!due && !fresh} onClick=${() => go('/review')}><${Icon} name="review" />${due + fresh ? `${Math.min(due + fresh, s.reviewBatch)}枚を解く` : '今日の復習は完了'}</button>
          <a class="btn" href="#/quick?mode=quiz">1分クイズ</a>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>受信箱</h2><a href="#/inbox">開く ›</a></div>
        <div class="kpis">
          <div class="kpi"><b class="num">${queued}</b><span>AI 処理待ち</span></div>
          <div class="kpi"><b class="num">${t.backlog}</b><span>未読（積読）</span></div>
          <div class="kpi"><b class="num" style=${errors ? 'color:var(--bad)' : ''}>${errors}</b><span>エラー</span></div>
        </div>
        ${q.running ? html`<p class="row mt small"><${Spinner} /> ${q.step || '処理中'}（${q.done + 1}/${q.total}）</p>`
          : queued > 0 && html`<button class="btn mt block" disabled=${!aiReady() || busy} onClick=${() => run('q', processQueue)}>${aiReady() ? `${queued}件を AI で整理` : '設定で AI を接続すると整理できます'}</button>`}
        <div class="mt small">
          <div class="row spread"><span class="muted">今週の流入と消化</span><span class="num">${thisWeek.added} 入 / ${thisWeek.consumed} 消化</span></div>
          <div class="bar mt" style="margin-top:6px;height:10px"><i class="ok" style=${`width:${Math.min(100, (thisWeek.consumed / Math.max(1, thisWeek.added, thisWeek.consumed)) * 100)}%`}></i></div>
          <p class="hint mt" style="margin-top:6px">${thisWeek.consumed >= thisWeek.added ? '積読は減っています。いいペースです。' : `積読が ${thisWeek.added - thisWeek.consumed} 本増えています。「サクッと」で要約だけでも消化しましょう。`}</p>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>最近ストックした言葉</h2><a href="#/terms">ワード帳 ›</a></div>
        ${recentTerms.length ? html`<div class="chips">${recentTerms.map(x => html`<a class="chip ${x.starred ? 'accent' : 'sea'}" href=${'#/term/' + x.id}>${x.name}<span class="tiny" style="opacity:.7"> ${TERM_KINDS[x.kind] || ''}</span></a>`)}</div>`
          : html`<p class="muted small">資料を整理すると、概念・フレームワーク・用語がここに集まります。</p>`}
        <div class="row mt"><a class="btn sm" href="#/terms?add=1"><${Icon} name="add" />気になる言葉を調べる</a><a class="btn sm ghost" href="#/quick?mode=words">ワード3つ</a></div>
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h2>学習の足あと（12週）</h2><a href="#/stats">くわしく ›</a></div>
      <div class="heat">${hm.map(d => html`<i class=${'l' + d.level + (d.day === localDay() ? ' today' : '')} title=${`${d.day} ${d.xp}XP`}></i>`)}</div>
      <div class="row spread mt small muted"><span>合計 <b class="num" style="color:var(--ink)">${t.consumed}</b> 本消化・<b class="num" style="color:var(--ink)">${t.terms}</b> 語・最長 <b class="num" style="color:var(--ink)">${st.best}</b> 日連続</span><a href="#/stats?weekly=1" class="btn sm">週次ふりかえり</a></div>
    </section>
  </div>`
}
