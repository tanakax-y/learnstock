// LearnStock に送る（Chrome 拡張）
// 右クリック: ページ（本文ごと）/ 選んだ文章 / リンク。ツールバーのボタン: ページ。
// 送り先とトークンは拡張機能の「オプション」で設定（chrome.storage.local に保存。同期はしません）。

const DEFAULT_URL = 'https://aowozgaddvxfrmxvhdms.supabase.co/functions/v1/ls-ingest'
const MAX_TEXT = 200000

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'page', title: 'このページを LearnStock に送る', contexts: ['page'] })
    chrome.contextMenus.create({ id: 'selection', title: '選んだ文章を LearnStock に送る', contexts: ['selection'] })
    chrome.contextMenus.create({ id: 'link', title: 'リンク先を LearnStock に送る', contexts: ['link'] })
  })
  if (reason === 'install') chrome.runtime.openOptionsPage()
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'link') return send({ url: info.linkUrl, title: info.selectionText || '' })
  if (info.menuItemId === 'selection') return sendFromTab(tab, true, info.selectionText)
  return sendFromTab(tab, false)
})
chrome.action.onClicked.addListener(tab => sendFromTab(tab, false))

async function sendFromTab(tab, selectionOnly, fallbackSelection = '') {
  let page = { url: tab?.url || '', title: tab?.title || '', text: '' }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (selectionOnly, max) => {
        const sel = String(getSelection() || '').trim()
        const meta = n => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || ''
        const main = document.querySelector('article') || document.querySelector('main') || document.body
        const text = selectionOnly ? sel : (sel || main.innerText || document.body.innerText || '')
        return { url: location.href, title: meta('og:title') || document.title, text: text.slice(0, max), published_at: meta('article:published_time').slice(0, 10) }
      },
      args: [selectionOnly, MAX_TEXT],
    })
    if (res?.result) page = res.result
  } catch {
    // chrome:// や Web ストアなど、拡張が読めないページ。URL と選択文字だけ送る
    if (selectionOnly) page.text = fallbackSelection
  }
  if (selectionOnly) {
    // 抜粋は別の資料として保存する（同じ URL の記事が既にあると、その本文を抜粋で上書きしてしまうため URL は付けない）
    let host = ''
    try { host = new URL(page.url).hostname.replace(/^www\./, '') } catch {}
    return send({ title: `${page.title || host}（抜粋）`, text: page.text || fallbackSelection, note: page.url ? `出典: ${page.url}` : '', source: host })
  }
  return send(page)
}

async function send(payload) {
  const { token, url } = await chrome.storage.local.get(['token', 'url'])
  if (!token) {
    notify('先にトークンを設定してください', 'オプション画面を開きます。LearnStock の「設定 → 共有・取り込み」で発行した lsk_… を貼り付けてください。')
    return chrome.runtime.openOptionsPage()
  }
  if (!/^https?:/.test(payload.url || '')) delete payload.url
  try {
    const res = await fetch(url || DEFAULT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ingest-token': token },
      body: JSON.stringify({ ...payload, via: 'chrome' }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || !j.ok) throw new Error(j.error || `HTTP ${res.status}`)
    notify(j.duplicate ? 'すでにストックにあります' : 'LearnStock に送りました', payload.title || payload.url || '')
  } catch (e) {
    notify('送れませんでした', String(e.message || e))
  }
}

function notify(title, message) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icon128.png', title, message: String(message).slice(0, 200) })
}
