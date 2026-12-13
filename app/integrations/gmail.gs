/**
 * LearnStock（まなびストック）: Gmail → 取り込み
 *
 * 使い方
 *  1. https://script.google.com で「新しいプロジェクト」を作り、このコードを全部貼り付けて保存
 *  2. 上の関数選択で「setup」を選んで実行（初回は Gmail へのアクセス許可を求められます）
 *     → 5分ごとに自動で動くようになります
 *  3. 学びたい記事・ニュースレター・共有メールを、自分のアドレスに「+learn」を付けたアドレスへ送る／転送する
 *     例: yourname+learn@gmail.com（自分の受信箱に届きます）
 *     手動で「LearnStock」ラベルを付けたメールも取り込みます
 *
 * 取り込んだメールには「LearnStock/取り込み済み」ラベルが付き、二重には送りません。
 */
const INGEST_URL = '__INGEST_URL__'
const TOKEN = '__TOKEN__'
const LABEL_IN = 'LearnStock'
const LABEL_DONE = 'LearnStock/取り込み済み'

function setup() {
  GmailApp.getUserLabelByName(LABEL_IN) || GmailApp.createLabel(LABEL_IN)
  GmailApp.getUserLabelByName(LABEL_DONE) || GmailApp.createLabel(LABEL_DONE)
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'run').forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('run').timeBased().everyMinutes(5).create()
  const res = post_({ text: 'テスト' })
  Logger.log('疎通テスト: ' + res)
  run()
}

function run() {
  const me = Session.getActiveUser().getEmail()
  const [local, domain] = me.split('@')
  const plus = `${local}+learn@${domain}`
  const done = GmailApp.getUserLabelByName(LABEL_DONE) || GmailApp.createLabel(LABEL_DONE)
  const q = `(deliveredto:${plus} OR label:${LABEL_IN}) -label:${LABEL_DONE.replace('/', '-')} newer_than:14d`
  const threads = GmailApp.search(q, 0, 20)
  for (const th of threads) {
    const msg = th.getMessages().pop()
    const subject = msg.getSubject().replace(/^(fwd?|fw|転送)\s*[:：]\s*/i, '')
    const plain = msg.getPlainBody() || ''
    const html = msg.getBody() || ''
    const urls = (plain.match(/https?:\/\/[^\s<>"'）)\]]+/g) || []).filter(u => !/unsubscribe|list-manage|mailchi|optout|配信停止/i.test(u))
    const from = msg.getFrom().replace(/<.*>/, '').replace(/"/g, '').trim()
    const body = { title: subject, via: 'email', source: from, published_at: Utilities.formatDate(msg.getDate(), 'Asia/Tokyo', 'yyyy-MM-dd') }
    // 短いメール（記事の共有など）は URL として、長いメール（ニュースレター）は本文ごと送る
    if (plain.replace(/\s+/g, '').length < 600 && urls.length) { body.url = urls[0]; body.note = plain.slice(0, 1500) }
    else if (html) body.html = html.slice(0, 2500000)
    else body.text = plain.slice(0, 2500000)
    const res = post_(body)
    if (res && res.ok) { th.addLabel(done); Logger.log('取り込み: ' + subject) }
    else Logger.log('失敗: ' + subject + ' ' + JSON.stringify(res))
  }
}

function post_(payload) {
  const r = UrlFetchApp.fetch(INGEST_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-ingest-token': TOKEN }, payload: JSON.stringify(payload),
  })
  try { return JSON.parse(r.getContentText()) } catch (e) { return { ok: false, error: r.getResponseCode() + ' ' + r.getContentText().slice(0, 200) } }
}
