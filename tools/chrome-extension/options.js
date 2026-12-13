const DEFAULT_URL = 'https://aowozgaddvxfrmxvhdms.supabase.co/functions/v1/ls-ingest'
const $ = id => document.getElementById(id)
const say = (text, ok) => { $('msg').textContent = text; $('msg').className = ok ? 'ok' : 'bad' }

chrome.storage.local.get(['token', 'url']).then(({ token, url }) => {
  $('token').value = token || ''
  $('url').value = url || DEFAULT_URL
})

function read() {
  const token = $('token').value.trim()
  const url = $('url').value.trim() || DEFAULT_URL
  if (!/^lsk_[0-9a-f]{48}$/.test(token)) { say('トークンの形が違います（lsk_ と 48 文字の英数字）', false); return null }
  if (!/^https:\/\/[^/]+\.supabase\.co\//.test(url)) { say('送り先は https://….supabase.co/… の形にしてください', false); return null }
  return { token, url }
}

$('save').onclick = async () => {
  const v = read(); if (!v) return
  await chrome.storage.local.set(v)
  say('保存しました', true)
}

$('test').onclick = async () => {
  const v = read(); if (!v) return
  say('確認中…', true)
  try {
    // ls-ingest は {test:true} を受け取ると保存せずにトークンだけ確認する
    const res = await fetch(v.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ingest-token': v.token }, body: JSON.stringify({ test: true }) })
    const j = await res.json().catch(() => ({}))
    if (j.ok) { await chrome.storage.local.set(v); say((j.message || '接続できました') + '（保存しました）', true) }
    else say('接続できません: ' + (j.error || res.status), false)
  } catch (e) { say('接続できません: ' + e.message, false) }
}
