import { html, useState, useEffect, useRef, useEvent, useRun, Icon, TopBar, Spinner, toast, copyText, download, go } from '../ui.js'
import * as store from '../store.js'
import { settings, saveSettings, DEFAULT_SETTINGS, aiReady, fmtDate, relTime } from '../model.js'
import { providerLabel } from '../ai.js'
import * as sync from '../sync.js'
import { METRICS, listDailyItems, pushLifelog } from '../lifelog.js'
import { voicesFor, speak, canSpeak } from '../speech.js'
import { loadSample, removeSample, hasSample } from '../sample.js'
import { processQueue } from '../pipeline.js'
import { PROFILE_FIELDS, getProfile, saveProfile } from '../profile.js'

const SECTIONS = [['ai', 'AI'], ['me', 'あなたについて'], ['sync', '同期'], ['share', '共有・取り込み'], ['lifelog', 'LifeLog'], ['learn', '学習'], ['voice', '声'], ['data', 'データ']]

function useSettings() {
  const [s, setS] = useState(settings())
  useEffect(() => { const f = () => setS(settings()); addEventListener('ls-settings', f); return () => removeEventListener('ls-settings', f) }, [])
  const update = fn => { const next = structuredClone(settings()); fn(next); saveSettings(next) }
  return [s, update]
}

function Field({ label, hint, children }) {
  return html`<div class="field"><label>${label}</label>${children}${hint && html`<span class="hint">${hint}</span>`}</div>`
}

// ---------------- AI ----------------
function AISection({ s, update }) {
  const p = s.provider
  return html`<section class="card stack" id="ai">
    <h2>AI の接続</h2>
    <p class="small muted">要約・クイズ・用語・関連づけ・一枚もの・ポッドキャストを作る AI を選びます。キーはこの端末の中だけに保存されます（同期しません）。</p>
    <div class="filters">${[['anthropic', 'Claude'], ['openai', 'ChatGPT'], ['gemini', 'Gemini'], ['server', 'サーバー経由']].map(([k, l]) => html`<button class=${'chip' + (p === k ? ' on' : '')} onClick=${() => update(n => { n.provider = k })}>${l}</button>`)}</div>
    ${p === 'anthropic' && html`
      <${Field} label="Anthropic API キー" hint="console.anthropic.com で発行。ブラウザから直接呼び出します（自分専用の使い方向け）。"><input class="input" type="password" autocomplete="off" value=${s.keys.anthropic} onChange=${e => update(n => { n.keys.anthropic = e.target.value.trim() })} placeholder="sk-ant-…" /><//>
      <div class="grid g2">
        <${Field} label="モデル"><select class="select" value=${s.models.anthropic} onChange=${e => update(n => { n.models.anthropic = e.target.value })}>
          <option value="claude-opus-5-5">Claude Opus 5.5（標準・高品質）</option><option value="claude-sonnet-5-5">Claude Sonnet 5.5（速い・安い）</option><option value="claude-haiku-5-5">Claude Haiku 5.5（最安・軽い処理）</option><option value="claude-fable-5-2">Claude Fable 5.2（最上位・高価）</option></select><//>
        <${Field} label="考える深さ（effort）"><select class="select" value=${s.effort} onChange=${e => update(n => { n.effort = e.target.value })}>${['low', 'medium', 'high'].map(v => html`<option value=${v}>${{ low: '浅め（速い）', medium: 'ふつう', high: '深め（丁寧）' }[v]}</option>`)}</select><//>
      </div>
      <p class="hint">Opus 5.5 / Sonnet 5.5 / Fable では、安全判定で断られたときに別モデルへ自動で切り替える「サーバー側フォールバック」を有効にしています。</p>`}
    ${p === 'openai' && html`
      <${Field} label="OpenAI API キー"><input class="input" type="password" autocomplete="off" value=${s.keys.openai} onChange=${e => update(n => { n.keys.openai = e.target.value.trim() })} placeholder="sk-…" /><//>
      <div class="grid g3">
        <${Field} label="文章モデル"><input class="input" value=${s.models.openai} onChange=${e => update(n => { n.models.openai = e.target.value.trim() })} /><//>
        <${Field} label="画像モデル"><input class="input" value=${s.models.openaiImage} onChange=${e => update(n => { n.models.openaiImage = e.target.value.trim() })} /><//>
        <${Field} label="音声モデル"><input class="input" value=${s.models.openaiTts} onChange=${e => update(n => { n.models.openaiTts = e.target.value.trim() })} /><//>
      </div>`}
    ${p === 'gemini' && html`
      <${Field} label="Gemini API キー" hint="Google AI Studio で発行。YouTube の URL は動画から直接要約できます。"><input class="input" type="password" autocomplete="off" value=${s.keys.gemini} onChange=${e => update(n => { n.keys.gemini = e.target.value.trim() })} /><//>
      <div class="grid g2">
        <${Field} label="文章モデル"><input class="input" value=${s.models.gemini} onChange=${e => update(n => { n.models.gemini = e.target.value.trim() })} /><//>
        <${Field} label="画像モデル"><input class="input" value=${s.models.geminiImage} onChange=${e => update(n => { n.models.geminiImage = e.target.value.trim() })} /><//>
      </div>`}
    ${p === 'server' && html`
      <p class="note">Supabase の Edge Function「ls-ai」に置いたキーで処理します。iPhone にキーを置かずに済み、どの端末でも同じ AI を使えます（要ログイン・関数のデプロイ）。</p>
      <${Field} label="サーバー側で使う AI"><select class="select" value=${s.serverProvider} onChange=${e => update(n => { n.serverProvider = e.target.value })}><option value="anthropic">Claude</option><option value="openai">ChatGPT</option><option value="gemini">Gemini</option></select><//>`}
    <details><summary class="small">画像・音声だけ別の AI を使う</summary>
      <p class="hint mt">画像生成は OpenAI か Gemini のキーがあれば、文章 AI と別に使えます。ポッドキャストの音声は OpenAI のキーがあれば高品質な音声、無ければ端末の読み上げです。</p>
      <div class="grid g2 mt">
        <${Field} label="OpenAI キー（画像・音声用）"><input class="input" type="password" autocomplete="off" value=${s.keys.openai} onChange=${e => update(n => { n.keys.openai = e.target.value.trim() })} /><//>
        <${Field} label="Gemini キー（画像用）"><input class="input" type="password" autocomplete="off" value=${s.keys.gemini} onChange=${e => update(n => { n.keys.gemini = e.target.value.trim() })} /><//>
      </div>
    </details>
    <label class="check"><input type="checkbox" checked=${s.autoProcess} onChange=${e => update(n => { n.autoProcess = e.target.checked })} />追加したら自動で AI 整理する</label>
    <${Field} label="リーダープロキシ（任意）" hint="ログインせずに URL から本文を取るときの中継。{url} が記事の URL に置き換わります。通常は Supabase の ls-fetch を使うので空で構いません。"><input class="input" value=${s.readerProxy} onChange=${e => update(n => { n.readerProxy = e.target.value.trim() })} placeholder="https://example.com/fetch?url={url}" /><//>
    <div class="row"><span class=${'chip ' + (aiReady(s) ? 'sea' : 'brown')}>${aiReady(s) ? `接続済み: ${providerLabel(s)}` : '未接続'}</span>
      ${aiReady(s) && html`<button class="btn sm" onClick=${() => { processQueue(); toast('処理待ちの資料を整理します') }}><${Icon} name="sparkles" />処理待ちを整理</button>`}</div>
  </section>`
}

// ---------------- 同期 ----------------
function SyncSection({ s, update, sess, refreshSess }) {
  const st = useEvent('ls-sync', { ...sync.syncState })
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, run] = useRun()
  return html`<section class="card stack" id="sync">
    <h2>Supabase と同期</h2>
    <p class="small muted">Web と iPhone で同じストックを使うため、データを Supabase に置きます。AI のキー以外の設定（目標・AI の使い方など）も同期されるので、新しいブラウザではログインするだけで使えます。LifeLog / LifeDash と同じプロジェクトを使えます（テーブルは ls_ で始まる別のものです）。</p>
    <details><summary class="small">接続先（別の Supabase を使うときだけ変更）</summary>
    <div class="grid g2" style="margin-top:8px">
      <${Field} label="Project URL"><input class="input" value=${s.supabase.url} onChange=${e => update(n => { n.supabase.url = e.target.value.trim() })} placeholder="https://xxxx.supabase.co" /><//>
      <${Field} label="anon（publishable）キー"><input class="input" type="password" autocomplete="off" value=${s.supabase.anonKey} onChange=${e => update(n => { n.supabase.anonKey = e.target.value.trim() })} /><//>
    </div>
    <p class="hint">空にすると、組み込みの接続先（あなたの Supabase）に戻ります。</p></details>
    ${s.supabase.url && s.supabase.anonKey && (sess ? html`
      <div class="row spread"><span class="small">ログイン中: <b>${sess.user.email}</b></span><button class="btn sm ghost" onClick=${() => run('out', async () => { await sync.signOut(); refreshSess() })}>ログアウト</button></div>
      <label class="check"><input type="checkbox" checked=${s.supabase.autoSync} onChange=${e => update(n => { n.supabase.autoSync = e.target.checked })} />自動で同期する（起動時・画面に戻ったとき・変更のあと）</label>
      <div class="row"><button class="btn deep" disabled=${st.running} onClick=${() => run('sync', () => sync.syncNow(), '同期しました')}>${st.running ? html`<${Spinner} />` : html`<${Icon} name="sync" />`}今すぐ同期</button>
        <span class="small muted">${st.last ? `最終同期 ${relTime(st.last)}` : 'まだ同期していません'}${st.pushed || st.pulled ? `（送信 ${st.pushed}・受信 ${st.pulled}）` : ''}</span></div>
      ${st.error && html`<p class="note bad">${st.error}</p>`}`
    : html`<form class="stack" onSubmit=${e => { e.preventDefault(); run('in', async () => { await sync.signIn(email, pw); refreshSess() }, 'ログインしました') }}>
        <div class="grid g2"><${Field} label="メールアドレス"><input class="input" type="email" autocomplete="username" value=${email} onInput=${e => setEmail(e.target.value)} /><//>
        <${Field} label="パスワード"><input class="input" type="password" autocomplete="current-password" value=${pw} onInput=${e => setPw(e.target.value)} /><//></div>
        <div class="row"><button class="btn deep" disabled=${!email || !pw || busy}>ログイン</button>
          <button type="button" class="btn" disabled=${!email || busy} onClick=${() => run('magic', () => sync.signInMagic(email), 'ログイン用のリンクをメールで送りました')}>メールでリンクを受け取る</button></div>
        <p class="hint">LifeLog と同じアカウントでログインすると、学習ログを LifeLog に書き込めます。</p>
      </form>`)}
  </section>`
}

// ---------------- 共有・取り込み ----------------
function ShareSection({ s, sess }) {
  const [token, setToken] = useState('')
  const [tokens, setTokens] = useState(null)
  const [label, setLabel] = useState('iPhone')
  const [scripts, setScripts] = useState({})
  const [busy, run] = useRun()
  const base = (s.supabase.url || 'https://<project>.supabase.co').replace(/\/$/, '')
  const ingest = `${base}/functions/v1/ls-ingest`
  const appUrl = location.href.split('#')[0].split('?')[0]
  const tk = token || '<取り込みトークン>'
  const load = () => sess && sync.listIngestTokens().then(setTokens, e => setTokens({ error: e.message }))
  useEffect(() => { load() }, [sess?.user?.id])
  useEffect(() => {
    Promise.all(['gmail', 'drive'].map(n => fetch(`integrations/${n}.gs`).then(r => r.ok ? r.text() : '').catch(() => ''))).then(([gmail, drive]) => setScripts({ gmail, drive }))
  }, [])
  const fill = t => (t || '').replaceAll('__INGEST_URL__', ingest).replaceAll('__TOKEN__', tk)
  const bmSend = `javascript:(()=>{const s=String(getSelection());const t=(s||document.body.innerText).slice(0,200000);fetch('${ingest}',{method:'POST',headers:{'content-type':'application/json','x-ingest-token':'${tk}'},body:JSON.stringify({url:location.href,title:document.title,text:t,via:'bookmarklet'})}).then(r=>r.json()).then(j=>alert(j.ok?'LearnStock に送りました':'送れませんでした: '+(j.error||''))).catch(e=>alert('送れませんでした（このサイトでは「開いて追加」を使ってください）'))})()`
  const bmOpen = `javascript:(()=>{open('${appUrl}#/share?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)+'&text='+encodeURIComponent(String(getSelection()).slice(0,4000)))})()`
  const Code = ({ text, name }) => html`<div class="stack" style="gap:6px"><pre class="code">${text}</pre><div class="row"><button class="btn sm" onClick=${() => copyText(text).then(() => toast('コピーしました'))}><${Icon} name="copy" />コピー</button>${name && html`<button class="btn sm ghost" onClick=${() => download(name, text, 'text/plain')}><${Icon} name="download" />保存</button>`}</div></div>`
  return html`<section class="card stack" id="share">
    <h2>ほかのアプリから送る</h2>
    <p class="small muted">どの方法でも、届いた資料は「受信箱」に入り、AI が要約・用語・クイズ・つながり・年表に整理します。</p>

    <h3>1. 取り込みトークン</h3>
    <p class="small">iPhone のショートカット、ブックマークレット、Gmail・Drive の自動転送が使う合言葉です。サーバーにはハッシュだけを保存し、本体は発行したときに1回だけ表示します。</p>
    ${!sess ? html`<p class="note warn">先に「同期」で Supabase にログインしてください。</p>` : html`
      <div class="row"><input class="input" style="max-width:220px" value=${label} onInput=${e => setLabel(e.target.value)} aria-label="トークンの名前" />
        <button class="btn deep" disabled=${busy} onClick=${() => run('tk', async () => { setToken(await sync.createIngestToken(label || '端末')); load() })}><${Icon} name="add" />発行</button></div>
      ${token && html`<div class="note"><b>このトークンを控えてください（再表示できません）</b><${Code} text=${token} /></div>`}
      ${Array.isArray(tokens) && tokens.length > 0 && html`<div class="list">${tokens.map(t => html`<div class="li" style="display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center">
        <div><div class="li-title">${t.label}</div><div class="li-meta"><span>発行 ${fmtDate(t.created_at)}</span><span>${t.last_used_at ? `最終利用 ${relTime(t.last_used_at)}` : '未使用'}</span></div></div>
        <button class="btn sm ghost" onClick=${() => confirm(`「${t.label}」を無効にしますか？`) && run('rv', async () => { await sync.revokeIngestToken(t.token_hash); load() }, '無効にしました')}>無効にする</button></div>`)}</div>`}
      ${tokens?.error && html`<p class="note bad">${tokens.error}（マイグレーション未適用かもしれません）</p>`}
      ${!token && html`<p class="hint">手元のトークンを下の手順に埋め込みたいときは、ここに貼り付けてください（保存しません）。</p><input class="input" type="password" placeholder="lsk_…" onChange=${e => setToken(e.target.value.trim())} />`}`}

    <h3 class="mt">2. iPhone（共有シート → ショートカット）</h3>
    <p class="small">先に上の 1 でトークンを発行してコピーしておきます。</p>
    <ol class="small stack" style="padding-left:1.2em;gap:4px">
      <li>「ショートカット」アプリで右上の<b>「＋」</b>から新規作成。上のタイトル横の<b>「⌄」→「名称変更」</b>で名前を「LearnStock に送る」に。（右上の丸いアイコンは文章でショートカットを作る機能なので使いません）</li>
      <li>下の検索で<b>「URL の内容を取得」</b>を追加。青い「URL」をタップして <code>${ingest}</code> を入力し、「の内容を取得」の横の<b>「⌄」</b>を開いて方法を <b>POST</b> に。</li>
      <li><b>ヘッダ</b>:「新規ヘッダを追加」で キー <code>x-ingest-token</code>、値 = コピーしたトークン。</li>
      <li><b>本文を要求</b>を <b>JSON</b> にし、「新規フィールドを追加 → テキスト」を2回:<br /><code>text</code> = 値の欄をタップし、キーボードの上の<b>「ショートカットの入力」</b>を選ぶ<br /><code>via</code> = <code>share</code></li>
      <li>「ショートカットの入力」を選ぶと、いちばん上に<b>「〇〇 から 〇〇 を受け取る」</b>ブロックが出ます。「から」の前が<b>「共有シート」</b>になっていることを確認し、受け取る種類（青い文字）をタップして <b>URL・テキスト・Safari Web ページの3つだけ</b>にします（画像やファイルは文字として送れないので外す）。</li>
      <li>（任意）「通知を表示」を追加して「LearnStock に送りました」。左上の「＜」で保存。</li>
      <li>記事の共有ボタン（□に↑）→<b>「LearnStock に送る」</b>。初回は「… supabase.co へ送信することを許可しますか?」と出ます。送り先はあなたの Supabase なので、<b>「常に許可」</b>にすると次から確認なしで送れます（「1度だけ許可」なら毎回確認）。</li>
    </ol>
    <p class="small">届いたかどうかは、上のトークン一覧で「未使用」が「最終利用」に変わったかで分かります。</p>
    <p class="small">日経など有料記事は、Safari で記事を開いた状態で共有し、先頭に<b>「Web ページで JavaScript を実行」</b>（<code>completion({url: location.href, title: document.title, text: document.body.innerText})</code>）を入れて、その結果を本文として送ると全文で要約できます。</p>
    <p class="small">ショートカットを作らなくても、このアプリをホーム画面に追加して、記事の URL を「追加」に貼るだけでも使えます。</p>

    <h3 class="mt">3. Android・PC の Chrome / Edge</h3>
    <p class="small">このアプリを「インストール」すると、共有メニューに「まなび」が出ます（Web Share Target）。</p>

    <h3 class="mt">4. PC のブックマークレット</h3>
    <p class="small"><b>本文ごと送る</b>（ログイン中の有料記事も可。選択範囲があればそこだけ）:</p>
    <${Code} text=${bmSend} />
    <p class="small mt"><b>開いて追加</b>（サイトの制限で上が動かないとき）:</p>
    <${Code} text=${bmOpen} />

    <h3 class="mt">5. PC の Chrome の右クリック（拡張機能）</h3>
    <ol class="small stack" style="padding-left:1.2em;gap:4px">
      <li><a href="downloads/learnstock-chrome.zip" download="learnstock-chrome.zip">拡張機能の ZIP をダウンロード</a>して、消さない場所（例: ドキュメント）に展開。中に <b>chrome-extension</b> フォルダができます。</li>
      <li>Chrome のアドレスバーに <code>chrome://extensions</code> → 右上の<b>「デベロッパー モード」</b>をオン →<b>「パッケージ化されていない拡張機能を読み込む」</b>で<b>chrome-extension</b> フォルダ（manifest.json が入っているフォルダ）を選ぶ。</li>
      <li>開いた設定画面にトークンを貼って<b>「接続テスト」</b>（成功すると保存されます）。</li>
      <li>ページ・選んだ文章・リンクを右クリック →<b>「LearnStock に送る」</b>。選んだ文章は「（抜粋）」として別の資料になります。</li>
    </ol>

    <h3 class="mt">6. Windows の右クリック「送る」（ファイル）</h3>
    <p class="small">Markdown・テキスト・HTML・字幕（.vtt/.srt）などの文字のファイルを、エクスプローラーから送れます。PowerShell に次を貼って実行（管理者権限は不要）:</p>
    <${Code} text=${'$f="$env:TEMP\\ls-install.ps1"; iwr https://raw.githubusercontent.com/tanakax-y/learnstock/main/tools/windows/install.ps1 -OutFile $f -UseBasicParsing; powershell -ExecutionPolicy Bypass -File $f'} />
    <p class="small">ファイルを <b>Shift＋右クリック →「LearnStock に送る」</b>（普通の右クリックなら「その他のオプションを確認」の中）。複数のファイルをまとめて送るときは「送る」→「LearnStock に送る」。以前に入れた人も、上のコマンドをもう一度実行すると Shift＋右クリックに出るようになります。初回だけトークンを聞かれます（この PC に暗号化して保存）。名前に「文字起こし」を含むファイルは文字起こしとして取り込みます。PDF などは「追加 → ファイルを選ぶ」を使ってください。</p>

    <h3 class="mt">7. メールで送る（Gmail）</h3>
    <p class="small">自分宛てに <code>あなたのアドレス+learn@gmail.com</code> で記事やニュースレターを転送 → Apps Script が5分ごとに取り込みます。Apps Script（script.google.com）に貼り、<code>setup</code> を1回実行してください。</p>
    ${scripts.gmail ? html`<details><summary class="small">Gmail 用スクリプトを表示</summary><${Code} text=${fill(scripts.gmail)} name="learnstock-gmail.gs" /></details>` : html`<p class="hint">integrations/gmail.gs</p>`}

    <h3 class="mt">8. Google Drive のフォルダ</h3>
    <p class="small">Drive に「LearnStock 取り込み」フォルダを作り、HTML・Markdown・テキスト・Google ドキュメントを入れると自動で取り込み、「取り込み済み」に移します。調査レポートをまとめて入れるのにも使えます。スクリプト先頭の <code>FOLDERS</code> に名前やフォルダの URL を並べると、複数のフォルダを見張れます。</p>
    ${scripts.drive ? html`<details><summary class="small">Drive 用スクリプトを表示</summary><${Code} text=${fill(scripts.drive)} name="learnstock-drive.gs" /></details>` : html`<p class="hint">integrations/drive.gs</p>`}
    <p class="hint">iPhone の「ファイル」アプリからは Google Drive の中のファイルを直接「追加 → ファイルを選ぶ」で読み込めます。</p>
  </section>`
}

// ---------------- LifeLog ----------------
function LifelogSection({ s, update, sess }) {
  const [items, setItems] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, run] = useRun()
  const rules = s.lifelog.rules || []
  const loadItems = () => run('li', async () => setItems(await listDailyItems()))
  useEffect(() => { if (sess && s.lifelog.enabled) loadItems() }, [sess?.user?.id, s.lifelog.enabled])
  const setRule = (i, fn) => update(n => { fn(n.lifelog.rules[i]) })
  return html`<section class="card stack" id="lifelog">
    <h2>LifeLog・LifeDash に記録</h2>
    <p class="small muted">その日の学習（消化した記事・復習したカードなど）を LifeLog の日次項目（tb_daily_values）に書き込みます。チェック項目は目標に届いた日だけ「1」を書き、手入力の値は消しません。テキスト項目は「📚 LearnStock:」の1行だけを書き換えます。</p>
    ${!sess ? html`<p class="note warn">同じ Supabase プロジェクトにログインすると使えます。</p>` : html`
      <label class="check"><input type="checkbox" checked=${s.lifelog.enabled} onChange=${e => update(n => { n.lifelog.enabled = e.target.checked })} />LifeLog に書き込む</label>
      ${s.lifelog.enabled && html`
        ${!items ? html`<button class="btn sm" disabled=${busy} onClick=${loadItems}>${busy ? html`<${Spinner} />` : ''}LifeLog の項目を読み込む</button>` : html`
          <div class="stack">${rules.map((r, i) => html`<div class="card flat" style="padding:10px">
            <div class="grid g3">
              <${Field} label="LifeLog の項目"><select class="select" value=${r.item_id} onChange=${e => { const it = items.find(x => x.id === e.target.value); setRule(i, x => { x.item_id = it?.id || ''; x.item_name = it?.name || ''; x.kind = it?.kind || '' }) }}>
                <option value="">選んでください</option>${items.map(it => html`<option value=${it.id}>${it.icon || ''} ${it.name}（${it.kind}）</option>`)}</select><//>
              <${Field} label="書き込む値"><select class="select" value=${r.metric} onChange=${e => setRule(i, x => { x.metric = e.target.value })}>${Object.entries(METRICS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select><//>
              ${(r.kind === 'check' || r.kind === 'habit') ? html`<${Field} label="この数以上で ✓"><input class="input" type="number" min="1" value=${r.threshold || 1} onChange=${e => setRule(i, x => { x.threshold = Number(e.target.value) || 1 })} /><//>` : html`<div class="hint" style="align-self:end">${r.kind === 'text' ? '1行を追記・更新します' : r.kind ? '値をそのまま書きます' : ''}</div>`}
            </div>
            <button class="btn sm ghost mt" onClick=${() => update(n => { n.lifelog.rules.splice(i, 1) })}><${Icon} name="trash" />削除</button>
          </div>`)}</div>
          <div class="row">
            <button class="btn sm" onClick=${() => update(n => { n.lifelog.rules.push({ item_id: '', item_name: '', kind: '', metric: 'read', threshold: 1 }) })}><${Icon} name="add" />ルールを追加</button>
            <button class="btn sm deep" disabled=${busy || !rules.some(r => r.item_id)} onClick=${() => run('push', async () => setResult(await pushLifelog()))}><${Icon} name="upload" />今日の分を送る</button>
          </div>
          <p class="hint">例: 「AI勉強」(テキスト) ← まとめの1行 ／ 「朝単語」(チェック) ← 英単語カードの復習 10枚以上 ／ 「読書」(テキスト) ← 記事を消化した数</p>
          ${result && html`<div class="note">${result.length ? result.map(r => html`<div>${r.name}: ${r.error ? `失敗（${r.error}）` : `「${r.value.split('\n').pop()}」`}</div>`) : '書き込む値がありませんでした（目標未達・0件）'}</div>`}`}`}`}
  </section>`
}

// ---------------- 学習 ----------------
function LearnSection({ s, update }) {
  const num = (label, get, set, hint) => html`<${Field} label=${label} hint=${hint}><input class="input" type="number" min="0" value=${get(s)} onChange=${e => update(n => set(n, Math.max(0, Number(e.target.value) || 0)))} /><//>`
  return html`<section class="card stack" id="learn">
    <h2>1日の目標と復習</h2>
    <div class="grid g3">
      ${num('記事を消化', x => x.goals.read, (n, v) => { n.goals.read = v }, '要約を読んだら1本')}
      ${num('カードを復習', x => x.goals.review, (n, v) => { n.goals.review = v })}
      ${num('新しい言葉', x => x.goals.terms, (n, v) => { n.goals.terms = v })}
      ${num('1日の新しいカード上限', x => x.newPerDay, (n, v) => { n.newPerDay = v }, '多すぎると復習が膨らみます')}
      ${num('1回の復習の枚数', x => x.reviewBatch, (n, v) => { n.reviewBatch = v })}
    </div>
  </section>`
}

// ---------------- 声 ----------------
function VoiceSection({ s, update }) {
  const [, setTick] = useState(0)
  useEffect(() => { const f = () => setTick(t => t + 1); addEventListener('ls-voices', f); return () => removeEventListener('ls-voices', f) }, [])
  if (!canSpeak()) return html`<section class="card" id="voice"><h2>声</h2><p class="small muted">この端末は読み上げに対応していません。</p></section>`
  const vs = voicesFor('ja')
  const sel = (key, label) => html`<${Field} label=${label}><div class="row nowrap"><select class="select" value=${s.voice[key]} onChange=${e => update(n => { n.voice[key] = e.target.value })}><option value="">自動</option>${vs.map(v => html`<option value=${v.name}>${v.name}</option>`)}</select>
    <button class="icon-btn" aria-label="試聴" onClick=${() => speak(key === 'a' ? 'こんにちは。今日のテーマを紹介します。' : 'へえ、それは面白いですね。', { voiceName: s.voice[key], rate: s.voice.rate })}><${Icon} name="speaker" /></button></div><//>`
  return html`<section class="card stack" id="voice">
    <h2>ポッドキャストの声</h2>
    <div class="grid g3">${sel('a', '案内役')}${sel('b', '聞き手')}
      <${Field} label=${`話す速さ ${s.voice.rate.toFixed(2)}`}><input type="range" min="0.7" max="1.6" step="0.05" value=${s.voice.rate} onInput=${e => update(n => { n.voice.rate = Number(e.target.value) })} /><//></div>
  </section>`
}

// ---------------- データ ----------------
function DataSection() {
  const [busy, run] = useRun()
  const fileRef = useRef(null)
  const sample = hasSample()
  return html`<section class="card stack" id="data">
    <h2>データ</h2>
    <p class="small muted">データはまずこの端末（IndexedDB）に保存され、Supabase にログインしていれば同期されます。</p>
    <div class="row">
      <button class="btn" disabled=${busy} onClick=${() => run('ex', async () => download(`learnstock-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await store.exportAll())), '書き出しました')}><${Icon} name="download" />すべて書き出す（JSON）</button>
      <input ref=${fileRef} type="file" accept=".json,application/json" style="display:none" onChange=${e => { const f = e.target.files[0]; e.target.value = ''; if (f) run('im', async () => toast(`${await store.importAll(JSON.parse(await f.text()))}件を読み込みました`)) }} />
      <button class="btn" disabled=${busy} onClick=${() => fileRef.current.click()}><${Icon} name="upload" />読み込む</button>
    </div>
    <div class="row">
      ${sample ? html`<button class="btn" disabled=${busy} onClick=${() => run('rs', async () => removeSample(), 'サンプルを削除しました')}>サンプルを削除</button>`
        : html`<button class="btn" disabled=${busy} onClick=${() => run('ls', async () => { await loadSample(); go('/today') }, 'サンプルを入れました')}>サンプルを入れて試す</button>`}
      <button class="btn ghost" style="color:var(--bad)" onClick=${() => confirm('この端末のデータをすべて消します（Supabase 上のデータは残ります）。よろしいですか？') && run('reset', async () => { await store.resetAll(); try { localStorage.removeItem('learnstock.lastSync') } catch {} }, 'この端末のデータを消しました')}><${Icon} name="trash" />この端末のデータを消す</button>
    </div>
  </section>`
}

export function Settings({ query }) {
  const [s, update] = useSettings()
  const [sess, setSess] = useState(null)
  const refreshSess = () => sync.session().then(setSess, () => setSess(null))
  useEffect(() => { refreshSess() }, [s.supabase.url, s.supabase.anonKey])
  const sec = query?.get?.('sec')
  useEffect(() => { if (sec) setTimeout(() => document.getElementById(sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60) }, [sec])
  return html`<div class="stack" style="gap:16px">
    <${TopBar} title="設定" />
    <div class="filters">${SECTIONS.map(([id, l]) => html`<a class="chip" href=${'#/settings?sec=' + id}>${l}</a>`)}</div>
    <${AISection} s=${s} update=${update} />
    <${ProfileSection} />
    <${SyncSection} s=${s} update=${update} sess=${sess} refreshSess=${refreshSess} />
    <${ShareSection} s=${s} sess=${sess} />
    <${LifelogSection} s=${s} update=${update} sess=${sess} />
    <${LearnSection} s=${s} update=${update} />
    <${VoiceSection} s=${s} update=${update} />
    <${DataSection} />
    <p class="hint" style="text-align:center">LearnStock まなびストック v0.1 ・ データはあなたの端末とあなたの Supabase にだけ保存されます</p>
  </div>`
}

// ---------------- あなたについて ----------------
function ProfileSection() {
  const [p, setP] = useState(getProfile())
  const [dirty, setDirty] = useState(false)
  const set = (k, v) => { setP(x => ({ ...x, [k]: v })); setDirty(true) }
  const save = () => { if (!dirty) return; saveProfile(p); setDirty(false); toast('「あなたについて」を保存しました') }
  return html`<section class="card stack" id="me">
    <h2>あなたについて</h2>
    <p class="small muted">ここに書いたことを踏まえて、AI が「考えを深める問い」とその仮説、壁打ちをあなた向けにします。書ける範囲だけで大丈夫です。PC とスマホで同期されます（Supabase 連携時）。</p>
    ${PROFILE_FIELDS.map(([k, label, ph]) => html`<${Field} label=${label}><textarea class="textarea" style="min-height:64px" placeholder=${ph} value=${p[k] || ''} onInput=${e => set(k, e.target.value)} onBlur=${save}></textarea><//>`)}
    <div class="row"><button class="btn primary" disabled=${!dirty} onClick=${save}>保存</button><span class="hint">保存したあとに整理する資料から反映されます。整理済みの資料は、要約タブの「自分向けに問いを作り直す」で作り直せます。</span></div>
  </section>`
}
