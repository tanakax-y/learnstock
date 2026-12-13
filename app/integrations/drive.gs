/**
 * LearnStock（まなびストック）: Google Drive のフォルダ → 取り込み
 *
 * 使い方
 *  1. https://script.google.com で「新しいプロジェクト」を作り、このコードを全部貼り付けて保存
 *  2. 「setup」を実行（初回は Drive へのアクセス許可を求められます）
 *     → マイドライブに「LearnStock 取り込み」フォルダができ、15分ごとに中身を取り込みます
 *  3. 調査レポート（HTML）・Markdown・テキスト・字幕（VTT/SRT）・Google ドキュメントをフォルダに入れる
 *     取り込んだファイルは「LearnStock 取り込み/取り込み済み」に移動します（削除はしません）
 *
 * すでに HTML をためているフォルダがあれば、そのファイルをこのフォルダにコピー（またはショートカットではなく実体を移動）してください。
 */
const INGEST_URL = '__INGEST_URL__'
const TOKEN = '__TOKEN__'
const FOLDER = 'LearnStock 取り込み'
const DONE = '取り込み済み'

function setup() {
  folders_()
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'run').forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('run').timeBased().everyMinutes(15).create()
  Logger.log('疎通テスト: ' + JSON.stringify(post_({ text: 'テスト' })))
  run()
}

function folders_() {
  const it = DriveApp.getRootFolder().getFoldersByName(FOLDER)
  const inbox = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(FOLDER)
  const d = inbox.getFoldersByName(DONE)
  const done = d.hasNext() ? d.next() : inbox.createFolder(DONE)
  return { inbox, done }
}

function run() {
  const { inbox, done } = folders_()
  const files = inbox.getFiles()
  let n = 0
  while (files.hasNext() && n < 25) {
    const f = files.next()
    const name = f.getName()
    const mime = f.getMimeType()
    const title = name.replace(/\.(html?|md|markdown|txt|vtt|srt)$/i, '')
    const body = { title, via: 'drive', source: 'Google Drive', kind: 'research' }
    try {
      if (mime === MimeType.GOOGLE_DOCS) body.text = DocumentApp.openById(f.getId()).getBody().getText()
      else if (/\.html?$/i.test(name) || mime === MimeType.HTML) body.html = f.getBlob().getDataAsString('UTF-8')
      else if (/\.(vtt|srt)$/i.test(name)) { body.text = f.getBlob().getDataAsString('UTF-8'); body.kind = 'transcript' }
      else if (/\.(md|markdown|txt)$/i.test(name) || /^text\//.test(mime)) body.text = f.getBlob().getDataAsString('UTF-8')
      else { Logger.log('対象外の形式: ' + name + ' (' + mime + ')'); continue }
    } catch (e) { Logger.log('読めませんでした: ' + name + ' ' + e); continue }
    if (/文字起こし|transcript|書き起こし/i.test(name)) body.kind = 'transcript'
    const text = body.text || body.html || ''
    if (text.length > 2500000) { body.text = (body.text || '').slice(0, 2500000); body.html = body.html ? body.html.slice(0, 2500000) : undefined }
    const res = post_(body)
    if (res && res.ok) { f.moveTo(done); n++; Logger.log('取り込み: ' + name) }
    else Logger.log('失敗: ' + name + ' ' + JSON.stringify(res))
  }
}

function post_(payload) {
  const r = UrlFetchApp.fetch(INGEST_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-ingest-token': TOKEN }, payload: JSON.stringify(payload),
  })
  try { return JSON.parse(r.getContentText()) } catch (e) { return { ok: false, error: r.getResponseCode() + ' ' + r.getContentText().slice(0, 200) } }
}
