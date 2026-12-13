// お試し用のサンプルデータ。すべて sample: true が付いていて、設定からまとめて消せる。
// 記事本文はこのアプリ用に書いた説明文で、実在の記事ではありません（年表の出来事は公開情報に基づく実際の日付）。
import * as store from './store.js'
import { ensureTopicPath } from './actions.js'
import { newSrs } from './srs.js'
import { localDay, addDays, nowISO } from './model.js'

const S = { sample: true }
const daysAgo = n => addDays(new Date(), -n)
const iso = n => daysAgo(n).toISOString()

export const hasSample = () => store.TABLES.some(t => store.find(t, r => r.sample))

export function removeSample() {
  for (const t of store.TABLES) {
    if (t === 'topics') continue
    for (const r of store.where(t, r => r.sample)) store.remove(t, r.id)
  }
  // サンプルが作ったトピックは、自分の資料・用語・子トピックが使っていなければ消す（葉から順に）
  for (let pass = 0; pass < 5; pass++) {
    for (const tp of store.where('topics', r => r.sample)) {
      const used = store.find('items', i => (i.topic_ids || []).includes(tp.id)) || store.find('terms', x => x.topic_id === tp.id) || store.find('topics', x => x.parent_id === tp.id)
      if (!used) store.remove('topics', tp.id)
      else if (pass === 4) store.patch('topics', tp.id, { sample: false })
    }
  }
}

const ITEMS = [
  {
    key: 'agent', kind: 'article', state: 'skimmed', topics: [['AI', '生成AI', 'AIエージェント']], age: 6, importance: 5, est: 6,
    title: '（サンプル）AIエージェントとは何か ― 「答えるAI」から「仕事を進めるAI」へ',
    body: `チャット型の生成AIは、質問に答えることが中心だった。これに対して AI エージェントは、目標を受け取ると自分で手順を考え、検索やファイル操作、社内システムの呼び出しといった「道具（ツール）」を使いながら、結果を確かめて次の行動を決める。\n\n仕組みの中心は「考える → 行動する → 結果を見る」の繰り返しで、2022年に発表された ReAct という手法がこの考え方を広めた。2024年11月には Anthropic が、AI と外部の道具やデータをつなぐ共通の取り決めとして Model Context Protocol（MCP）を公開し、つなぎ込みの手間を減らす流れができた。\n\n一方で、任せる範囲が広がるほど、誤った操作や情報漏えいのリスクも増える。権限を絞る、重要な操作の前に人が確認する（ヒューマン・イン・ザ・ループ）、評価用のテスト（Evals）で品質を測り続ける、といった「ガードレール」の設計が導入の成否を分ける。`,
    summary: {
      tldr: 'AI エージェントは道具を使って手順を自分で進める AI。成否は「任せる範囲」と「ガードレール」の設計で決まる。',
      short: 'チャットで答えるだけの AI から、目標に向けて計画・実行・確認を繰り返す AI へ。MCP のような共通規格で道具とのつなぎ込みが楽になる一方、権限・人の確認・評価の仕組みが欠かせない。',
      points: ['エージェントは「考える→行動する→結果を見る」を繰り返す', '道具（検索・ファイル・社内システム）を使えるのが従来のチャットとの違い', 'ReAct（2022年）がこの考え方を広めた', 'MCP（2024年11月）は AI と道具をつなぐ共通の取り決め', '権限の絞り込み・人の確認・Evals がガードレールになる'],
      detail_md: '## 何が新しいのか\nチャット AI は「1問1答」。エージェントは **目標** を受け取り、手順を分解して **道具** を呼び出し、結果を見て次を決める。\n\n## 仕組み\n- 推論と行動を交互に行う（ReAct）\n- 道具との接続を標準化（MCP）\n\n## 導入の勘所\n- まず失敗しても困らない業務から\n- 重要な操作は人が承認\n- Evals で品質を測り続ける',
      why_it_matters: '「AI に何を任せ、どこで人が判断するか」は、これからの業務設計そのものになる。',
      questions: ['自分の仕事のうち、エージェントに任せられる手順はどれか？', 'どの操作に人の承認を入れるべきか？'],
    },
    tags: ['AIエージェント', 'MCP', '業務自動化'],
    cards: [
      { type: 'mcq', question: 'AI エージェントが従来のチャット AI と最も違う点は？', answer: '道具を使いながら手順を自分で進める', choices: ['道具を使いながら手順を自分で進める', '回答の文章が長い', '画像を生成できる', '学習データが新しい'], explanation: '計画・実行・確認を繰り返し、検索やシステム操作などの道具を使う点が本質。', srs: 'due' },
      { type: 'cloze', question: 'AI と外部の道具・データをつなぐ共通の取り決めとして、Anthropic は 2024年11月に {{MCP}} を公開した。', answer: 'MCP', explanation: 'Model Context Protocol の略。', srs: 'young' },
      { type: 'tf', question: 'エージェントの任せる範囲が広がるほど、ガードレールの設計は不要になる。', answer: '誤', explanation: '範囲が広がるほど誤操作・漏えいのリスクが増え、権限・承認・評価の仕組みがより重要になる。', srs: 'learn' },
      { type: 'qa', question: '「考える→行動する→結果を見る」を交互に行う手法として 2022年に発表されたのは？', answer: 'ReAct', explanation: 'Reasoning と Acting を組み合わせた手法。' },
    ],
    terms: ['AIエージェント', 'MCP', 'ReAct', 'ガードレール', 'Evals'],
  },
  {
    key: 'rag', kind: 'research', state: 'new', topics: [['AI', '生成AI', 'RAG・検索拡張']], age: 3, importance: 4, est: 9,
    title: '（サンプル）調査メモ: RAG とファインチューニングの使い分け',
    body: `生成AIに社内の知識を使わせる方法は大きく2つある。ひとつは RAG（検索拡張生成）で、質問のたびに関係する文書を検索して AI に渡し、それを根拠に答えさせる。もうひとつはファインチューニングで、追加の学習によってモデル自体の振る舞いや文体を調整する。\n\nRAG は 2020年の論文で提案された考え方で、情報の更新が速い領域や、答えの出典を示したい場面に向く。文書を入れ替えるだけで知識を更新でき、ハルシネーション（もっともらしい誤り）を減らしやすい。ただし検索の精度が答えの質を左右するため、文書の分割やベクトル検索の工夫が必要になる。\n\nファインチューニングは、決まった形式での出力や専門的な言い回しを安定させたいときに向くが、知識の更新には再学習が必要になる。実務では「知識は RAG、振る舞いはプロンプトや微調整」と役割を分ける構成が多い。`,
    summary: {
      tldr: '知識の追加・更新は RAG、出力の形や振る舞いの調整はファインチューニング。役割を分けて組み合わせるのが定石。',
      short: 'RAG は都度検索して根拠を渡す方式で、更新が速く出典を示せる。ファインチューニングはモデルの振る舞いを変える方式で、形式の安定に強いが知識更新には再学習が要る。',
      points: ['RAG = 質問ごとに文書を検索して AI に渡す', 'ファインチューニング = 追加学習で振る舞いを調整', 'RAG は知識の更新が容易で出典を示せる', 'RAG の質は検索精度（分割・ベクトル検索）次第', '知識は RAG、振る舞いはプロンプトや微調整、と分けるのが一般的'],
      detail_md: '| 観点 | RAG | ファインチューニング |\n|---|---|---|\n| 得意 | 最新の知識・出典 | 形式・文体・専門の言い回し |\n| 更新 | 文書を差し替えるだけ | 再学習が必要 |\n| 注意 | 検索精度 | コストと過学習 |',
      why_it_matters: '社内データ活用の設計で最初に迷うポイント。費用と保守性に直結する。',
      questions: ['自社の用途は「知識」の問題か「振る舞い」の問題か？'],
    },
    tags: ['RAG', 'ファインチューニング', 'ナレッジ活用'],
    cards: [
      { type: 'mcq', question: '「答えの出典を示したい」「情報が頻繁に変わる」ときに向くのは？', answer: 'RAG', choices: ['RAG', 'ファインチューニング', 'モデルの蒸留', '温度パラメータの調整'], explanation: '文書を差し替えるだけで知識を更新でき、根拠も示しやすい。', srs: 'master' },
      { type: 'tf', question: 'ファインチューニングで入れた知識は、文書を差し替えるだけで更新できる。', answer: '誤', explanation: '更新には再学習が必要。文書の差し替えで更新できるのは RAG。', srs: 'due' },
      { type: 'qa', question: 'RAG の回答品質を大きく左右する要素は？', answer: '検索の精度（文書の分割やベクトル検索の工夫）', explanation: '' },
    ],
    terms: ['RAG', 'ファインチューニング', 'ハルシネーション', 'ベクトル検索'],
  },
  {
    key: 'roi', kind: 'article', state: 'new', later: true, topics: [['ビジネス', 'AI活用', '投資対効果']], age: 1, importance: 4, est: 5,
    title: '（サンプル）生成AI投資の効果をどう測るか ― 「使われているか」から「何が変わったか」へ',
    body: `生成AIの導入が進むなかで、多くの企業が投資対効果（ROI）の説明に苦労している。利用者数やプロンプト数は測りやすいが、それだけでは業務がどう良くなったかは分からない。\n\n効果を測るには、まず対象業務を決め、導入前の所要時間・品質・コストを記録しておく必要がある。そのうえで、時間短縮のような直接効果と、判断の速さや顧客体験のような間接効果を分けて追う。顧客が本当に片づけたい用事（ジョブ）から逆算して、AI をどこに入れると価値が出るかを考える「Jobs to be Done」の視点も役に立つ。\n\nまた、AI の出力をそのまま使えない場面では、確認や手直しの時間が増えて効果が相殺されることもある。品質の評価方法を最初から決めておくことが、過大評価と過小評価の両方を防ぐ。`,
    summary: {
      tldr: '利用量ではなく「業務の変化」で測る。導入前の基準値と品質評価をセットで用意する。',
      short: '利用者数などの指標だけでは効果を説明できない。対象業務の導入前の基準を取り、直接効果と間接効果を分けて追い、確認・手直しの時間も含めて評価する。',
      points: ['利用者数・プロンプト数は効果の証明にならない', '導入前の所要時間・品質・コストを記録しておく', '直接効果（時間短縮）と間接効果（判断の速さ等）を分ける', 'Jobs to be Done で価値の出る場所を探す', '確認・手直しの時間で効果が相殺されることがある'],
      detail_md: '## 測り方の手順\n1. 対象業務を決める\n2. 導入前の基準値を取る\n3. 直接効果・間接効果を分けて追う\n4. 品質の評価方法を決めておく',
      why_it_matters: '効果を説明できない投資は続かない。評価の設計は導入計画の一部。',
      questions: ['自分のチームで最初に測るべき業務はどれか？'],
    },
    tags: ['ROI', 'AI活用', '業務改善'],
    cards: [
      { type: 'mcq', question: '生成AIの効果測定で、それだけでは不十分な指標は？', answer: '利用者数', choices: ['利用者数', '導入前後の所要時間', '成果物の品質評価', '手直しにかかった時間'], explanation: '使われていることと、業務が良くなったことは別。' },
      { type: 'cloze', question: '顧客が本当に片づけたい用事から逆算して価値を考える枠組みを {{Jobs to be Done}} という。', answer: 'Jobs to be Done', explanation: 'クレイトン・クリステンセンらが広めた考え方。' },
    ],
    terms: ['ROI', 'Jobs to be Done'],
  },
  {
    key: 'en', kind: 'article', state: 'read', lang: 'en', topics: [['英語', 'ビジネス英語']], age: 4, importance: 3, est: 4,
    title: '（サンプル）Agentic workflows: what changes for teams',
    body: `Agentic workflows let AI systems plan a task, use tools, check the result, and iterate until the goal is met. For most teams, the bottleneck is no longer writing the first draft — it is reviewing what the agent produced.\n\nTeams that get value from agents start small. They pick a narrow task, define guardrails such as read-only access or a required human approval step, and measure quality with a fixed set of test cases. Once the agent is reliable, they leverage it across similar tasks.\n\nThe lesson is simple: treat the agent like a new colleague. Give it clear goals, limited permissions, and fast feedback.`,
    summary: {
      tldr: 'エージェント時代のボトルネックは「下書き」ではなく「確認」。小さく始め、ガードレールと評価を決めてから広げる。',
      short: 'AI が計画・道具の利用・確認・やり直しを行う働き方では、人の役割はレビューに移る。狭い業務から始め、権限と承認と評価を決め、信頼できたら横展開する。',
      points: ['ボトルネックは作成からレビューへ移る', '狭い業務から始める', 'ガードレール: 読み取り専用・人の承認', '固定のテストケースで品質を測る', '新しい同僚のように扱う（目標・権限・フィードバック）'],
      detail_md: '英語の記事です。**bottleneck**（ボトルネック）、**guardrail**（ガードレール）、**iterate**（繰り返し改善する）、**leverage**（活用する）などの語が出てきます。',
      why_it_matters: '英語圏の実務記事でよく出る語彙をまとめて覚えられる。',
      questions: [],
    },
    tags: ['英語', 'AIエージェント'],
    cards: [
      { type: 'qa', question: 'この記事によると、エージェントを使うチームの新しいボトルネックは？', answer: 'エージェントの成果物を確認（レビュー）すること', explanation: '"the bottleneck is no longer writing the first draft — it is reviewing"', srs: 'young' },
    ],
    terms: ['bottleneck', 'guardrail', 'iterate', 'leverage'],
  },
]

const TERMS = {
  'AIエージェント': { kind: 'concept', reading: 'エーアイエージェント', definition: '目標を受け取り、手順を自分で考え、道具（検索・ファイル操作・外部システムなど）を使いながら結果を確かめて仕事を進める AI の仕組み。', background: '大規模言語モデルが道具を呼び出せるようになったことで、チャットで答えるだけの使い方から、作業を任せる使い方へ広がった。', example: '問い合わせ内容を読んで、社内の手順書を検索し、返信の下書きと対応記録の登録までを行う。', why_important: '業務の分担（AI に任せる範囲と人の判断）を設計し直すきっかけになる。', related: [['MCP', 'part'], ['ReAct', 'related'], ['ガードレール', 'related'], ['Evals', 'related']], mastery: 'young' },
  'MCP': { kind: 'tech', aliases: ['Model Context Protocol'], definition: 'AI アプリと外部の道具・データをつなぐための共通の取り決め（プロトコル）。Anthropic が 2024年11月に公開した。', background: '道具ごとに個別のつなぎ込みが必要だった手間を減らすために作られた。', example: 'カレンダーやファイル保管サービスを MCP サーバーとして用意すると、対応する AI アプリから共通の方法で使える。', related: [['AIエージェント', 'broader']], mastery: 'learn' },
  'ReAct': { kind: 'framework', definition: '推論（Reasoning）と行動（Acting）を交互に行わせる、言語モデルの使い方の手法。2022年に論文で発表された。', background: '考えるだけ・行動するだけよりも、交互に行うほうが誤りを減らしやすいことを示した。', example: '「調べる必要がある」と考える → 検索する → 結果を読んで次を考える。', related: [['AIエージェント', 'related']] },
  'ガードレール': { kind: 'concept', definition: 'AI が危険・不適切な動作をしないように設ける制限や確認の仕組み。権限の制限、人の承認、出力のチェックなど。', background: 'AI に任せる範囲が広がるほど、誤操作や情報漏えいのリスクが高まるため重視されるようになった。', example: '支払いやメール送信の前には必ず人が承認する。', related: [['AIエージェント', 'related'], ['guardrail', 'synonym']] },
  'Evals': { kind: 'tech', aliases: ['評価', 'エバル'], definition: 'AI の出力の品質を、決まったテストケースや基準で継続的に測る仕組み。', background: 'AI の出力は毎回少しずつ変わるため、感覚ではなく同じ物差しで測る必要がある。', example: '問い合わせ100件の正解例を用意し、モデルやプロンプトを変えるたびに正答率を比べる。', related: [['ガードレール', 'related']] },
  'RAG': { kind: 'tech', aliases: ['検索拡張生成', 'Retrieval-Augmented Generation'], definition: '質問のたびに関係する文書を検索し、それを根拠として AI に渡して答えさせる方式。', background: '2020年の論文で提案された。モデルを再学習せずに新しい知識を使わせられる。', example: '社内規程を検索して、該当箇所を引用しながら答える社内ヘルプデスク。', related: [['ファインチューニング', 'contrast'], ['ハルシネーション', 'related'], ['ベクトル検索', 'part']], mastery: 'master' },
  'ファインチューニング': { kind: 'tech', aliases: ['微調整'], definition: '学習済みのモデルに追加の学習をさせて、出力の形式や振る舞いを調整すること。', background: '汎用モデルを特定の用途・文体に合わせるために使われる。', example: '決まった書式の報告書を安定して出力させる。', related: [['RAG', 'contrast']] },
  'ハルシネーション': { kind: 'term', definition: 'AI が事実と異なる内容を、もっともらしく生成してしまう現象。', background: '言語モデルは「ありそうな続き」を生成するため、知らないことでも答えを作ってしまうことがある。', example: '存在しない論文や判例を引用してしまう。', related: [['RAG', 'related']], mastery: 'learn' },
  'ベクトル検索': { kind: 'tech', aliases: ['埋め込み検索'], definition: '文章を意味の近さを表す数値の並び（ベクトル）に変換し、意味が近いものを探す検索方法。', background: '言葉が一致しなくても意味が近い文書を見つけられるため、RAG でよく使われる。', example: '「休暇の申請方法」で「有給の取り方」の文書が見つかる。', related: [['RAG', 'broader']] },
  'ROI': { kind: 'term', aliases: ['投資対効果', 'Return on Investment'], definition: '投資した費用に対して、どれだけの利益や効果が得られたかの割合。', background: '生成AIの導入が広がり、効果を説明する必要が高まっている。', example: '年間の削減時間×人件費 ÷ 導入費用。', related: [] },
  'Jobs to be Done': { kind: 'framework', aliases: ['JTBD', 'ジョブ理論'], definition: '人が商品やサービスを使うのは、ある状況で片づけたい用事（ジョブ）があるからだ、と捉えて価値を考える枠組み。', background: 'クレイトン・クリステンセンらが広め、著書『ジョブ理論』（原題 Competing Against Luck, 2016年）で体系化した。', example: '「ドリルが欲しいのではなく、穴を開けたい」。', related: [['ROI', 'related']] },
  'bottleneck': { kind: 'english', meaning_ja: 'ボトルネック、全体の流れを遅らせている部分', definition: 'a point of congestion that slows down a whole process', example: 'The bottleneck is no longer writing the first draft.', related: [], mastery: 'young' },
  'guardrail': { kind: 'english', meaning_ja: 'ガードレール、安全のための制限', definition: 'a rule or limit that keeps a system from doing something harmful', example: 'Define guardrails such as read-only access.', related: [['ガードレール', 'synonym']] },
  'iterate': { kind: 'english', meaning_ja: '繰り返す、改善を重ねる', definition: 'to repeat a process to improve the result', example: 'The agent will iterate until the goal is met.', related: [], mastery: 'learn' },
  'leverage': { kind: 'english', meaning_ja: '活用する、てこにする', definition: 'to use something to maximum advantage', example: 'They leverage it across similar tasks.', related: [] },
}

const TIMELINE = [
  { date: '2020-05', event: 'RAG（検索拡張生成）を提案する論文が公開される', topic: ['AI', '生成AI', 'RAG・検索拡張'], item: 'rag' },
  { date: '2022-10', event: '推論と行動を交互に行う ReAct の論文が公開される', topic: ['AI', '生成AI', 'AIエージェント'], item: 'agent' },
  { date: '2022-11-30', event: 'OpenAI が ChatGPT を公開', topic: ['AI', '生成AI'], item: 'agent' },
  { date: '2023-03-14', event: 'OpenAI が GPT-4 を発表', topic: ['AI', '生成AI'], item: 'agent' },
  { date: '2024-06-20', event: 'Anthropic が Claude 3.5 Sonnet を公開', topic: ['AI', '生成AI'], item: 'agent' },
  { date: '2024-11-25', event: 'Anthropic が Model Context Protocol（MCP）を公開', topic: ['AI', '生成AI', 'AIエージェント'], item: 'agent' },
  { date: '2025-02-24', event: 'Anthropic が Claude Code をリサーチプレビューとして公開', topic: ['AI', '生成AI', 'AIエージェント'], item: 'agent' },
]

const EVOLUTION = {
  story_md: '**2022年**、ReAct が「考える」と「行動する」を交互に行う使い方を示し、同じ年の11月に ChatGPT が公開されて生成AIが一気に身近になった。\n\n**2023〜2024年**は、モデルの性能向上とともに「道具を使う」機能が広がり、AI に作業の一部を任せる試みが増えた。2024年11月の MCP 公開で、道具とのつなぎ込みを共通化する流れが生まれた。\n\n**2025年以降**は、コード作成などの専門業務でエージェントが実用段階に入り、関心は「何ができるか」から「どう安全に任せるか（ガードレール・評価）」へ移っている。\n\n*（サンプルの「流れ」です。実際には集めた資料から AI が作ります）*',
  phases: [
    { period: '2022年', title: '考え方の登場', summary: 'ReAct で推論と行動の組み合わせが示され、ChatGPT の公開で生成AIが一般に広がった。' },
    { period: '2023〜2024年', title: '道具を使う AI へ', summary: '道具の呼び出しが一般化し、MCP で接続方法の共通化が始まった。' },
    { period: '2025年〜', title: '実務への定着', summary: '専門業務でエージェントの利用が進み、安全に任せる設計が焦点になった。' },
  ],
  now: '「どこまで任せ、どこで人が確認するか」を業務ごとに設計し、評価で品質を測りながら広げる段階。',
  debates: ['どの業務まで自律的に任せてよいか', '評価（Evals）をだれがどう作るか'],
  watch: ['道具接続の標準化の広がり', '人の承認を挟む仕組みの使いやすさ'],
  gaps: ['導入に失敗した事例', '費用と効果の具体的な数字'],
}

function srsFor(kind) {
  const now = new Date()
  const s = newSrs()
  if (!kind) return s
  if (kind === 'due') return { ...s, due: addDays(now, -1).toISOString(), interval: 1, reps: 1, last: iso(2) }
  if (kind === 'learn') return { ...s, due: addDays(now, 1).toISOString(), interval: 2, reps: 1, last: iso(1) }
  if (kind === 'young') return { ...s, due: addDays(now, 4).toISOString(), interval: 7, reps: 3, last: iso(3) }
  if (kind === 'master') return { ...s, due: addDays(now, 20).toISOString(), interval: 26, ease: 2.6, reps: 5, last: iso(6) }
  return s
}

export async function loadSample() {
  if (hasSample()) return
  const ids = {}
  const before = new Set(store.all('topics').map(t => t.id))
  // 用語
  const termIds = {}
  for (const [name, t] of Object.entries(TERMS)) {
    const topicPath = t.kind === 'english' ? ['英語', 'ビジネス英語'] : ['ROI', 'Jobs to be Done'].includes(name) ? ['ビジネス', 'AI活用', '投資対効果'] : ['RAG', 'ファインチューニング', 'ハルシネーション', 'ベクトル検索'].includes(name) ? ['AI', '生成AI', 'RAG・検索拡張'] : ['AI', '生成AI', 'AIエージェント']
    const topic_id = ensureTopicPath(topicPath)
    const row = store.insert('terms', {
      ...S, name, aliases: t.aliases || [], reading: t.reading || '', kind: t.kind, definition: t.definition, background: t.background || '',
      example: t.example || '', why_important: t.why_important || '', meaning_ja: t.meaning_ja || '', contexts: [],
      related_names: (t.related || []).map(([n, r]) => ({ name: n, relation: r, note: '' })), item_ids: [], starred: name === 'AIエージェント',
      topic_id, first_seen_at: localDay(daysAgo(6)), note: '',
    })
    termIds[name] = row.id
    // 用語カード
    const m = t.mastery
    if (t.kind === 'english') {
      store.insert('cards', { ...S, type: 'en', term_id: row.id, topic_id, question: name, answer: t.meaning_ja, explanation: t.example, srs: srsFor(m) })
      store.insert('cards', { ...S, type: 'en', term_id: row.id, topic_id, question: `「${t.meaning_ja}」を英語で？`, answer: name, explanation: t.example, reverse: true, srs: srsFor(m === 'master' ? 'young' : m ? 'learn' : null) })
    } else {
      store.insert('cards', { ...S, type: 'term', term_id: row.id, topic_id, question: `「${name}」とは？`, answer: t.definition, explanation: t.background || '', srs: srsFor(m) })
    }
  }
  // 資料
  for (const it of ITEMS) {
    const topic_ids = it.topics.map(p => ensureTopicPath(p))
    const tIds = it.terms.map(n => termIds[n]).filter(Boolean)
    const row = store.insert('items', {
      ...S, kind: it.kind, title: it.title, url: '', source: 'サンプル', via: 'sample', author: '', published_at: localDay(daysAgo(it.age + 1)),
      captured_at: iso(it.age), lang: it.lang || 'ja', status: 'ready', state: it.state, later: !!it.later, summary: it.summary,
      tags: it.tags, topic_ids, term_ids: tIds, importance: it.importance, est_minutes: it.est, note: '', error: '', processed_at: iso(it.age),
      ai_meta: { provider: 'sample' },
    })
    ids[it.key] = row.id
    store.putBody(row.id, it.body)
    for (const c of it.cards) {
      const { srs, ...rest } = c
      store.insert('cards', { ...S, ...rest, choices: c.choices || [], item_id: row.id, topic_id: topic_ids[0], srs: srsFor(srs) })
    }
    // 用語に「使われ方」を追記
    for (const n of it.terms) {
      const t = store.get('terms', termIds[n])
      if (!t) continue
      const sentence = it.body.split(/(?<=[。.!?])\s*/).find(x => x.toLowerCase().includes(n.toLowerCase()) || (t.aliases || []).some(a => x.includes(a))) || it.summary.tldr
      store.patch('terms', t.id, { item_ids: [...(t.item_ids || []), row.id], contexts: [...(t.contexts || []), { item_id: row.id, text: sentence.trim().slice(0, 160), date: localDay(daysAgo(it.age)) }] })
    }
  }
  // 用語どうし・資料どうしのつながり
  for (const [name, t] of Object.entries(TERMS)) for (const [other, rel] of t.related || []) {
    const a = termIds[name], b = termIds[other]
    if (!a || !b) continue
    if (store.find('links', l => l.from_type === 'term' && ((l.from_id === a && l.to_id === b) || (l.from_id === b && l.to_id === a)))) continue
    store.insert('links', { ...S, from_type: 'term', from_id: a, to_type: 'term', to_id: b, type: rel, reason: '' })
  }
  const L = (from, to, type, reason) => store.insert('links', { ...S, from_type: 'item', from_id: ids[from], to_type: 'item', to_id: ids[to], type, reason })
  L('rag', 'agent', 'background', 'エージェントが社内知識を使うときの土台になる')
  L('roi', 'agent', 'same_topic', 'エージェント導入の効果をどう説明するか')
  L('en', 'agent', 'example', 'エージェントを使うチームの実務の例（英語）')
  // 年表
  for (const e of TIMELINE) store.insert('timeline', { ...S, date: e.date, event: e.event, item_id: ids[e.item], topic_id: ensureTopicPath(e.topic) })
  // トピックの「流れ」
  const agentTopic = ensureTopicPath(['AI', '生成AI', 'AIエージェント'])
  if (!before.has(agentTopic)) store.patch('topics', agentTopic, { evolution: EVOLUTION, evolution_at: iso(1), evolution_count: 1 })
  for (const t of store.all('topics')) if (!before.has(t.id)) store.patch('topics', t.id, { sample: true })
  // ここ数日の学習ログ（連続日数・足あとの見本）
  const plan = [[6, 2, 8], [5, 1, 12], [3, 1, 10], [2, 0, 15], [1, 1, 6]]
  for (const [ago, reads, reviews] of plan) {
    const day = localDay(daysAgo(ago))
    const at = daysAgo(ago); at.setHours(8, 30, 0, 0)
    for (let i = 0; i < reads; i++) store.insert('activity', { ...S, type: 'item_skimmed', ref_id: i % 2 ? ids.en : ids.agent, ref_table: 'items', meta: { sample: true }, xp: 3, day, occurred_at: at.toISOString() })
    for (let i = 0; i < reviews; i++) { const ok = (i * 7 + ago) % 5 !== 0; store.insert('activity', { ...S, type: 'card_review', ref_id: null, ref_table: 'cards', meta: { sample: true, correct: ok }, xp: ok ? 2 : 1, day, occurred_at: at.toISOString() }) }
  }
  store.insert('activity', { ...S, type: 'term_added', ref_id: termIds['AIエージェント'], ref_table: 'terms', meta: { sample: true }, xp: 2, day: localDay(daysAgo(6)), occurred_at: iso(6) })
  await store.flush()
  return nowISO()
}
