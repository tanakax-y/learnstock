// 設定の同期: 端末ごとの設定（localStorage）のうち、秘密でないものを creations（kind: 'settings'）に1件だけ持ち、
// Supabase との同期でほかの端末にも届ける。新しいブラウザでもログインすれば同じ設定で使える。
// AI のキーと接続先（keys・supabase）と、端末ごとに違う読み上げの声は同期しない
import * as store from './store.js'
import { settings, saveSettings } from './model.js'

const AT_KEY = 'learnstock.settingsAt' // この端末の設定がいつの内容か（同期した行の updated_at か、手元で変えた時刻）
const isRow = c => c.kind === 'settings' && !c.deleted

/** 同期してよい部分だけを取り出す */
function shareable(s) {
  const { keys, supabase, voice, ...rest } = structuredClone(s)
  if (rest.phrase) { delete rest.phrase.voice } // 声の名前は端末ごとに違う
  return rest
}
/** 届いた設定を、この端末だけのもの（キー・接続先・声）を残したまま重ねる */
function mergeRemote(local, data) {
  const next = { ...structuredClone(local), ...structuredClone(data) }
  next.keys = local.keys
  next.supabase = local.supabase
  next.voice = local.voice
  next.phrase = { ...(data.phrase || local.phrase), voice: local.phrase?.voice || '' }
  return next
}

const hasSaved = () => { try { return localStorage.getItem('learnstock.settings') != null } catch { return false } }
const localAt = () => { try { return localStorage.getItem(AT_KEY) || '' } catch { return '' } }
const setLocalAt = v => { try { localStorage.setItem(AT_KEY, v) } catch {} }
const latest = () => store.where('creations', isRow).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))

let applying = false
/** 手元で設定を変えたら、同期用の行に書く */
function push() {
  const data = shareable(settings())
  const rows = latest()
  if (rows[0] && JSON.stringify(rows[0].data) === JSON.stringify(data)) return
  if (rows[0]) store.patch('creations', rows[0].id, { data })
  else store.insert('creations', { kind: 'settings', ref_type: null, ref_id: null, title: '設定', data })
  for (const r of rows.slice(1)) store.remove('creations', r.id) // 2台で同時に作ったときの重複を片づける
  setLocalAt(new Date().toISOString())
}
/** ほかの端末で変えた設定が同期で届いていたら、この端末に反映する */
function pull() {
  const row = latest()[0]
  if (!row || row._dirty || !row.data) return
  if (localAt() && row.updated_at <= localAt()) return
  applying = true
  try { saveSettings(mergeRemote(settings(), row.data), { remote: true }) } finally { applying = false }
  setLocalAt(row.updated_at)
}

export function startSettingsSync() {
  // 同期が終わっても同期用の行がどこにも無いとき、この端末で設定を保存したことがあれば今の設定を送る。
  // 設定を一度も触っていない新しいブラウザ（初期設定のまま）は送らない。送ると、ほかの端末の設定を初期設定で上書きしてしまうため
  addEventListener('ls-sync', e => { const d = e.detail || {}; if (!d.running && !d.error && d.last && !latest().length && hasSaved()) push() })
  addEventListener('ls-settings', e => { if (!applying && !e.detail?.remote) push() })
  let timer = null
  store.subscribe(() => { clearTimeout(timer); timer = setTimeout(pull, 300) })
  pull()
}
