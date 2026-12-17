// AI 処理パイプライン: 資料 → 要約・用語・クイズ・関係・年表 をストックに統合
import * as store from './store.js'
import * as P from './prompts.js'
import { generate, generateJSON, generateImage, AIError, transientKind } from './ai.js'
import { fetchRemote, extractHtml } from './ingest.js'
import { candidatesFor, topicTimeline, searchItems } from './related.js'
import { upsertTerm, linkTermRelations, ensureTopicPath, topicPath, topicDescendants } from './actions.js'
import { log, dayStats } from './gamify.js'
import { newSrs } from './srs.js'
import { profileText } from './profile.js'
import { settings, aiReady, localDay, dayOf, itemDate, isYouTube, sourceFromUrl, nowISO, clamp, uniq, addDays, norm } from './model.js'

const BODY_LIMIT = 150000
// サーバー経由では送れる大きさに上限がある（約300KB を超えると Supabase まで届かず止まる）ので、本文を短めに切る
const SERVER_BODY_LIMIT = 60000
const bodyLimit = () => settings().provider === 'server' ? SERVER_BODY_LIMIT : BODY_LIMIT

// ---------- キュー ----------
export const queue = { running: false, current: null, step: '', done: 0, total: 0, errors: 0, pausedUntil: 0, pauseReason: '' }
const emit = () => dispatchEvent(new CustomEvent('ls-queue', { detail: { ...queue } }))
const running = new Set()
const PAUSE_KEY = 'ls-ai-pause'
let resumeTimer = null
const deferred = new Map() // 資料ID → 混雑などで後回しにした時刻
let busyStreak = 0

// Gemini の1日の枠が戻るまで（アメリカ太平洋時間の0時＝日本時間の午後5時ごろ）の時間
function msToQuotaReset() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]))
  return ((24 - Number(p.hour)) * 3600 - Number(p.minute) * 60 - Number(p.second)) * 1000 + 5 * 60000
}
function pauseFor(ms, reason) {
  queue.pausedUntil = Date.now() + ms
  queue.pauseReason = reason
  try { localStorage.setItem(PAUSE_KEY, JSON.stringify({ until: queue.pausedUntil, reason })) } catch {}
  clearTimeout(resumeTimer)
  resumeTimer = setTimeout(() => processQueue({ auto: true }), ms + 1000)
}
try { const p = JSON.parse(localStorage.getItem(PAUSE_KEY) || 'null'); if (p && p.until > Date.now()) Object.assign(queue, { pausedUntil: p.until, pauseReason: p.reason }) } catch {}

/** エラーになった資料をまとめて処理待ちに戻す（onlyTransient: 混雑・上限によるものだけ） */
export function requeueErrors({ onlyTransient = false } = {}) {
  const list = store.where('items', i => i.status === 'error' && (!onlyTransient || transientKind(i.error)))
  for (const it of list) store.patch('items', it.id, { status: 'queued', error: '' })
  return list.length
}

/** 処理待ちを順に整理する。auto: 自動で呼ばれたとき（上限で休んでいる間は何もしない） */
export async function processQueue({ auto = false } = {}) {
  if (queue.running || !aiReady()) return
  if (auto && queue.pausedUntil > Date.now()) return
  queue.pausedUntil = 0; queue.pauseReason = ''
  try { localStorage.removeItem(PAUSE_KEY) } catch {}
  // 10分以上「処理中」のまま止まったものは待ちに戻す
  for (const it of store.where('items', i => i.status === 'processing' && !running.has(i.id) && Date.now() - new Date(i.updated_at) > 6e5)) store.patch('items', it.id, { status: 'queued' })
  // 混雑や上限でエラーになったものは、自動でもう一度並べる
  requeueErrors({ onlyTransient: true })
  // 混雑などで失敗した資料は列の後ろに回し、同じ1件で止まり続けないようにする
  const todo = () => store.where('items', i => i.status === 'queued')
    .sort((a, b) => ((deferred.get(a.id) || 0) - (deferred.get(b.id) || 0)) || (a.created_at < b.created_at ? -1 : 1))
  let list = todo()
  if (!list.length) { emit(); return }
  Object.assign(queue, { running: true, done: 0, total: list.length, errors: 0 })
  emit()
  try {
    while ((list = todo()).length) {
      const it = list[0]
      queue.current = it.id
      queue.total = Math.max(queue.total, queue.done + list.length)
      emit()
      try {
        await processItem(it.id, { onStep: s => { queue.step = s; emit() } })
        busyStreak = 0
      } catch (e) {
        const kind = transientKind(e?.message || e)
        if (kind) {
          // 待てば直るので、エラーにせず処理待ちに戻して休む
          store.patch('items', it.id, { status: 'queued', error: '' })
          deferred.set(it.id, Date.now())
          if (kind === 'daily') pauseFor(msToQuotaReset(), 'Gemini の1日の上限に達したため')
          else if (kind === 'rate') pauseFor(70000, 'Gemini の1分あたりの上限に達したため')
          else { busyStreak++; pauseFor(Math.min(2 * 60000, 20000 * busyStreak), 'Gemini が混み合っているため') } // 混雑は数十秒で直ることが多いので、長く休まない
          break
        }
        queue.errors++; console.warn('処理に失敗', it.title, e)
      }
      queue.done++
      emit()
    }
  } finally {
    Object.assign(queue, { running: false, current: null, step: '' })
    emit()
  }
}

export async function processItem(id, { onStep } = {}) {
  let item = store.get('items', id)
  if (!item || running.has(id)) return
  running.add(id)
  store.patch('items', id, { status: 'processing', error: '' })
  try {
    const body = await store.getBody(id)
    let text = body?.text || ''
    let video = null, transcribed = false
    if (!text && item.url) {
      if (isYouTube(item.url) && (settings().provider === 'gemini' || (settings().provider === 'server' && settings().serverProvider === 'gemini'))) {
        // まず動画を文字に起こして原文として保存し、要約はその文字起こしから作る（動画を見せるのは1回だけ）
        onStep?.('動画を文字起こし中')
        try {
          const t = String(await generate({ ...P.transcribeVideo({ title: item.title }), video: item.url, json: false }) || '').trim()
          if (t.length >= 300) { text = t; transcribed = true; store.putBody(id, t) }
        } catch (e) { console.warn('文字起こしに失敗したので動画から直接要約します', e) }
        if (!text) video = item.url
      } else {
        onStep?.('本文を取得中')
        const r = await fetchRemote(item.url)
        const ex = /html/.test(r.contentType || '') ? await extractHtml(r.body, r.url || item.url) : { text: r.body, title: '' }
        text = ex.text || ''
        if (text.length < 200) throw new Error(isYouTube(item.url)
          ? 'YouTube は文字起こしを貼り付けるか、Gemini を使うと動画から直接要約できます'
          : '本文を取得できませんでした（有料記事やログインが必要なページは本文を貼り付けてください）')
        store.putBody(id, text)
        item = store.patch('items', id, {
          title: item.title || ex.title || '', author: item.author || ex.byline || '',
          published_at: item.published_at || ex.published || null, source: item.source || ex.siteName || sourceFromUrl(item.url),
        })
      }
    }
    if (!text && !video) throw new Error('本文がありません。本文を貼り付けるか、URL を確認してください')
    const limit = bodyLimit()
    const truncated = text.length > limit
    const cands = candidatesFor(`${item.title}\n${text.slice(0, 4000)}`, id, 25)
      .map((c, i) => ({ i: i + 1, id: c.id, date: dayOf(itemDate(c)) || String(itemDate(c)).slice(0, 10), title: c.title, tldr: c.summary?.tldr || '' }))
    onStep?.('AIが整理中')
    const p = P.analyze({
      meta: { title: item.title, url: item.url, source: item.source, kind: item.kind, captured_at: dayOf(item.captured_at), published_at: item.published_at, user_note: item.note || undefined, video: video ? '動画を直接見て整理してください' : undefined },
      text: truncated ? text.slice(0, limit) : (text || '（本文なし。動画の内容から整理してください）'),
      truncated, topics: topicPaths(), knownTerms: topTerms(150), candidates: cands, today: localDay(), profile: profileText(),
    })
    const out = await generateJSON({ ...p, video })
    onStep?.('ストックに統合中')
    applyAnalysis(store.get('items', id), out, cands, { truncated, transcribed })
  } catch (e) {
    store.patch('items', id, { status: 'error', error: String(e?.message || e) })
    throw e
  } finally {
    running.delete(id)
  }
}

export function topicPaths() {
  return store.all('topics').filter(t => !store.where('topics', c => c.parent_id === t.id).length).map(t => topicPath(t.id).map(x => x.name)).slice(0, 120)
}
export function topTerms(n) {
  return store.all('terms').sort((a, b) => (b.item_ids?.length || 0) - (a.item_ids?.length || 0)).slice(0, n).map(t => t.name)
}

function cleanCard(c) {
  if (!c || !c.question || c.answer == null) return null
  const card = { type: c.type, question: String(c.question).trim(), answer: String(c.answer).trim(), explanation: String(c.explanation || '').trim(), choices: [] }
  if (c.type === 'mcq') {
    const choices = (c.choices || []).map(x => String(x).trim()).filter(Boolean)
    if (choices.length < 2) return null
    if (!choices.includes(card.answer)) {
      const k = /^[A-DＡ-Ｄ1-4１-４]$/.test(card.answer) ? 'ABCD'.indexOf(card.answer.normalize('NFKC').replace(/[1-4]/, d => 'ABCD'[d - 1])) : -1
      if (k >= 0 && choices[k]) card.answer = choices[k]
      else { const hit = choices.find(x => x.includes(card.answer) || card.answer.includes(x)); if (!hit) return null; card.answer = hit }
    }
    card.choices = choices
  } else if (c.type === 'tf') {
    card.answer = /^(正|true|○|◯|yes|はい)/i.test(card.answer) ? '正' : '誤'
  } else if (c.type === 'cloze') {
    if (!/\{\{.+?\}\}/.test(card.question)) {
      if (card.question.includes(card.answer)) card.question = card.question.replace(card.answer, `{{${card.answer}}}`)
      else return null
    }
  } else card.type = 'qa'
  return card
}

export function applyAnalysis(item, out, cands = [], { truncated = false, transcribed = false } = {}) {
  if (!item || !out || typeof out !== 'object') throw new AIError('AIの返答が空でした')
  const s = out.summary || {}
  // 再処理のときは、まだ解いていない古いカード・関係・年表を消す
  for (const c of store.where('cards', c => c.item_id === item.id && !c.srs?.last)) store.remove('cards', c.id)
  for (const l of store.where('links', l => l.from_type === 'item' && l.from_id === item.id)) store.remove('links', l.id)
  for (const e of store.where('timeline', e => e.item_id === item.id)) store.remove('timeline', e.id)

  const topicIds = uniq((out.topics || []).slice(0, 3).map(p => ensureTopicPath(Array.isArray(p) ? p : [p])))
  const mainTopic = topicIds[0] || null

  const termIds = []
  for (const t of (out.terms || []).slice(0, 16)) {
    if (!t?.name || !t.definition) continue
    const { term } = upsertTerm(t, { item, topic_id: mainTopic })
    termIds.push(term.id)
  }
  for (const id of termIds) linkTermRelations(store.get('terms', id))

  for (const raw of (out.cards || []).slice(0, 12)) {
    const c = cleanCard(raw)
    if (c) store.insert('cards', { ...c, item_id: item.id, topic_id: mainTopic, srs: newSrs() })
  }

  for (const r of out.relations || []) {
    const cand = cands[Number(r.index) - 1]
    if (cand && cand.id !== item.id) store.insert('links', { from_type: 'item', from_id: item.id, to_type: 'item', to_id: cand.id, type: r.type || 'same_topic', reason: r.reason || '' })
  }
  for (const e of (out.timeline || []).slice(0, 8)) {
    if (!e?.date || !e.event || !/^\d{4}/.test(e.date)) continue
    const tid = (Array.isArray(e.topic) && e.topic.length ? ensureTopicPath(e.topic) : null) || mainTopic
    store.insert('timeline', { date: String(e.date).slice(0, 10), event: e.event, item_id: item.id, topic_id: tid })
  }

  const st = settings()
  const userTitle = item.title && !/^https?:/.test(item.title)
  store.patch('items', item.id, {
    title: userTitle ? item.title : (out.title || item.title || '無題'),
    lang: out.lang || item.lang || 'ja',
    published_at: item.published_at || (/^\d{4}-\d{2}-\d{2}$/.test(out.published_at || '') ? out.published_at : null),
    kind: item.kind === 'article' && ['video', 'transcript', 'research', 'note'].includes(out.kind) && item.via !== 'share' ? out.kind : item.kind,
    summary: {
      tldr: s.tldr || '', short: s.short || '', points: (s.points || []).slice(0, 15), detail_md: s.detail_md || '',
      why_it_matters: s.why_it_matters || '', questions: (s.questions || []).slice(0, 4),
      // 問いごとの仮説（[問いの番号][何案目]）。「別の回答」で後から足せる
      q_hyps: (s.questions || []).slice(0, 4).map((_, i) => { const h = String((s.question_hypotheses || [])[i] || '').trim(); return h ? [h] : [] }),
    },
    importance: clamp(Math.round(Number(out.importance) || 3), 1, 5),
    est_minutes: Math.max(1, Math.round(Number(out.est_minutes) || 5)),
    tags: uniq((out.tags || []).map(String)).slice(0, 10),
    use_cases: uniq((out.use_cases || []).map(x => String(x).trim())).slice(0, 4),
    topic_ids: topicIds, term_ids: uniq(termIds),
    status: 'ready', error: '', processed_at: nowISO(),
    ai_meta: { provider: st.provider === 'server' ? 'server:' + st.serverProvider : st.provider, model: st.provider === 'server' ? '' : st.models[st.provider], truncated,
      ...(transcribed || item.ai_meta?.transcript ? { transcript: true } : {}) },
  })
}

// ---------- 気になる言葉 ----------
export async function explainAndAddTerm(name, { hint = '' } = {}) {
  const out = await generateJSON(P.explainTerm({ name, hint, knownTerms: topTerms(150) }))
  if (!out?.name) throw new AIError('用語の説明を作れませんでした')
  const topic_id = Array.isArray(out.topic) && out.topic.length ? ensureTopicPath(out.topic) : null
  const { term, created } = upsertTerm(out, { starred: true, topic_id })
  if (!created) store.patch('terms', term.id, { starred: true, background: term.background || out.background, related_names: term.related_names })
  for (const raw of (out.cards || []).slice(0, 3)) { const c = cleanCard(raw); if (c) store.insert('cards', { ...c, term_id: term.id, topic_id, srs: newSrs() }) }
  linkTermRelations(store.get('terms', term.id))
  return store.get('terms', term.id)
}

// ---------- トピックの流れ ----------
export async function buildEvolution(topicId) {
  const t = store.get('topics', topicId)
  const ids = topicDescendants(topicId)
  let rows = topicTimeline(ids).map(r => r.kind === 'item'
    ? `${r.date}｜資料｜${r.item.title}｜${r.item.summary?.tldr || ''}｜${(r.item.summary?.points || []).slice(0, 2).join(' / ')}`
    : `${r.date}｜出来事｜${r.event.event}`)
  if (!rows.length) throw new AIError('このトピックにはまだ資料がありません')
  if (rows.length > 160) rows = rows.slice(-160)
  const out = await generateJSON(P.evolution({ topic: topicPath(topicId).map(x => x.name).join(' > '), rows, today: localDay() }))
  const count = store.where('items', it => (it.topic_ids || []).some(x => ids.has(x))).length
  store.patch('topics', topicId, { evolution: out, evolution_at: nowISO(), evolution_count: count })
  return out
}

// ---------- フォローのひとこと要約 ----------
export async function digestEntries(feed, entries) {
  if (!entries.length || !aiReady()) return
  const chunk = entries.slice(0, 25)
  const out = await generateJSON(P.feedDigest({ feed: feed.title || feed.url, entries: chunk.map((e, i) => ({ i: i + 1, title: e.title, snippet: e.snippet })) }))
  for (const d of out.entries || []) {
    const e = chunk[Number(d.i) - 1]
    if (e) store.patch('feed_entries', e.id, { digest: d.digest || '', importance: clamp(Number(d.importance) || 3, 1, 5), tags: d.tags || [] })
  }
  if (out.overview_md) store.patch('feeds', feed.id, { overview_md: out.overview_md, overview_at: nowISO() })
}

// ---------- 生成物 ----------
export async function materialFor(ref) {
  if (ref.type === 'item') {
    const it = store.get('items', ref.id)
    const body = await store.getBody(it.id)
    const s = it.summary || {}
    return { title: it.title, material: `# ${it.title}\n出典: ${it.source || ''} ${it.published_at || ''}\n\n## 要約\n${s.detail_md || s.short || ''}\n\n## 要点\n${(s.points || []).map(p => '- ' + p).join('\n')}\n\n## 本文（抜粋）\n${(body?.text || '').slice(0, 20000)}` }
  }
  const t = store.get('topics', ref.id)
  const ids = topicDescendants(ref.id)
  const items = store.where('items', it => (it.topic_ids || []).some(x => ids.has(x)))
  const terms = store.where('terms', x => ids.has(x.topic_id))
  return {
    title: topicPath(ref.id).map(x => x.name).join(' > '),
    material: `# ${t.name}\n${t.evolution?.story_md || ''}\n\n## 集めた資料\n${items.map(it => `- ${dayOf(itemDate(it))} ${it.title}: ${it.summary?.tldr || ''}\n  ${(it.summary?.points || []).slice(0, 3).join(' / ')}`).join('\n')}\n\n## 用語\n${terms.map(x => `- ${x.name}: ${x.definition}`).join('\n')}`,
  }
}
const refTitle = ref => ref.type === 'item' ? store.get('items', ref.id)?.title : topicPath(ref.id).map(x => x.name).join(' > ')

export async function createOnePager(ref) {
  const m = await materialFor(ref)
  const data = await generateJSON(P.onePager(m))
  return saveCreation('onepager', ref, data.title || m.title, data)
}
export async function createPodcast(ref, minutes = 5) {
  const m = await materialFor(ref)
  const data = await generateJSON(P.podcast({ ...m, minutes }))
  return saveCreation('podcast', ref, data.title || m.title, data)
}
export async function createDeepDive(ref) {
  const m = await materialFor(ref)
  const data = await generateJSON(P.deepDive(m))
  return saveCreation('deepdive', ref, `深掘り: ${m.title}`, data)
}
export const IMAGE_STYLES = {
  infographic: 'clean editorial infographic, flat vector, limited palette of teal, sand and magenta, generous whitespace',
  metaphor: 'conceptual illustration using a visual metaphor, flat shapes, calm colors, no text',
  map: 'stylized topographic map where ideas are islands connected by routes, survey-map style, teal sea and sand land',
}
export async function createImage(ref, style = 'infographic') {
  const m = await materialFor(ref)
  const p = await generateJSON(P.imagePrompt({ ...m, style: IMAGE_STYLES[style] || style }))
  const img = await generateImage(p.prompt)
  const dataUrl = await shrinkImage(`data:${img.mime};base64,${img.b64}`)
  return saveCreation('image', ref, p.caption || m.title, { prompt: p.prompt, caption: p.caption, image: dataUrl })
}
function saveCreation(kind, ref, title, data) {
  const row = store.insert('creations', { kind, ref_type: ref?.type || null, ref_id: ref?.id || null, title: title || refTitle(ref) || '', data })
  log('creation', { ref_id: row.id, ref_table: 'creations', meta: { kind } })
  return row
}
/** 同期しやすいよう JPEG に縮める */
function shrinkImage(src, max = 1024) {
  return new Promise(res => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      res(c.toDataURL('image/jpeg', 0.82))
    }
    img.onerror = () => res(src)
    img.src = src
  })
}

// ---------- 週次ふりかえり ----------
export async function createWeekly() {
  const end = new Date()
  const days = Array.from({ length: 7 }, (_, i) => localDay(addDays(end, -i)))
  const set = new Set(days)
  const acts = store.where('activity', a => set.has(a.day))
  const readIds = uniq(acts.filter(a => a.type.startsWith('item_') && a.type !== 'item_added').map(a => a.ref_id))
  const items = readIds.map(id => store.get('items', id)).filter(Boolean)
  const termIds = uniq(acts.filter(a => a.type === 'term_added').map(a => a.ref_id))
  const topicCount = new Map()
  for (const it of items) for (const t of it.topic_ids || []) topicCount.set(t, (topicCount.get(t) || 0) + 1)
  const stats = days.reduce((acc, d) => { const s = dayStats(d); acc.xp += s.xp; acc.read += s.read; acc.review += s.review; acc.correct += s.correct; acc.terms += s.terms; return acc }, { xp: 0, read: 0, review: 0, correct: 0, terms: 0 })
  const out = await generateJSON(P.weeklyReview({
    period: `${days[6]} 〜 ${days[0]}`, stats,
    items: items.map(it => `- ${it.title}: ${it.summary?.tldr || ''}`),
    terms: termIds.map(id => store.get('terms', id)?.name).filter(Boolean),
    topics: [...topicCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => store.get('topics', id)?.name).filter(Boolean),
  }))
  const row = store.insert('creations', { kind: 'weekly', ref_type: null, ref_id: null, title: out.headline || `${days[6]}〜${days[0]} のふりかえり`, data: { ...out, period: `${days[6]} 〜 ${days[0]}`, stats } })
  log('weekly', { ref_id: row.id, ref_table: 'creations' })
  return row
}

// ---------- ストックに質問 ----------
export async function askStock(question) {
  const hits = searchItems(question, 10)
  const termHits = store.where('terms', t => question.includes(t.name) || (t.aliases || []).some(a => a && question.includes(a)))
  const sources = hits.map((it, i) => ({ i: i + 1, id: it.id, date: dayOf(itemDate(it)), title: it.title, text: `${it.summary?.tldr || ''}\n${(it.summary?.points || []).join('\n')}` }))
  if (termHits.length) sources.push(...termHits.slice(0, 4).map((t, k) => ({ i: sources.length + k + 1, term: t.id, date: '', title: `用語: ${t.name}`, text: `${t.definition}\n${t.background || ''}` })))
  const out = await generateJSON(P.ask({ question, sources }))
  return { ...out, sources }
}

// ---------- 考えを深める問いの仮説（item.summary.q_hyps[問いの番号] に何案でも足せる） ----------
/** 問い i に、これまでと違う見方の仮説を1つ足す。仮説がまだ無い（古い資料）ときは最初の仮説になる */
export async function addQuestionHypothesis(itemId, i) {
  const it = store.get('items', itemId)
  const question = it?.summary?.questions?.[i]
  if (!question) throw new Error('問いが見つかりません')
  const previous = (it.summary.q_hyps?.[i] || []).slice(-4)
  const material = (await materialFor({ type: 'item', id: itemId })).material.slice(0, 12000)
  const out = await generateJSON(P.altQuestionHypothesis({ question, material, previous, profile: profileText() }))
  const md = String(out?.answer_md || '').trim()
  if (!md) throw new AIError('AIの返答が空でした')
  const now = store.get('items', itemId)
  const q_hyps = (now.summary.questions || []).map((_, k) => [...(now.summary.q_hyps?.[k] || [])])
  q_hyps[i].push(md)
  store.patch('items', itemId, { summary: { ...now.summary, q_hyps } })
  return q_hyps[i].length - 1
}

/** 整理済みの資料の「考えを深める問い」と仮説だけを、今の「あなたについて」で作り直す（要約は変えない） */
export async function regenerateQuestions(itemId) {
  const it = store.get('items', itemId)
  if (!it?.summary) throw new Error('まだ整理されていない資料です')
  const material = (await materialFor({ type: 'item', id: itemId })).material.slice(0, 15000)
  const out = await generateJSON(P.deepQuestions({ title: it.title, material, profile: profileText(), previous: it.summary.questions || [] }))
  const questions = (out?.questions || []).map(q => String(q || '').trim()).filter(Boolean).slice(0, 4)
  if (!questions.length) throw new AIError('AIの返答が空でした')
  const q_hyps = questions.map((_, i) => { const h = String((out.question_hypotheses || [])[i] || '').trim(); return h ? [h] : [] })
  const now = store.get('items', itemId)
  store.patch('items', itemId, { summary: { ...now.summary, questions, q_hyps } })
}

// ---------- 問い・要点を深める（creations の kind 'ponder' に保存。data.type は 'question' か 'point'） ----------
export const findPonder = (itemId, type, text) => store.find('creations', c => c.kind === 'ponder' && c.ref_id === (itemId || null) && c.data?.type === type && c.data?.text === text)

/** 問い・要点を保存（保存済みならそれを返す） */
export function savePonder({ itemId = null, type = 'question', text, hypothesisMd = '' }) {
  text = String(text || '').trim()
  if (!text) throw new Error('内容が空です')
  // 要約タブで見ていた仮説があれば引き継ぐ（作り直しの手間と API 代を省く）
  const hypothesis = hypothesisMd ? { answer_md: hypothesisMd, assumptions: [], counterpoints: [], next_questions: [], at: nowISO(), from: 'summary' } : null
  const hit = findPonder(itemId, type, text)
  if (hit) {
    if (hypothesis && !hit.data?.hypothesis) patchPonder(hit.id, { hypothesis })
    return store.get('creations', hit.id)
  }
  const row = store.insert('creations', { kind: 'ponder', ref_type: itemId ? 'item' : null, ref_id: itemId, title: text.slice(0, 120), data: { type, text, my_view: '', hypothesis, chat: [], conclusion_md: '' } })
  log('ponder_saved', { ref_id: row.id, ref_table: 'creations', meta: { type } })
  return row
}
export function patchPonder(id, patch) {
  const c = store.get('creations', id)
  if (c) store.patch('creations', id, { data: { ...c.data, ...patch } })
}

async function ponderContext(c) {
  let material = ''
  if (c.ref_type === 'item' && store.get('items', c.ref_id)) material = (await materialFor({ type: 'item', id: c.ref_id })).material.slice(0, 12000)
  const h = c.data.hypothesis
  return { type: c.data.type, text: c.data.text, material, myView: c.data.my_view, profile: profileText(), hypothesis: h ? [h.answer_md, ...(h.counterpoints || []).map(x => '- 反対の見方: ' + x)].join('\n') : '' }
}

/** 問いには仮説の回答、要点には掘り下げを作る */
export async function ponderHypothesis(id) {
  const c = store.get('creations', id)
  const out = await generateJSON(P.ponderHypothesis(await ponderContext(c)))
  if (!out?.answer_md) throw new AIError('AIの返答が空でした')
  patchPonder(id, { hypothesis: { answer_md: out.answer_md, assumptions: out.assumptions || [], counterpoints: out.counterpoints || [], next_questions: out.next_questions || [], at: nowISO() } })
}

/** 壁打ち: 利用者の発言を保存して AI の返事を足す */
export async function ponderSend(id, message) {
  message = String(message || '').trim()
  if (!message) return
  let c = store.get('creations', id)
  const history = (c.data.chat || []).slice(-20)
  patchPonder(id, { chat: [...(c.data.chat || []), { role: 'user', text: message, at: nowISO() }] })
  const reply = String(await generate({ ...P.ponderReply({ ...(await ponderContext(c)), history, message }) }) || '').trim()
  if (!reply) throw new AIError('AIの返答が空でした')
  c = store.get('creations', id)
  patchPonder(id, { chat: [...(c.data.chat || []), { role: 'ai', text: reply, at: nowISO() }] })
  log('ponder_chat', { ref_id: id, ref_table: 'creations' })
}

/** 壁打ちを「今の結論」にまとめる */
export async function ponderConclude(id) {
  const c = store.get('creations', id)
  const out = await generateJSON(P.ponderConclude({ ...(await ponderContext(c)), history: (c.data.chat || []).slice(-40) }))
  if (!out?.conclusion_md) throw new AIError('AIの返答が空でした')
  patchPonder(id, { conclusion_md: out.conclusion_md, conclusion_at: nowISO() })
}

export const isNormEq = (a, b) => norm(a) === norm(b)
