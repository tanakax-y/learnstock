/**
 * LearnStock（まなびストック）: Google Drive のフォルダ → 取り込み
 *
 * 使い方
 *  1. https://script.google.com で「新しいプロジェクト」を作り、このコードを全部貼り付けて保存
 *  2. 下の FOLDERS に、見張るフォルダを並べる（名前 か フォルダの URL）
 *  3. 「setup」を実行（初回は Drive へのアクセス許可を求められます）→ 15分ごとに中身を取り込みます
 *  4. 調査レポート（HTML）・Markdown・テキスト・字幕（VTT/SRT）・Google ドキュメントをフォルダに入れる
 *     取り込んだファイルは、それぞれのフォルダの中の「取り込み済み」に移動します（削除はしません）
 *
 * フォルダの書き方
 *  - 名前だけ: マイドライブ直下 → 無ければドライブ全体から同じ名前のフォルダを探します（同名が複数あると使えません）
 *    いちばん上の名前のフォルダは、見つからなければマイドライブ直下に作ります
 *  - URL: https://drive.google.com/drive/folders/xxxx（フォルダを開いたときのアドレス。深い場所や同名があるときはこちら）
 * ショートカットは取り込めません。ファイル本体を入れてください。
 */
const INGEST_URL = '__INGEST_URL__'
const TOKEN = '__TOKEN__'
const FOLDERS = [
  'LearnStock 取り込み',
  // 'https://drive.google.com/drive/folders/xxxxxxxx',
  // '調査レポート',
]
const DONE = '取り込み済み'

function setup() {
  folders_().forEach(f => Logger.log('見張るフォルダ: ' + f.inbox.getName() + (f.error ? '（' + f.error + '）' : '')))
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'run').forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('run').timeBased().everyMinutes(15).create()
  Logger.log('疎通テスト: ' + JSON.stringify(post_({ text: 'テスト' })))
  run()
}

// FOLDERS の1行をフォルダに変える（URL / ID / 名前）
function findFolder_(spec, createIfMissing) {
  const s = String(spec).trim()
  const id = (s.match(/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/) || [])[1] || (/^[\w-]{25,}$/.test(s) ? s : '')
  if (id) return DriveApp.getFolderById(id)
  const root = DriveApp.getRootFolder().getFoldersByName(s)
  if (root.hasNext()) return root.next()
  const all = DriveApp.getFoldersByName(s)
  if (all.hasNext()) {
    const f = all.next()
    if (all.hasNext()) throw new Error('「' + s + '」という名前のフォルダが複数あります。URL で指定してください')
    return f
  }
  if (createIfMissing) return DriveApp.getRootFolder().createFolder(s)
  throw new Error('「' + s + '」が見つかりません')
}

function folders_() {
  const out = []
  FOLDERS.forEach((spec, i) => {
    try {
      const inbox = findFolder_(spec, i === 0)
      const d = inbox.getFoldersByName(DONE)
      const done = d.hasNext() ? d.next() : inbox.createFolder(DONE)
      out.push({ inbox, done })
    } catch (e) { Logger.log('フォルダの指定を確認してください: ' + spec + ' → ' + e.message) }
  })
  return out
}

function run() {
  let n = 0
  for (const { inbox, done } of folders_()) {
    const files = inbox.getFiles()
    while (files.hasNext() && n < 25) {
      const f = files.next()
      if (sendFile_(f)) { f.moveTo(done); n++ }
    }
  }
}

function sendFile_(f) {
  const name = f.getName()
  const mime = f.getMimeType()
  const title = name.replace(/\.(html?|md|markdown|txt|vtt|srt)$/i, '')
  const body = { title, via: 'drive', source: 'Google Drive', kind: 'research' }
  try {
    if (mime === MimeType.GOOGLE_DOCS) body.text = DocumentApp.openById(f.getId()).getBody().getText()
    else if (/\.html?$/i.test(name) || mime === MimeType.HTML) body.html = f.getBlob().getDataAsString('UTF-8')
    else if (/\.(vtt|srt)$/i.test(name)) { body.text = f.getBlob().getDataAsString('UTF-8'); body.kind = 'transcript' }
    else if (/\.(md|markdown|txt)$/i.test(name) || /^text\//.test(mime)) body.text = f.getBlob().getDataAsString('UTF-8')
    else { Logger.log('対象外の形式: ' + name + ' (' + mime + ')'); return false }
  } catch (e) { Logger.log('読めませんでした: ' + name + ' ' + e); return false }
  if (/文字起こし|transcript|書き起こし/i.test(name)) body.kind = 'transcript'
  if (body.text && body.text.length > 2500000) body.text = body.text.slice(0, 2500000)
  if (body.html && body.html.length > 2500000) body.html = body.html.slice(0, 2500000)
  const res = post_(body)
  if (res && res.ok) { Logger.log('取り込み: ' + name); return true }
  Logger.log('失敗: ' + name + ' ' + JSON.stringify(res))
  return false
}

function post_(payload) {
  const r = UrlFetchApp.fetch(INGEST_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-ingest-token': TOKEN }, payload: JSON.stringify(payload),
  })
  try { return JSON.parse(r.getContentText()) } catch (e) { return { ok: false, error: r.getResponseCode() + ' ' + r.getContentText().slice(0, 200) } }
}
