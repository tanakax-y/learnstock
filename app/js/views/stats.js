import { html, useState, useStore, useRun, Icon, TopBar, Spinner, Contour, go } from '../ui.js'
import * as store from '../store.js'
import { totalXp, levelInfo, streak, heat, weekly, totals, BADGES, earnedBadges, ACT_LABEL } from '../gamify.js'
import { createWeekly } from '../pipeline.js'
import { coverage } from './topics.js'
import { CreationsList } from './create.js'
import { aiReady, localDay, fmtDate, relTime } from '../model.js'

function BadgeIcon({ id, on }) {
  const c = on ? 'var(--accent)' : 'var(--muted)'
  return html`<svg viewBox="0 0 48 48" fill="none" stroke=${c} stroke-width="2.2" aria-hidden="true">
    <path d="M24 4l16 7v12c0 10-7 18-16 21C15 41 8 33 8 23V11z" fill=${on ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'none'} />
    <ellipse cx="24" cy="24" rx="9" ry="6" stroke="var(--brown)" /><ellipse cx="24" cy="24" rx="4" ry="2.5" stroke="var(--brown)" />
    <circle cx="24" cy="24" r="1.4" fill=${c} stroke="none" />
  </svg>`
}

export function Stats({ query }) {
  useStore()
  const [busy, run] = useRun()
  const lv = levelInfo(totalXp())
  const st = streak()
  const t = totals()
  const hm = heat(26)
  const wk = weekly(12)
  const earned = earnedBadges()
  const maxW = Math.max(1, ...wk.map(w => Math.max(w.added, w.consumed)))
  const roots = store.all('topics').filter(x => !x.parent_id).map(x => ({ x, c: coverage(x.id) })).filter(r => r.c.items).sort((a, b) => b.c.items - a.c.items)
  const recent = store.all('activity').filter(a => a.type !== 'item_added' && a.type !== 'item_viewed').sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1)).slice(0, 12)
  const weeklies = store.where('creations', c => c.kind === 'weekly').sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  return html`<div class="stack" style="gap:16px">
    <${TopBar} title="実績" sub="学んだこと・まだのことを見える化" />
    <section class="hero">
      <${Contour} />
      <div class="row spread" style="position:relative">
        <div><div class="muted small">レベル</div><h2 style="font-size:34px">Lv.${lv.level} <span style="font-size:20px">${lv.title}</span></h2></div>
        <div class="row" style="gap:18px">
          <div class="stat"><b class="num" style="color:#fff">${st.current}</b><span style="color:#a9d6e3">連続日数</span></div>
          <div class="stat"><b class="num" style="color:#fff">${st.best}</b><span style="color:#a9d6e3">最長</span></div>
          <div class="stat"><b class="num" style="color:#fff">${lv.xp}</b><span style="color:#a9d6e3">累計 XP</span></div>
        </div>
      </div>
      <div class="mt" style="position:relative"><div class="row spread small"><span>次のレベルまで</span><span class="num">${lv.need - lv.cur} XP</span></div><div class="bar" style="margin-top:6px"><i style=${`width:${lv.progress * 100}%`}></i></div></div>
    </section>

    <div class="kpis">
      <div class="kpi"><b class="num">${t.consumed}<small>/${t.items}</small></b><span>消化した資料</span></div>
      <div class="kpi"><b class="num">${t.backlog}</b><span>積読（未読）</span></div>
      <div class="kpi"><b class="num">${t.terms}</b><span>ストックした言葉</span></div>
      <div class="kpi"><b class="num" style="color:var(--master)">${t.termStage.master}</b><span>習熟した言葉</span></div>
      <div class="kpi"><b class="num">${t.reviews}</b><span>解いたカード</span></div>
      <div class="kpi"><b class="num">${Math.round(t.accuracy * 100)}<small>%</small></b><span>正答率</span></div>
    </div>

    <section class="card">
      <div class="card-head"><h2>学習の足あと（26週）</h2><span class="tiny muted">色が濃いほど XP が多い日</span></div>
      <div class="heat">${hm.map(d => html`<i class=${'l' + d.level + (d.day === localDay() ? ' today' : '')} title=${`${d.day} ${d.xp}XP（押すとこの日の履歴）`} onClick=${() => go('/history?day=' + d.day)}></i>`)}</div>
    </section>

    <div class="grid g2">
      <section class="card">
        <div class="card-head"><h2>流入と消化（週ごと）</h2></div>
        <div class="cols pair">${wk.map(w => html`<div title=${`${w.week}〜 追加${w.added} 消化${w.consumed}`}><i style=${`height:${(w.added / maxW) * 100}%`}></i><i class="b" style=${`height:${(w.consumed / maxW) * 100}%`}></i></div>`)}</div>
        <div class="cols-x">${wk.map((w, i) => html`<span>${(wk.length - 1 - i) % 3 === 0 ? w.week.slice(5).replace('-', '/').replace(/^0/, '') : ''}</span>`)}</div>
        <div class="legend mt"><span><i style="background:var(--deep)"></i>追加</span><span><i style="background:var(--accent)"></i>消化（要約以上）</span></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>学んだこと・まだのこと</h2></div>
        <h3 class="small muted">資料</h3>
        <div class="bar mt" style="height:14px;margin-top:6px">${[['new', 'new'], ['skimmed', 'learn'], ['read', 'young'], ['studied', 'ok']].map(([k, cls]) => html`<i class=${cls} style=${`width:${(t.byState[k] / Math.max(1, t.items - t.byState.archived)) * 100}%`}></i>`)}</div>
        <div class="legend mt"><span><i style="background:var(--new)"></i>未読 ${t.byState.new}</span><span><i style="background:var(--learn)"></i>要約 ${t.byState.skimmed}</span><span><i style="background:var(--young)"></i>読了 ${t.byState.read}</span><span><i style="background:var(--master)"></i>学習済 ${t.byState.studied}</span></div>
        <h3 class="small muted mt">言葉</h3>
        <div class="bar mt" style="height:14px;margin-top:6px">${[['new', 'new'], ['learn', 'learn'], ['young', 'young'], ['master', 'ok']].map(([k, cls]) => html`<i class=${cls} style=${`width:${(t.termStage[k] / Math.max(1, t.terms)) * 100}%`}></i>`)}</div>
        <div class="legend mt"><span><i style="background:var(--new)"></i>未学習 ${t.termStage.new}</span><span><i style="background:var(--learn)"></i>学習中 ${t.termStage.learn}</span><span><i style="background:var(--young)"></i>定着中 ${t.termStage.young}</span><span><i style="background:var(--master)"></i>習熟 ${t.termStage.master}</span></div>
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h2>トピック別のカバー率</h2><a href="#/topics">トピック ›</a></div>
      ${roots.length ? html`<div class="hbars">${roots.map(({ x, c }) => html`<a class="hbar" href=${'#/topic/' + x.id} style="text-decoration:none">
        <span>${x.name}</span>
        <div class="bar"><i class="young" style=${`width:${(c.consumed / c.items) * 100}%`}></i></div>
        <span>${Math.round((c.consumed / c.items) * 100)}%</span>
      </a>`)}</div>` : html`<p class="muted small">まだトピックがありません。</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>週次ふりかえり</h2>
        <button class="btn sm primary" disabled=${!aiReady() || busy} onClick=${() => run('w', async () => { const c = await createWeekly(); go('/create/' + c.id) })}>${busy ? html`<${Spinner} />` : html`<${Icon} name="sparkles" />`}この1週間をふりかえる</button></div>
      ${weeklies.length ? html`<div class="list">${weeklies.slice(0, 6).map(c => html`<a class="li" href=${'#/create/' + c.id}><div class="li-meta"><span>${c.data?.period}</span></div><div class="li-title">${c.title}</div></a>`)}</div>`
        : html`<p class="muted small">今週学んだこと・つながり・穴・来週やることを AI がまとめます。</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>バッジ</h2><span class="num small muted">${earned.size} / ${BADGES.length}</span></div>
      <div class="badges">${BADGES.map(b => html`<div class=${'badge' + (earned.has(b.id) ? '' : ' locked')}><${BadgeIcon} id=${b.id} on=${earned.has(b.id)} /><b>${b.name}</b><span>${b.desc}</span></div>`)}</div>
    </section>

    <div class="grid g2">
      <section class="card"><div class="card-head"><h2>最近の学習ログ</h2><a class="small" href="#/history">すべての履歴 ›</a></div><div class="list">${recent.map(a => html`<div class="li" style="grid-template-columns:minmax(0,1fr) auto;display:grid"><span class="small">${ACT_LABEL[a.type] || a.type}${a.type === 'badge' ? `「${BADGES.find(b => b.id === a.meta?.id)?.name || ''}」` : ''}</span><span class="small num muted">+${a.xp}　${relTime(a.occurred_at)}</span></div>`)}</div></section>
      <section class="card"><h2 class="mb">作ったもの</h2><${CreationsList} /></section>
    </div>
  </div>`
}
