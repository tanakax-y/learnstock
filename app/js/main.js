// 起動・ルーティング・レイアウト・バックグラウンド処理（AI 整理・同期・LifeLog）
import { html, render, useState, useEffect, useStore, useEvent, Icon } from './ui.js'
import { useErrorBoundary } from 'htm/preact'
import * as store from './store.js'
import { settings, aiReady } from './model.js'
import { isDue } from './srs.js'
import { queue, processQueue } from './pipeline.js'
import * as sync from './sync.js'
import { schedulePush } from './lifelog.js'
import { Today } from './views/today.js'
import { Inbox, Library } from './views/library.js'
import { ItemView } from './views/item.js'
import { Quick } from './views/quick.js'
import { Review } from './views/review.js'
import { Terms, TermView } from './views/terms.js'
import { Topics, TopicView } from './views/topics.js'
import { MapView } from './views/map.js'
import { Feeds } from './views/feeds.js'
import { Add, Share } from './views/add.js'
import { Stats } from './views/stats.js'
import { CreationView } from './views/create.js'
import { Ask } from './views/ask.js'
import { Ponder } from './views/ponder.js'
import { History } from './views/history.js'
import { ChronoList, ChronoView } from './views/chrono.js'
import { startChronoBackground } from './chrono.js'
import { startSettingsSync } from './prefs.js'
import { Settings } from './views/settings.js'
import { Phrases } from './views/phrases.js'

const ROUTES = {
  today: Today, inbox: Inbox, library: Library, item: ItemView, quick: Quick, review: Review,
  terms: Terms, term: TermView, topics: Topics, topic: TopicView, map: MapView, feeds: Feeds,
  add: Add, share: Share, stats: Stats, create: CreationView, ask: Ask, settings: Settings, ponder: Ponder, history: History, phrases: Phrases,
  chrono: p => p.params.id ? html`<${ChronoView} ...${p} />` : html`<${ChronoList} ...${p} />`,
}
// 詳細画面は一覧のナビを光らせる
const NAV_OF = { item: 'library', term: 'terms', topic: 'topics', create: 'stats', share: 'add' }

function parseHash() {
  const h = decodeURI(location.hash.replace(/^#/, '')) || '/today'
  const [path, qs = ''] = h.split('?')
  const parts = path.split('/').filter(Boolean)
  const query = new URLSearchParams(location.hash.split('?')[1] || '')
  return { name: parts[0] || 'today', params: { id: parts[1] }, query, key: h, qs }
}

const NAV = [
  ['today', '今日', 'today'], ['quick', 'サクッと', 'quick'], ['review', '復習', 'review'], ['phrases', '英会話フレーズ', 'speaker'], ['inbox', '受信箱', 'inbox'],
  ['library', 'ライブラリ', 'library'], ['terms', 'ワード', 'terms'], ['topics', 'トピック', 'topics'], ['chrono', '時系列マップ', 'timeline'], ['map', 'つながりマップ', 'map'],
  ['feeds', 'フォロー', 'feeds'], ['ask', 'ストックに質問', 'ask'], ['ponder', '問い・要点', 'star'], ['history', '学習履歴', 'clock'], ['stats', '実績', 'stats'],
]
const TABS = [['today', '今日', 'today'], ['quick', 'サクッと', 'quick'], ['review', '復習', 'review'], ['terms', 'ワード', 'terms']]
const SHEET = [['phrases', '英会話', 'speaker'], ['inbox', '受信箱', 'inbox'], ['library', 'ライブラリ', 'library'], ['topics', 'トピック', 'topics'], ['chrono', '時系列', 'timeline'], ['map', 'マップ', 'map'], ['feeds', 'フォロー', 'feeds'], ['ask', '質問', 'ask'], ['ponder', '問い・要点', 'star'], ['history', '履歴', 'clock'], ['stats', '実績', 'stats'], ['add', '追加', 'add'], ['settings', '設定', 'settings']]

function counts() {
  const now = Date.now()
  const due = store.where('cards', c => !c.suspended && c.type !== 'phrase' && c.srs?.last && isDue(c, now)).length
  const phrases = store.where('cards', c => !c.suspended && c.type === 'phrase' && (!c.srs?.last || isDue(c, now))).length
  const inbox = store.where('items', i => (i.state || 'new') === 'new' && !i.later).length
  return { due, inbox, phrases }
}
const Dot = ({ n }) => n > 0 ? html`<span class="dot">${n > 99 ? '99+' : n}</span>` : ''

function QueuePill() {
  const q = useEvent('ls-queue', { ...queue })
  if (!q.running) return ''
  return html`<a class="queue-pill" href="#/inbox"><span class="spin"></span>AI が整理中 ${q.done + 1}/${q.total}${q.step ? `・${q.step}` : ''}</a>`
}

function SyncBadge() {
  const st = useEvent('ls-sync', { ...sync.syncState })
  const s = settings()
  if (!s.supabase.url) return html`<a href="#/settings?sec=sync" class="tiny muted">この端末だけに保存中</a>`
  return html`<a href="#/settings?sec=sync" class="tiny muted" style="text-decoration:none">${st.running ? '同期中…' : st.error ? html`<span style="color:var(--bad)">同期エラー</span>` : st.last ? '同期済み' : '未同期'}</a>`
}

function Toasts() {
  const [list, setList] = useState([])
  useEffect(() => {
    let n = 0
    const f = e => {
      const id = ++n
      const t = { id, ...e.detail }
      setList(l => [...l.slice(-3), t])
      setTimeout(() => setList(l => l.filter(x => x.id !== id)), t.kind === 'err' ? 6500 : t.short ? 1600 : 3200)
    }
    addEventListener('ls-toast', f)
    return () => removeEventListener('ls-toast', f)
  }, [])
  return html`<div class="toast-wrap" role="status" aria-live="polite">${list.map(t => html`<div class=${'toast ' + (t.kind || '')}>${t.text}</div>`)}</div>`
}

/** 1つの画面のエラーでアプリ全体が止まらないようにする */
function Guard({ children }) {
  const [err, reset] = useErrorBoundary(e => console.error('画面の表示でエラー', e))
  if (err) return html`<div class="card stack"><h2>この画面を表示できませんでした</h2><p class="small muted">${String(err?.message || err)}</p>
    <div class="row"><button class="btn" onClick=${reset}>もう一度</button><a class="btn ghost" href="#/today">今日へ</a></div></div>`
  return children
}

function App() {
  useStore()
  const [route, setRoute] = useState(parseHash())
  const [sheet, setSheet] = useState(false)
  useEffect(() => {
    const f = () => { const r = parseHash(); setRoute(prev => { if (prev.name !== r.name || prev.params.id !== r.params.id) scrollTo(0, 0); return r }); setSheet(false) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  const View = ROUTES[route.name] || Today
  const nav = NAV_OF[route.name] || route.name
  const c = counts()
  const badge = k => k === 'review' ? c.due : k === 'inbox' ? c.inbox : k === 'phrases' ? c.phrases : 0
  return html`<div class="app">
    <aside class="side" aria-label="メニュー">
      <a class="brand" href="#/today"><span class="brand-mark">LS</span><span class="brand-name">まなびストック<small>LearnStock</small></span></a>
      <a class="btn primary block" href="#/add" style="margin-bottom:10px"><${Icon} name="add" />追加</a>
      <nav class="nav">${NAV.map(([k, l, i]) => html`<a href=${'#/' + k} class=${nav === k ? 'on' : ''} aria-current=${nav === k ? 'page' : null}><${Icon} name=${i} />${l}<${Dot} n=${badge(k)} /></a>`)}
        <div class="nav-sep"></div>
        <a href="#/settings" class=${nav === 'settings' ? 'on' : ''}><${Icon} name="settings" />設定</a>
      </nav>
      <div class="side-foot"><${SyncBadge} />${!store.persistent && html`<div style="color:var(--warn)">一時保存モード</div>`}</div>
    </aside>
    <main class="main" id="main">
      <${QueuePill} />
      <${Guard} key=${route.key}><${View} params=${route.params} query=${route.query} /><//>
    </main>
    ${!['add', 'share', 'quick', 'review', 'phrases'].includes(route.name) && html`<a class="fab" href="#/add" aria-label="追加"><${Icon} name="add" /></a>`}
    <nav class="tabbar" aria-label="タブ">
      ${TABS.map(([k, l, i]) => html`<a href=${'#/' + k} class=${nav === k ? 'on' : ''}><${Icon} name=${i} />${l}<${Dot} n=${badge(k)} /></a>`)}
      <a href="#" onClick=${e => { e.preventDefault(); setSheet(true) }} class=${!TABS.some(t => t[0] === nav) ? 'on' : ''}><${Icon} name="more" />メニュー<${Dot} n=${c.inbox + c.phrases} /></a>
    </nav>
    ${sheet && html`<div class="sheet-back" onClick=${e => e.target === e.currentTarget && setSheet(false)}>
      <div class="sheet" role="dialog" aria-label="メニュー">
        <div class="row spread mb"><b>メニュー</b><${SyncBadge} /></div>
        <div class="sheet-grid">${SHEET.map(([k, l, i]) => html`<a href=${'#/' + k}><${Icon} name=${i} />${l}${badge(k) ? html`<span class="num tiny muted">${badge(k)}</span>` : ''}</a>`)}</div>
      </div></div>`}
    <${Toasts} />
  </div>`
}


/** ログイン画面。ログインするまでアプリの中身は表示しない（データはログインと RLS で守られている） */
function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  useEffect(() => { sync.supabase() }, []) // メールのリンクで開いたときのログイン情報を読み取る
  const go = async fn => { setBusy(true); setMsg(null); try { await fn() } catch (e) { setMsg({ bad: true, text: String(e?.message || e) }) } finally { setBusy(false) } }
  return html`<div class="login-wrap"><form class="card stack login" onSubmit=${e => { e.preventDefault(); go(async () => { await sync.signIn(email, pw); location.reload() }) }}>
    <div class="row" style="gap:10px"><span class="brand-mark">LS</span><b>まなびストック にログイン</b></div>
    <div class="field"><label>メールアドレス</label><input class="input" type="email" autocomplete="username" value=${email} onInput=${e => setEmail(e.target.value)} /></div>
    <div class="field"><label>パスワード</label><input class="input" type="password" autocomplete="current-password" value=${pw} onInput=${e => setPw(e.target.value)} /></div>
    <button class="btn primary" disabled=${!email || !pw || busy}>ログイン</button>
    <button type="button" class="btn ghost" disabled=${!email || busy} onClick=${() => go(async () => { await sync.signInMagic(email); setMsg({ text: 'ログイン用のリンクをメールで送りました' }) })}>メールでリンクを受け取る</button>
    ${msg && html`<p class=${'note ' + (msg.bad ? 'bad' : '')}>${msg.text}</p>`}
    <p class="hint">LifeLog と同じアカウントでログインします。一度ログインすれば、電波が無いときも開けます。</p>
  </form></div>`
}

// ---------- バックグラウンド ----------
let syncTimer = null
async function trySync(reason) {
  const s = settings()
  if (!s.supabase.url || !s.supabase.anonKey || !s.supabase.autoSync) return
  try {
    if (!(await sync.session())) return
    await sync.syncNow()
    // 他の端末やメール・ショートカットから届いた資料を整理する
    if (s.autoProcess && aiReady()) processQueue({ auto: true })
  } catch (e) { console.warn('同期に失敗', reason, e) }
}
function anyDirty() { return store.TABLES.some(t => store.dirty(t).length > 0) }

function startBackground() {
  setTimeout(() => { trySync('boot'); if (settings().autoProcess && aiReady()) processQueue({ auto: true }) }, 800)
  let lastVisible = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (Date.now() - lastVisible > 60000) trySync('visible')
    lastVisible = Date.now()
  })
  store.subscribe(() => {
    clearTimeout(syncTimer)
    syncTimer = setTimeout(() => { if (anyDirty()) trySync('change') }, 15000)
    schedulePush()
  })
  addEventListener('online', () => trySync('online'))
  // 追っているテーマの時系列マップを、新しい資料・フォロー新着・Web の一次情報で更新する
  startChronoBackground()
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') return // 開発中はキャッシュしない
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW 登録に失敗', e))
}

async function boot() {
  // Web Share Target（Android / PC）: ?url=&title=&text= で開かれたら共有画面へ
  const sp = new URLSearchParams(location.search)
  if (['url', 'title', 'text'].some(k => sp.get(k))) {
    const q = new URLSearchParams()
    for (const k of ['url', 'title', 'text']) if (sp.get(k)) q.set(k, sp.get(k))
    history.replaceState(null, '', location.pathname + '#/share?' + q.toString())
  }
  await store.init()
  registerSW()
  // ログインしていなければログイン画面だけを出す。ログイン・ログアウトしたら読み込み直す
  if (!sync.hasStoredSession()) {
    render(html`<${Login} />`, document.getElementById('app'))
    sync.onAuthChange(event => { if (event === 'SIGNED_IN') location.reload() })
    return
  }
  render(html`<${App} />`, document.getElementById('app'))
  sync.onAuthChange(event => { if (event === 'SIGNED_OUT') location.reload() })
  startSettingsSync()
  startBackground()
}

boot().catch(e => {
  console.error(e)
  document.getElementById('app').innerHTML = `<div class="boot err"><div class="boot-mark">!</div><p>起動できませんでした。</p><p class="small">${String(e?.message || e).replace(/[<>&]/g, '')}</p><p class="small">通信状態を確認して再読み込みしてください。</p></div>`
})
