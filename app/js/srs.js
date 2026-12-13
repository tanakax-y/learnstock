// 間隔反復（Anki 型の簡易版）。rating: 1=もう一度 2=難しい 3=普通 4=簡単
export const MASTER_DAYS = 21
export const newSrs = () => ({ due: null, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null })

export function stage(card) {
  const s = card?.srs || {}
  if (!s.last) return 'new'
  if (s.interval >= MASTER_DAYS) return 'master'
  if (s.interval >= 7) return 'young'
  return 'learn'
}
export const STAGE_LABEL = { new: '未学習', learn: '学習中', young: '定着中', master: '習熟' }

export function isDue(card, now = Date.now()) {
  const s = card?.srs
  if (!s?.last || card.suspended) return false
  return new Date(s.due).getTime() <= now
}

export function schedule(prev, rating, now = new Date()) {
  const s = { ...newSrs(), ...(prev || {}) }
  let { interval, ease, reps, lapses } = s
  let due
  if (rating === 1) {
    if (reps > 0) lapses++
    reps = 0
    interval = 0
    ease = Math.max(1.3, ease - 0.2)
    due = new Date(now.getTime() + 10 * 60 * 1000)
  } else {
    if (reps === 0) interval = rating === 4 ? 4 : 1
    else {
      const f = rating === 2 ? 1.2 : rating === 3 ? ease : ease * 1.3
      interval = Math.max(interval + 1, Math.round(interval * f))
    }
    ease = Math.min(3.0, Math.max(1.3, ease + (rating === 2 ? -0.15 : rating === 4 ? 0.15 : 0)))
    reps++
    due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + interval, 4, 0, 0)
  }
  return { due: due.toISOString(), interval, ease: Math.round(ease * 100) / 100, reps, lapses, last: now.toISOString() }
}

export function previewLabel(prev, rating) {
  const n = schedule(prev, rating)
  if (rating === 1) return '10分'
  return n.interval >= 30 ? `${Math.round(n.interval / 30)}か月` : `${n.interval}日`
}

/** 今日の復習セッション: 期限切れ（古い順）→ 新しいカード（1日の上限まで） */
export function buildSession(cards, { limit = 20, newLimit = 15, newDoneToday = 0, filter } = {}) {
  const pool = cards.filter(c => !c.suspended && (!filter || filter(c)))
  const now = Date.now()
  const due = pool.filter(c => isDue(c, now)).sort((a, b) => new Date(a.srs.due) - new Date(b.srs.due))
  const fresh = pool.filter(c => !c.srs?.last).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  const room = Math.max(0, newLimit - newDoneToday)
  return [...due, ...fresh.slice(0, room)].slice(0, limit)
}
