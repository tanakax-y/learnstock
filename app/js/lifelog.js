// LifeLog（tb_daily_items / tb_daily_values）への書き込み
// - 数値項目: その日の値をそのまま書く
// - チェック項目: しきい値に届いたら "1"（届かない日は書かない＝手入力を消さない）
// - テキスト項目: 「📚 LearnStock: …」の1行だけを置き換え、ほかの行はそのまま
import { supabase, session } from './sync.js'
import { settings, localDay } from './model.js'
import { dayStats } from './gamify.js'

export const METRICS = {
  read: '記事を消化した数（要約以上）',
  fullRead: '読了した数',
  review: '復習したカード枚数',
  correct: '正解した枚数',
  terms: '新しく覚えた用語の数',
  english: '英単語カードの復習枚数',
  xp: 'その日の XP',
  summary: 'まとめの1行（テキスト項目向け）',
}
const MARK = '📚 LearnStock:'

export async function listDailyItems() {
  const sb = await supabase()
  if (!sb || !(await session())) throw new Error('Supabase にログインしてください')
  const { data, error } = await sb.from('tb_daily_items').select('id,name,icon,kind,unit,hidden').order('position')
  if (error) throw new Error(`LifeLog の項目を読めませんでした: ${error.message}`)
  return data.filter(d => !d.hidden)
}

function summaryLine(s) {
  const parts = []
  if (s.read) parts.push(`記事${s.read}本`)
  if (s.review) parts.push(`復習${s.review}枚（正解${s.correct}）`)
  if (s.terms) parts.push(`新語${s.terms}`)
  parts.push(`${s.xp}XP`)
  return `${MARK} ${parts.join('・')}`
}

let timer = null
export function schedulePush() {
  const s = settings().lifelog
  if (!s.enabled || !s.rules?.length) return
  clearTimeout(timer)
  timer = setTimeout(() => pushLifelog().catch(e => console.warn('LifeLog 連携に失敗', e)), 4000)
}

export async function pushLifelog(day = localDay()) {
  const cfg = settings().lifelog
  if (!cfg.enabled || !cfg.rules?.length) return []
  const sb = await supabase()
  if (!sb || !(await session())) return []
  const st = dayStats(day)
  const results = []
  for (const r of cfg.rules) {
    if (!r.item_id) continue
    const raw = r.metric === 'summary' ? summaryLine(st) : (st[r.metric] ?? 0)
    let value = null
    if (r.kind === 'check' || r.kind === 'habit') {
      if (Number(raw) >= (Number(r.threshold) || 1)) value = '1'
    } else if (r.kind === 'text') {
      const line = r.metric === 'summary' ? raw : `${MARK} ${METRICS[r.metric]} ${raw}`
      const { data } = await sb.from('tb_daily_values').select('value').eq('item_id', r.item_id).eq('day', day).maybeSingle()
      const lines = String(data?.value || '').split('\n').filter(l => l && !l.startsWith(MARK))
      value = [...lines, line].join('\n')
    } else {
      if (Number(raw) > 0) value = String(raw)
    }
    if (value == null) continue
    const { error } = await sb.from('tb_daily_values').upsert({ item_id: r.item_id, day, value, updated_at: new Date().toISOString() }, { onConflict: 'item_id,day' })
    results.push({ name: r.item_name, value, error: error?.message })
  }
  return results
}
