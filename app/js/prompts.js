// AI への指示文。すべて JSON で返させ、アプリ側で検証・統合する
const BASE = `あなたは、忙しいビジネスパーソンの学びを支える編集者であり講師です。
- 日本語で書きます（原文が英語でも）。英単語の見出し語だけは英語のままにします。
- 資料に書かれている事実を正確に扱います。一般知識で補足するときは文中に「（補足）」と書きます。
- 専門用語は、初めて聞く人にも分かる言葉で説明します。
- 指定された JSON の形だけを出力します。前置き・後書き・コードブロックは付けません。`

const j = v => JSON.stringify(v)

/** 動画の文字起こし（Gemini に動画を直接見せる。JSON ではなくプレーンテキスト） */
export function transcribeVideo({ title }) {
  const prompt = `この動画${title && !/^https?:/.test(title) ? `「${title}」` : ''}の話している内容を、最初から最後まで省略せずに文字に起こしてください。

## 書き方
- 要約しない。話された内容をすべて、話された順に書く。「えー」「あのー」などの言いよどみや言い直しだけは取り除いて読みやすくする。
- 話された言語のまま書く（英語の動画は英語で）。
- 話題が変わるところや1〜2分ごとに、行頭に [12:34] の形で動画内の時刻を入れて段落を分ける。
- 話し手が複数いて区別できるときは、段落の頭に「司会:」「ゲスト:」のように付ける。名前が分かれば名前にする。
- スライドや画面に出た大事な文字・数字・図の内容は、話の流れの中に〔画面: …〕として書き添える。
- 前置き・後書き・見出し・コードブロックは付けず、文字起こしの本文だけを出力する。`
  return { system: 'あなたは正確な文字起こし担当者です。動画の音声と画面を確認し、内容を削らずに書き起こします。', prompt, maxTokens: 60000 }
}

/** 本文の長さに合わせた要約の分量（長い資料ほど厚く） */
function sizeGuide(len, kind) {
  const av = kind === 'video' || kind === 'transcript' || kind === 'podcast'
  if (len >= 20000) return {
    points: '要点を10〜15個。それぞれ1〜2文。資料全体（前半だけでなく後半まで）から均等に拾う',
    detail: `話題ごとに見出し(###)を立てた詳しい要約。Markdown で 3000〜6000字。資料の流れの順に、各話題の主張・数字・固有名詞・具体例・因果関係を落とさない${av ? '。見出しには [12:34] のような時刻があれば付ける' : ''}`,
    cards: '8〜12問', maxTokens: 32000,
  }
  if (len >= 8000) return {
    points: '要点を7〜10個。それぞれ1〜2文。資料全体から均等に拾う',
    detail: '見出し(###)付きの詳しい要約。Markdown で 1500〜3000字。数字・固有名詞・因果関係を落とさない',
    cards: '6〜10問', maxTokens: 24000,
  }
  return {
    points: '要点を5〜8個。それぞれ1〜2文',
    detail: '見出し(###)付きの詳しい要約。Markdown で 800〜1500字。数字・固有名詞・因果関係を落とさない',
    cards: '6〜10問', maxTokens: 20000,
  }
}

/** 利用者について（設定の「あなたについて」）。空なら何も足さない */
const profileBlock = profile => profile ? `\n## 利用者について（考えを深める問いと仮説は、この人の仕事・関心に結びつける）\n${profile}\n` : ''

/** 考えを深める問いの作り方（整理と「問いを作り直す」で共通） */
const QUESTION_RULE = profile => `- questions は、答えが一つに決まらず、読んだ内容を${profile ? '利用者の仕事・立場・関心・注目テーマ' : '読み手の仕事や判断'}に結びつけて考えさせる深い問いにする。
  「〜についてどう思うか」のような漠然とした問いや、本文を読めば答えが書いてある確認問題は避ける。
  ${profile ? '利用者の状況を具体的に織り込み（例: 「あなたの部署で〜するなら、最初に何を〜？」）、' : ''}前提を疑う問い・トレードオフを問う問い・次の一手を問う問いを混ぜる。
- question_hypotheses は、その問いに${profile ? '利用者の立場で' : ''}答えるならどう考えるかの仮説。資料の根拠と前提を示す。`

/** 資料の分析（要約・用語・クイズ・関係・年表） */
export function analyze({ meta, text, truncated, topics, knownTerms, candidates, today, profile = '' }) {
  const g = sizeGuide(meta.video ? 30000 : text.length, meta.kind)
  const prompt = `今日は ${today} です。次の資料を学習用に整理してください。

## 資料の情報
${j(meta)}
${truncated ? '\n※本文が長いため、前半部分だけを渡しています。\n' : ''}
## 既存のトピック（できるだけこの名前とパスを再利用する）
${topics.length ? topics.map(p => '- ' + p.join(' > ')).join('\n') : '（まだありません）'}

## 既に知っている用語（同じものは同じ表記で書く。ただし新しい説明は不要なら terms に入れなくてよい）
${knownTerms.length ? knownTerms.join('、') : '（まだありません）'}

## 関連しているかもしれない過去の資料（番号で参照）
${candidates.length ? candidates.map(c => `[${c.i}] ${c.date}｜${c.title}｜${c.tldr || ''}`).join('\n') : '（ありません）'}
${profileBlock(profile)}

## 出力する JSON の形
{
  "title": "資料のタイトル（原題があればそれ。なければ内容を表す題）",
  "lang": "ja か en など、原文の言語",
  "published_at": "本文から分かる公開日 YYYY-MM-DD。分からなければ null",
  "kind": "article | video | transcript | research | note のどれか",
  "summary": {
    "tldr": "40字以内のひとこと要約",
    "short": "3行の要約。1行60字以内。改行(\\n)で区切る",
    "points": ["${g.points}"],
    "detail_md": "${g.detail}",
    "why_it_matters": "なぜ重要か・仕事やキャリアへの示唆（150字程度）",
    "questions": ["考えを深める問いを2〜3個（作り方は下の注意を参照）"],
    "question_hypotheses": ["questions と同じ順で、各問いへの AI の仮説の回答。Markdown 200〜400字。断定せず、根拠（資料のどこから言えるか）と前提を示し、最後に「反対の見方」を1文添える"]
  },
  "importance": "1〜5 の整数（業界の大きな変化・長く効く知識ほど高い）",
  "est_minutes": "原文を読む（動画・音声なら再生する）のにかかる分数（整数）",
  "tags": ["短いタグを3〜8個"],
  "use_cases": ["この資料に出てくる活用事例・ユースケース（誰が何に使うか）を0〜3個。『コード生成』『顧客サポート』のような15字以内の名詞句"],
  "topics": [["大分類", "中分類", "小分類"]],
  "terms": [{
    "name": "見出し語", "aliases": ["別表記・略語"], "reading": "読み（日本語の語のみ）",
    "kind": "concept | framework | term | tech | org | person | english",
    "definition": "定義（100字程度）",
    "background": "背景・由来・注目されるようになった経緯（150字程度）",
    "example": "具体例（英単語は英語の例文と和訳）",
    "why_important": "知っておく理由（60字程度）",
    "context": "この資料での使われ方（80字程度）",
    "meaning_ja": "英単語のときだけ日本語の意味。それ以外は空文字",
    "related": [{ "name": "関連する語", "relation": "broader | narrower | related | contrast | part | synonym" }]
  }],
  "cards": [
    { "type": "mcq", "question": "4択問題", "choices": ["選択肢1", "選択肢2", "選択肢3", "選択肢4"], "answer": "正解の選択肢と同じ文字列", "explanation": "解説" },
    { "type": "qa", "question": "一問一答", "answer": "答え", "explanation": "解説" },
    { "type": "cloze", "question": "重要語を {{語}} のように二重波かっこで囲んだ文", "answer": "囲んだ語", "explanation": "解説" },
    { "type": "tf", "question": "正誤を問う文", "answer": "正 または 誤", "explanation": "解説" }
  ],
  "relations": [{ "index": "過去の資料の番号", "type": "follow_up | background | contrast | example | same_topic | deeper", "reason": "どう関係するか（60字以内）" }],
  "timeline": [{ "date": "YYYY-MM-DD か YYYY-MM か YYYY", "event": "資料に書かれた日付つきの出来事（60字以内）", "topic": ["トピックのパス"] }]
}

## 作り方の注意
- topics は1〜3個。既存のパスに当てはまるならそれを使い、新しく作るときも3階層以内。
- terms は、この資料で新しく学ぶ価値のある概念・フレームワーク・用語・技術・企業・人物を3〜10個。英語の資料なら英単語(english)も3〜8個（中上級の語を優先）。
- cards は${g.cards}。覚えるべき事実、概念の理解、応用（自分の仕事ならどうするか）を混ぜる。4択の誤答はもっともらしく。
- relations は本当に関係があるものだけ（無ければ空配列）。続報=同じ出来事の後の動き、背景=この資料を理解する前提、反論・対立=異なる主張。
- timeline は本文に日付が明記された出来事だけ。最大6件。
${QUESTION_RULE(profile)}

## 本文
${text}`
  return { system: BASE, prompt, maxTokens: g.maxTokens }
}

/** 気になる言葉を調べる */
export function explainTerm({ name, hint, knownTerms }) {
  const prompt = `「${name}」について、学習用の用語カードを作ってください。${hint ? `\n補足情報: ${hint}` : ''}
既に知っている用語（関連語に含めるときは同じ表記で）: ${knownTerms.slice(0, 120).join('、') || '（なし）'}

JSON の形:
{
  "name": "正式な見出し語", "aliases": ["別表記・略語"], "reading": "読み",
  "kind": "concept | framework | term | tech | org | person | english",
  "definition": "定義（120字程度）",
  "background": "背景・由来・注目された経緯（200字程度）",
  "example": "具体例（英単語なら英語の例文と和訳）",
  "why_important": "知っておく理由（80字程度）",
  "meaning_ja": "英単語のときだけ日本語の意味",
  "related": [{ "name": "関連語", "relation": "broader | narrower | related | contrast | part | synonym", "note": "その語との関係（40字以内）" }],
  "topic": ["この語が属するトピックのパス（3階層以内）"],
  "cards": [{ "type": "mcq", "question": "", "choices": ["", "", "", ""], "answer": "", "explanation": "" }, { "type": "qa", "question": "", "answer": "", "explanation": "" }]
}
related は5〜8個。上位概念・下位概念・対比になる語を必ず含めてください。`
  return { system: BASE, prompt, maxTokens: 6000 }
}

/** トピックの「ここまでの流れ」 */
export function evolution({ topic, rows, today }) {
  const prompt = `今日は ${today} です。トピック「${topic}」について、集めた資料と出来事を時系列に並べました。
これを読んで、このテーマがどう進化してきたか・いまどこにいるかを、学ぶ人のためにまとめてください。

## 時系列（古い順）
${rows.join('\n')}

JSON の形:
{
  "story_md": "ここまでの流れ。Markdown で 600〜1000字。時期ごとの変化と、その原因（技術・市場・規制・人）を因果でつなぐ",
  "phases": [{ "period": "時期（例: 2024年前半）", "title": "その時期を表す見出し（20字以内）", "summary": "何が起きたか（80字以内）" }],
  "now": "いまの状況（120字程度）",
  "debates": ["論点・意見が分かれている点を2〜4個"],
  "watch": ["これから注目すべき点を2〜4個"],
  "gaps": ["このトピックで、まだ集めた資料が足りない観点を1〜3個"]
}`
  return { system: BASE, prompt, maxTokens: 8000 }
}

/** フォロー中サイトの新着をひとことで */
export function feedDigest({ feed, entries }) {
  const prompt = `サイト「${feed}」の新着記事です。忙しい人が数秒で把握できるように整理してください。
${entries.map(e => `[${e.i}] ${e.title}｜${(e.snippet || '').slice(0, 300)}`).join('\n')}

JSON の形:
{
  "entries": [{ "i": "番号", "digest": "40字以内のひとこと要約", "importance": "1〜5", "tags": ["タグ1〜3個"] }],
  "overview_md": "このサイトの最近の動き。箇条書き3〜5行の Markdown"
}`
  return { system: BASE, prompt, maxTokens: 6000 }
}

/** 一枚もの（図解サマリー） */
export function onePager({ title, material }) {
  const prompt = `次の内容を、1枚で全体がつかめる「図解サマリー」の構成にしてください。対象: 「${title}」

${material}

JSON の形:
{
  "title": "見出し（30字以内）",
  "subtitle": "サブタイトル（40字以内）",
  "lead": "リード文（120字以内）",
  "numbers": [{ "label": "指標名", "value": "数値と単位" }],
  "flow": [{ "step": "段階の名前（12字以内）", "text": "説明（40字以内）" }],
  "sections": [{ "heading": "小見出し", "bullets": ["30字程度の箇条書き"] }],
  "takeaways": ["持ち帰るべき学び（3つ）"],
  "glossary": [{ "term": "用語", "def": "30字以内の説明" }]
}
numbers は資料にある数値だけ（無ければ空配列、最大4つ）。flow は因果や手順があるときだけ（3〜5段階）。sections は3〜4個。`
  return { system: BASE, prompt, maxTokens: 6000 }
}

/** ポッドキャスト台本 */
export function podcast({ title, material, minutes = 5 }) {
  const prompt = `次の内容を、2人の対話形式のポッドキャスト台本にしてください。テーマ: 「${title}」
- A: 案内役。内容に詳しく、要点をかみくだいて話す。
- B: 聞き手。素朴な疑問や「それってつまり？」「仕事だとどう使う？」を挟む。
- 約${minutes}分（${minutes * 300}字前後）。冒頭で今日の要点を予告し、最後に3つのまとめと1つの問いかけで終える。
- 耳で聞いて分かる話し言葉で。記号・URL・括弧書きは使わない。

${material}

JSON の形: { "title": "番組タイトル", "lines": [{ "speaker": "A", "text": "せりふ" }] }`
  return { system: BASE, prompt, maxTokens: 8000 }
}

/** 深掘り解説 */
export function deepDive({ title, material }) {
  const prompt = `次の資料「${title}」を、学ぶ人のための深掘り解説にしてください。
構成（Markdown、見出しは ##）:
1. ひとことで言うと
2. 背景（なぜ今この話なのか）
3. 仕組み・ポイントの解説（専門用語は都度説明）
4. 具体例・事例
5. 論点と反対意見（資料の主張の弱いところも公平に）
6. 事実確認が必要な点（資料の記述で確認したほうがよい数字や主張。分からないことは分からないと書く）
7. これからどうなるか（AI の見立てであることを明記）
8. 自分の仕事に引きつけて考える問い

${material}

JSON の形: { "markdown": "解説本文" }`
  return { system: BASE, prompt, maxTokens: 12000 }
}

/** 画像用のプロンプト */
export function imagePrompt({ title, material, style }) {
  const prompt = `次の内容を表す画像を生成するための、英語の画像プロンプトを書いてください。
スタイル: ${style}
文字は入れすぎず（入れるなら短い英単語のみ）、ひと目で概念が伝わる構図にしてください。

テーマ: ${title}
${material.slice(0, 3000)}

JSON の形: { "prompt": "English image prompt (60-120 words)", "caption": "日本語のキャプション（40字以内）" }`
  return { system: BASE, prompt, maxTokens: 2000 }
}

/** 週次ふりかえり */
export function weeklyReview({ period, stats, items, terms, topics }) {
  const prompt = `${period} の学びをふりかえります。データを見て、本人を励ましつつ、断片的な知識をつなげてください。

## 数字
${j(stats)}

## 消化した資料（ひとこと要約）
${items.join('\n') || '（なし）'}

## 新しく覚えた用語
${terms.join('、') || '（なし）'}

## よく触れたトピック
${topics.join('、') || '（なし）'}

JSON の形:
{
  "headline": "今週を一言で（30字以内）",
  "learned_md": "今週学んだことの要約。Markdown 箇条書き4〜6個",
  "connections_md": "資料どうし・用語どうしのつながりや、見えてきた大きな流れ（Markdown 200〜400字）",
  "gaps": ["まだ理解が浅そうな点・抜けている観点を2〜3個"],
  "next": ["来週やるとよいこと（具体的に）を3個"],
  "cheer": "ひとこと励まし（40字以内）"
}`
  return { system: BASE, prompt, maxTokens: 6000 }
}

/** ストックへの質問 */
export function ask({ question, sources }) {
  const prompt = `次の質問に、ストックした資料をもとに答えてください。資料にないことは「（補足）」と明記して一般知識で補ってください。
資料を根拠にした文の末尾には [番号] を付けてください。

## 質問
${question}

## 資料
${sources.map(s => `[${s.i}] ${s.date}｜${s.title}\n${s.text}`).join('\n\n')}

JSON の形: { "answer_md": "回答（Markdown）", "used": ["使った資料の番号"], "followups": ["次に聞くとよい質問を2〜3個"] }`
  return { system: BASE, prompt, maxTokens: 8000 }
}

// ---------- 問い・要点を深める（保存した問い/要点ごとの仮説・壁打ち） ----------
const PONDER_BASE = `${BASE}
- あなたは利用者の「考える相棒」です。答えを押し付けず、利用者が自分の頭で考えを深められるように手伝います。`

const ponderHead = ({ type, text, material, myView, profile = '' }) => `## ${type === 'point' ? '要点' : '問い'}
${text}

## もとの資料
${material || '（資料なし。一般知識で考えてください）'}

## 利用者の今の考え
${myView?.trim() || '（まだ書いていません）'}
${profile ? `\n## 利用者について（この人の仕事・関心に引きつけて返す）\n${profile}` : ''}`

/** 問いには仮説の回答、要点には掘り下げ */
export function ponderHypothesis({ type, text, material, myView, profile = '' }) {
  const what = type === 'point'
    ? `次の要点を掘り下げてください。なぜそう言えるのか（背景・仕組み）、本当にそうか（反対の見方・限界）、利用者の仕事にどう効くかを考えます。`
    : `次の問いに対する「仮説としての回答」を作ってください。断定ではなく、根拠と前提を明らかにした仮説として書きます。`
  const prompt = `${what}
資料にないことは「（補足）」と書いて一般知識で補ってください。利用者の考えが書かれていれば、それを踏まえ、良い点と見落としを具体的に指摘してください。

${ponderHead({ type, text, material, myView, profile })}

JSON の形:
{
  "answer_md": "${type === 'point' ? '掘り下げた解説' : '仮説の回答'}（Markdown。見出しや箇条書きで 400〜900字）",
  "assumptions": ["この${type === 'point' ? '要点' : '仮説'}が成り立つための前提を2〜4個"],
  "counterpoints": ["反対の見方・弱点・例外を2〜3個"],
  "next_questions": ["さらに考えるとよい問いを2〜3個"]
}`
  return { system: PONDER_BASE, prompt, maxTokens: 6000 }
}

/** 壁打ちの1往復（プレーンな Markdown で返す） */
export function ponderReply({ type, text, material, myView, hypothesis, history, message, profile = '' }) {
  const prompt = `利用者と、次の${type === 'point' ? '要点' : '問い'}について壁打ちをしています。

${ponderHead({ type, text, material, myView, profile })}
${hypothesis ? `\n## これまでに AI が出した仮説\n${hypothesis}\n` : ''}
## これまでのやりとり
${history.length ? history.map(m => `${m.role === 'user' ? '利用者' : 'AI'}: ${m.text}`).join('\n\n') : '（まだありません）'}

## 利用者の今回の発言
${message}

## 返し方
- 200〜500字程度。Markdown 可。前置きやあいさつは不要。
- 利用者の発言の良い点を短く認め、弱いところ・前提・別の見方を具体的に指摘する。
- 具体例や数字、資料の該当箇所を使う。資料にないことは「（補足）」と書く。
- 最後に、利用者がさらに考えを進められる問いを1つだけ投げかける。
- 利用者が答えを求めたときは、はぐらかさずに自分の見解を述べる。`
  return { system: PONDER_BASE, prompt, maxTokens: 3000, json: false }
}

/** 壁打ちをまとめる */
export function ponderConclude({ type, text, material, myView, hypothesis, history, profile = '' }) {
  const prompt = `次の${type === 'point' ? '要点' : '問い'}についての壁打ちを、利用者が後で読み返せるようにまとめてください。

${ponderHead({ type, text, material, myView, profile })}
${hypothesis ? `\n## AI の仮説\n${hypothesis}\n` : ''}
## やりとり
${history.map(m => `${m.role === 'user' ? '利用者' : 'AI'}: ${m.text}`).join('\n\n')}

JSON の形:
{
  "conclusion_md": "Markdown。### 今の結論 / ### 根拠 / ### まだ分からないこと / ### 次にやること の4つの見出しで、合わせて400〜800字。利用者自身の言葉と考えを中心にまとめる"
}`
  return { system: PONDER_BASE, prompt, maxTokens: 4000 }
}

/** 考えを深める問いへの「別の」仮説（これまでの仮説と違う見方で） */
export function altQuestionHypothesis({ question, material, previous, profile = '' }) {
  const prompt = `次の問いに対する「仮説としての回答」を、これまでの仮説とははっきり違う見方で1つ作ってください。
立場・前提・時間軸・誰の視点か（経営者/現場/顧客/競合など）のどれかを変えて考えます。資料にないことは「（補足）」と書きます。

## 問い
${question}

## これまでの仮説（これらと同じ結論・同じ切り口は避ける）
${previous.map((p, i) => `### 仮説${i + 1}\n${p}`).join('\n\n') || '（まだありません）'}

## もとの資料
${material || '（資料なし。一般知識で考えてください）'}
${profileBlock(profile)}
JSON の形:
{ "answer_md": "1行目に **見方: （どんな切り口か10〜20字）** と書き、続けて仮説の回答。Markdown 200〜400字。根拠と前提を示し、最後に「反対の見方」を1文添える" }`
  return { system: BASE, prompt, maxTokens: 3000 }
}

/** 整理済みの資料の「考えを深める問い」と仮説だけを作り直す（あなたについて を反映） */
export function deepQuestions({ title, material, profile, previous }) {
  const prompt = `次の資料について、「考えを深める問い」を2〜3個と、それぞれへの仮説の回答を作ってください。資料にないことは「（補足）」と書きます。

## 資料: ${title}
${material}
${profileBlock(profile)}
${previous?.length ? `## これまでの問い（同じ問いは避け、より深く・より自分ごとに）\n${previous.map(q => '- ' + q).join('\n')}\n` : ''}
## 作り方
${QUESTION_RULE(profile)}

JSON の形:
{
  "questions": ["問い"],
  "question_hypotheses": ["questions と同じ順で、各問いへの仮説の回答。Markdown 200〜400字。断定せず、根拠と前提を示し、最後に「反対の見方」を1文添える"]
}`
  return { system: BASE, prompt, maxTokens: 6000 }
}

// ---------- 英会話フレーズ ----------
const PHRASE_SYSTEM = `あなたは、日本のビジネスパーソンに英語での会議・交渉・関係づくりを教える、経験豊富なビジネス英語コーチです。
- 英語は、英語ネイティブのビジネスパーソンが実際の職場で自然に使う言い回しにします。教科書的・直訳的な表現は避けます。
- 日本語は、日本の職場で実際に言いそうな自然な言い方にします。
- 説明は日本語で、短く具体的に書きます。
- 指定された JSON の形だけを出力します。前置き・後書き・コードブロックは付けません。`

const PHRASE_SHAPE = `{
  "ja": "日本語（職場で実際に言う自然な言い方）",
  "en": "英語のフレーズ（1文。空欄にしたいところは ___ ）",
  "scene": "場面のキー",
  "situation": "どんな場面で言うか（25字以内）",
  "nuance": "ニュアンス・使いどころ・似た表現との違い・丁寧さの度合い（80字以内）",
  "alts": ["言い換え表現（英語。必要なら（ ）で日本語の補足）", "もう1つ"],
  "example": [{ "who": "A", "en": "相手の発言", "ja": "和訳" }, { "who": "B", "en": "このフレーズを使った返し", "ja": "和訳" }]
}`

/** 今日の新しいフレーズ */
export function phrasePack({ scenes, level, known, profile = '', sceneLabels }) {
  const levelText = { B1: '基本（CEFR B1）: 短く平易で、すぐ口に出せるもの', B2: '実務（CEFR B2）: 会議や商談でそのまま使える、こなれた言い回し', C1: '上級（CEFR C1）: 議論を主導し、微妙なニュアンスを伝えられる洗練された言い回し' }[level] || level
  const prompt = `ビジネス英会話で実際によく使うフレーズを ${scenes.length} 個作ってください。暗記カードにして、日本語→英語で練習します。

難易度: ${levelText}
場面（1個ずつ、この順で）:
${scenes.map((k, i) => `${i + 1}. ${k}（${sceneLabels[k] || k}）`).join('\n')}
${profile ? `\n学ぶ人について（この人の仕事で使いそうな場面・話題に寄せてください）:\n${profile}\n` : ''}
すでに覚えたフレーズ（同じものや、ほぼ同じ意味のものは避ける）:
${known.length ? known.map(x => `- ${x}`).join('\n') : '（なし）'}

条件:
- 1フレーズは1文で、そのまま口に出せる長さ（4〜16語程度）。
- 単語の暗記ではなく、「型」として他の場面にも応用できる言い回しを選ぶ。
- 丁寧すぎず、くだけすぎない。社外の相手にも使えるものを中心に。
- example は2〜3行の短いやり取りで、このフレーズを自然に使う。

JSON の形:
{ "phrases": [${PHRASE_SHAPE}] }`
  return { system: PHRASE_SYSTEM, prompt, maxTokens: 8000 }
}

/** 自分で入れたフレーズの片方・解説を補う */
export function phraseComplete({ ja, en, scene }) {
  const prompt = `ビジネス英会話の暗記カードを1枚作ります。足りないところを補ってください。
日本語: ${ja || '（空欄。英語から自然な日本語を作る）'}
英語: ${en || '（空欄。日本語から、ネイティブが職場で自然に言う英語を作る）'}
${scene ? `場面: ${scene}` : '場面: 内容から次のキーのどれかを選ぶ intro / smalltalk / meeting / opinion / deep / negotiation / request / online / presentation / closing'}

入力された側はそのまま使い、空欄の側だけを作ってください。

JSON の形:
${PHRASE_SHAPE}`
  return { system: PHRASE_SYSTEM, prompt, maxTokens: 3000 }
}

// ---------- 時系列マップ ----------
export const CHRONO_KIND_KEYS = 'release | model | product | partnership | funding | policy | research | usecase | people | incident | other'

/** テーマの時系列マップ（出来事の年表）を作る・更新する */
export function chronoMap({ theme, keywords, today, items, feedEntries, existing, web, profile = '' }) {
  const prompt = `今日は ${today} です。テーマ「${theme}」${keywords.length ? `（関連語: ${keywords.join('、')}）` : ''}について、経緯と推移を時系列で振り返れる「年表」を${existing.length ? '更新' : '作成'}してください。
${profile ? `\n## 読み手（summary_md と now は、この人の仕事・関心に引きつけて書く）\n${profile}\n` : ''}
## 集めた資料（[番号] 日付｜出典｜題名｜ひとこと｜要点｜URL）
${items.length ? items.join('\n') : '（なし）'}
${feedEntries.length ? `\n## フォロー中サイトの新着（日付｜サイト｜題名｜ひとこと｜URL）\n${feedEntries.join('\n')}\n` : ''}
${existing.length ? `\n## いまの年表（[E番号] 日付｜種類｜出来事）\n${existing.join('\n')}\n` : ''}
## 作り方
- 出来事は「実際に起きたこと」: 発表・リリース・提供開始・モデル公開・提携・資金調達・規制・論文・大きな導入事例など。記事が書かれたこと自体は出来事にしない。
- 日付は出来事が起きた日。分かる範囲で YYYY-MM-DD、日が不明なら YYYY-MM、月も不明なら YYYY。推測で日を作らない。
- テーマに直接関係するものだけ。importance は、テーマの流れを変えた度合い（5=転換点、1=小さな更新）。
${web
  ? `- Web 検索で、公式ブログ・プレスリリース・公式ドキュメント・論文・政府資料などの一次情報を確かめ、日付と名称を正確にする。資料に無くても重要な出来事は補う（特に ${today} までの直近の動きを確認する）。
- sources には根拠の URL を必ず入れる。一次情報（公式発表・論文など）が根拠なら primary を true にする。`
  : `- 根拠は上の資料とフォロー新着だけ。資料に無い出来事は足さない（一般知識で補うときは detail に「（補足）」と書き、importance は 3 以下）。
- sources には根拠にした資料の URL を入れる。公式サイトの発表が根拠なら primary を true にする。`}
${existing.length ? `- いまの年表と同じ出来事は add に入れない。日付・名称の誤り、重要度の見直し、新しい根拠の追加、テーマに関係ない出来事の削除は revise で行う。変更が無ければ add・revise は空配列。` : '- 出来事は重要なものから最大40件。'}
- items には根拠にした資料の番号（数字）を入れる。

JSON の形（前置きや説明は書かず、この JSON だけを出力）:
{
  "summary_md": "このテーマの経緯のまとめ。Markdown で 400〜800字。時期ごとの変化と、その原因（技術・市場・規制・人）を因果でつなぐ",
  "now": "いまの状況と次に起きそうなこと（120字程度）",
  "phases": [{ "period": "時期（例: 2024年前半）", "title": "その時期の見出し（20字以内）", "summary": "何が起きたか（80字以内）" }],
  "add": [{ "date": "YYYY-MM-DD", "title": "出来事（40字以内。主語と何をしたか）", "detail": "内容と意味（120字以内）", "kind": "${CHRONO_KIND_KEYS}", "importance": 3, "items": [1], "sources": [{ "title": "出典名", "url": "https://..." }], "primary": false }],
  "revise": [{ "e": 1, "remove": false, "date": "直すときだけ", "title": "直すときだけ", "detail": "直すときだけ", "importance": "直すときだけ", "items": [], "sources": [] }]
}`
  return { system: BASE, prompt, maxTokens: 24000 }
}

/** 資料からユースケース（活用事例）を抜き出す（古い資料用） */
export function useCases({ items }) {
  const prompt = `次の資料それぞれについて、出てくる活用事例・ユースケース（誰が何に使うか）を0〜3個、15字以内の名詞句で挙げてください。
『コード生成』『顧客サポート』『契約書レビュー』のように、ほかの資料とも同じ言い方でまとめやすい一般的な表現にします。事例が無ければ空配列。

${items.map(x => `[${x.i}] ${x.title}｜${x.text}`).join('\n')}

JSON の形:
{ "items": [{ "i": 1, "use_cases": ["..."] }] }`
  return { system: BASE, prompt, maxTokens: 6000 }
}
