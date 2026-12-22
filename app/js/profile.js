// あなたについて（職業・仕事・興味・注目・学びの目的）。問いや仮説をこの人向けにするために AI に渡す。
// 端末ごとの設定ではなく、同期される creations（kind: 'profile'）に1件だけ持つので、PC とスマホで共有される
import * as store from './store.js'

export const PROFILE_FIELDS = [
  ['role', '職業・立場', '例: 製造業の経営企画（課長）、IT コンサル、大学院生'],
  ['work', '仕事の内容・担当', '例: 中期経営計画づくり、新規事業の調査、部下5人のマネジメント'],
  ['interests', '興味・関心', '例: AI エージェントの業務活用、組織づくり、行動経済学'],
  ['focus', 'いま注目していること・追っているテーマ', '例: 生成 AI で部署の業務をどう変えるか、来期の DX 予算の使い道'],
  ['goal', '学びの目的・伸ばしたい力', '例: 経営陣に AI 活用を提案できるようになりたい。仮説を立てる力をつけたい'],
]

const isProfile = c => c.kind === 'profile' && !c.deleted
/** 生成物の一覧や数に入れない内部用の kind */
export const INTERNAL_CREATION_KINDS = new Set(['ponder', 'profile', 'chrono', 'settings'])

export function getProfile() {
  const rows = store.where('creations', isProfile).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
  return rows[0]?.data || {}
}

export function saveProfile(data) {
  const clean = Object.fromEntries(PROFILE_FIELDS.map(([k]) => [k, String(data[k] || '').trim()]))
  const rows = store.where('creations', isProfile).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
  if (rows[0]) store.patch('creations', rows[0].id, { data: clean })
  else store.insert('creations', { kind: 'profile', ref_type: null, ref_id: null, title: 'あなたについて', data: clean })
  for (const r of rows.slice(1)) store.remove('creations', r.id) // 2台で同時に作ったときの重複を片づける
}

/** AI に渡す文章。何も入っていなければ空文字 */
export function profileText(p = getProfile()) {
  return PROFILE_FIELDS.filter(([k]) => String(p[k] || '').trim()).map(([k, label]) => `- ${label}: ${String(p[k]).trim()}`).join('\n')
}
