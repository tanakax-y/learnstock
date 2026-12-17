// AI 未接続でも始められる、ビジネス英会話フレーズの初期セット（1日数個ずつ取り出す）
// s: 場面 / ja: 日本語 / en: 英語 / n: ニュアンス・使いどころ / alts: 言い換え / sit: どんな場面で言うか
export const BANK = [
  // ---------- はじめまして・自己紹介 ----------
  { s: 'intro', ja: 'はじめまして。お会いできてうれしいです。', en: "It's a pleasure to meet you.", n: '初対面の定番。Nice to meet you. より少し丁寧で、取引先や目上の人にも使える。', alts: ['Great to finally meet you in person.（メールでやり取りしていた相手に）'], sit: '初めての商談で名刺交換するとき' },
  { s: 'intro', ja: 'お噂はかねがね伺っています。', en: "I've heard a lot of good things about you.", n: '紹介を受けて会う相手に。good を入れると好意が伝わる。', alts: ['Sarah has told me so much about you.'], sit: '同僚から紹介された相手と会ったとき' },
  { s: 'intro', ja: '私は〇〇社で事業開発を担当しています。', en: "I'm in charge of business development at ___.", n: '役職名より「何を担当しているか」で言う方が伝わりやすい。', alts: ["I lead the business development team at ___.", 'I look after new partnerships at ___.'], sit: '自己紹介で役割を伝えるとき' },
  { s: 'intro', ja: '主に海外向けの新規事業に携わっています。', en: 'I mainly work on new business initiatives for overseas markets.', n: 'work on ＝取り組んでいる。具体的な対象を後ろに続ける。', alts: ['My focus is on expanding into overseas markets.'], sit: '仕事内容を一言で説明するとき' },
  { s: 'intro', ja: '本日はお時間をいただきありがとうございます。', en: 'Thank you for taking the time to meet with us today.', n: '会議の冒頭の定型。taking the time で「わざわざ」の感謝が出る。', alts: ['I appreciate you making time for this.'], sit: '先方を訪問して会議を始めるとき' },
  { s: 'intro', ja: 'どうぞ〇〇と呼んでください。', en: 'Please call me ___.', n: '英語圏ではファーストネームで呼び合うのが一般的。最初に伝えると距離が縮まる。', alts: ['Just call me ___. Everyone does.'], sit: '名前の呼び方を伝えるとき' },
  { s: 'intro', ja: '今後ともよろしくお願いします。', en: 'I look forward to working with you.', n: '「よろしく」に当たる万能の一言。これからの協業を前向きに表す。', alts: ["I'm looking forward to working together.", "Let's keep in touch."], sit: '初回の打ち合わせの締めに' },

  // ---------- 雑談・関係構築 ----------
  { s: 'smalltalk', ja: 'こちらへはよくいらっしゃるんですか？', en: 'Do you come here often for work?', n: '出張先や展示会での軽い話題づくり。for work を付けると自然。', alts: ['Is this your first time in Tokyo?'], sit: '出張先や会場での雑談' },
  { s: 'smalltalk', ja: '最近、お仕事の調子はいかがですか？', en: "How's business been lately?", n: '久しぶりに会う取引先への定番。lately で「最近」の幅を持たせる。', alts: ["How have things been on your end?"], sit: '久しぶりの相手に近況を聞くとき' },
  { s: 'smalltalk', ja: '週末は何か楽しいことをされましたか？', en: 'Did you do anything fun over the weekend?', n: '月曜の会議の冒頭でよく使う。答えを広げやすい質問。', alts: ['How was your weekend?'], sit: '週明けのミーティング前の雑談' },
  { s: 'smalltalk', ja: 'それは面白いですね。もう少し聞かせてください。', en: "That's fascinating. Tell me more.", n: '相手の話を広げるあいづち。興味を示すことが関係構築の基本。', alts: ["Oh really? How did that come about?"], sit: '相手の話にもっと興味を示したいとき' },
  { s: 'smalltalk', ja: '実は私も同じ経験があります。', en: 'Actually, I had a similar experience.', n: '共通点を見つけると一気に距離が縮まる。similar で「似た」を表す。', alts: ['I can totally relate to that.'], sit: '相手の話に共感を示すとき' },
  { s: 'smalltalk', ja: '今度ぜひ食事でもご一緒しましょう。', en: "We should grab dinner sometime.", n: 'grab は気軽さを出す口語。具体的に誘うなら次に日程を聞く。', alts: ["Let me know if you're free for lunch next week."], sit: '関係を深めたい相手に' },
  { s: 'smalltalk', ja: 'お忙しいところすみません、少しだけいいですか？', en: 'Sorry to bother you. Do you have a minute?', n: '話しかける前のクッション。a minute は「少しの時間」。', alts: ['Got a sec?（親しい同僚に）'], sit: '同僚に声をかけるとき' },

  // ---------- 会議の進行 ----------
  { s: 'meeting', ja: 'では、始めましょうか。', en: "Shall we get started?", n: '会議の開始の合図。Let\'s get started. より柔らかい。', alts: ["Let's kick things off."], sit: '会議の冒頭で' },
  { s: 'meeting', ja: '今日の目的は〇〇について合意することです。', en: "The goal of today's meeting is to agree on ___.", n: '最初にゴールを示すと議論がぶれない。agree on ＋決めたい事柄。', alts: ["By the end of this meeting, I'd like us to decide on ___."], sit: '会議のゴールを共有するとき' },
  { s: 'meeting', ja: '本題に戻りましょう。', en: "Let's get back on track.", n: '話が脱線したときに角を立てずに戻す表現。', alts: ["Let's go back to the main point."], sit: '議論が脱線したとき' },
  { s: 'meeting', ja: 'その件は別途話しましょう。', en: "Let's take that offline.", n: '会議の場で深追いせず、後で関係者だけで話す、という意味の定番表現。', alts: ["Can we discuss that separately?", "Let's park that for now."], sit: '論点が広がりすぎたとき' },
  { s: 'meeting', ja: '時間が押しているので、次に進みます。', en: "We're running short on time, so let's move on.", n: 'running short on time ＝時間が足りなくなってきた。', alts: ["In the interest of time, let's move on to the next item."], sit: '時間管理をするとき' },
  { s: 'meeting', ja: '〇〇さん、この点についてどう思いますか？', en: "___, what's your take on this?", n: 'take ＝見解。発言していない人に話を振るときに便利。', alts: ["___, I'd love to hear your thoughts on this."], sit: '参加者に意見を求めるとき' },
  { s: 'meeting', ja: '次のアクションを確認させてください。', en: "Let's go over the next steps.", n: '会議の締めに必須。誰が・何を・いつまでに、を確認する。', alts: ["Before we wrap up, let's confirm who's doing what."], sit: '会議の最後に' },

  // ---------- 意見を述べる・賛否 ----------
  { s: 'opinion', ja: '私の考えでは、〇〇だと思います。', en: 'From my perspective, ___.', n: 'I think より「自分の立場からは」というニュアンスで、主張を柔らかくする。', alts: ['The way I see it, ___.', 'In my view, ___.'], sit: '自分の意見を述べるとき' },
  { s: 'opinion', ja: 'おっしゃることはよく分かります。', en: 'I see where you are coming from.', n: '相手の立場や背景を理解した、と示す表現。反論の前置きにも使える。', alts: ['I understand your point.'], sit: '相手の意見を受け止めるとき' },
  { s: 'opinion', ja: 'その点には完全に同意します。', en: 'I completely agree with you on that.', n: 'on that で「その点については」と範囲を限定できる。', alts: ["I couldn't agree more.", "You're absolutely right."], sit: '強く賛成するとき' },
  { s: 'opinion', ja: 'ある程度は同意しますが、〇〇という懸念もあります。', en: 'I agree to some extent, but I have some concerns about ___.', n: '部分的に賛成しつつ懸念を伝える、ビジネスで最も使う型。', alts: ['I see your point, but ___.'], sit: '部分的に賛成するとき' },
  { s: 'opinion', ja: '別の見方をしてもいいですか？', en: 'Can I offer a different perspective?', n: '反対意見を言う前のクッション。許可を求める形で角が立たない。', alts: ['Let me play devil\'s advocate for a moment.'], sit: '反対意見を述べる前に' },
  { s: 'opinion', ja: '正直に言うと、それはうまくいかないと思います。', en: "To be honest, I'm not sure that would work.", n: "I'm not sure で否定を和らげる。英語でも直接的すぎる否定は避ける。", alts: ["I have my doubts about that approach."], sit: 'はっきり懸念を示すとき' },
  { s: 'opinion', ja: 'それは良いポイントですね。', en: "That's a good point.", n: '相手の意見を認める基本のあいづち。議論の空気を良くする。', alts: ["That's a fair point.", 'Good call.'], sit: '相手の発言を評価するとき' },

  // ---------- 深い議論（掘り下げ・確認・反論） ----------
  { s: 'deep', ja: 'つまり、〇〇ということですか？', en: 'So what you are saying is ___?', n: '相手の発言を言い換えて確認する。誤解を防ぐ最強の一言。', alts: ['If I understand correctly, ___?'], sit: '相手の主張を確認するとき' },
  { s: 'deep', ja: 'もう少し詳しく説明していただけますか？', en: 'Could you elaborate on that?', n: 'elaborate ＝詳しく述べる。会議で掘り下げるときの定番。', alts: ['Could you walk me through that?', 'Can you unpack that a bit?'], sit: '詳細を聞きたいとき' },
  { s: 'deep', ja: 'その根拠は何ですか？', en: "What's the reasoning behind that?", n: '「根拠を出せ」と詰めずに、考えの筋道を尋ねる柔らかい聞き方。', alts: ['What data are we basing this on?'], sit: '主張の裏付けを確認するとき' },
  { s: 'deep', ja: '前提を確認させてください。', en: 'Let me check my assumptions here.', n: '議論が噛み合わないときは前提のずれが原因のことが多い。', alts: ['Are we on the same page about ___?'], sit: '議論が噛み合わないとき' },
  { s: 'deep', ja: '一歩引いて全体を見てみましょう。', en: "Let's take a step back and look at the big picture.", n: '細部の議論に入り込みすぎたときに視点を上げる。', alts: ['Let\'s zoom out for a second.'], sit: '議論が細部に入り込んだとき' },
  { s: 'deep', ja: 'もしそれが本当なら、〇〇はどう説明できますか？', en: 'If that is the case, how do we explain ___?', n: '相手の論理の矛盾を、攻撃せずに問いの形で指摘する。', alts: ['How does that square with ___?'], sit: '論理の穴を指摘するとき' },
  { s: 'deep', ja: '本当の課題は〇〇だと思います。', en: 'I think the real issue here is ___.', n: '表面的な論点から本質へ議論を移す。the real issue が効く。', alts: ['What it really comes down to is ___.'], sit: '本質的な論点を示すとき' },
  { s: 'deep', ja: 'それはトレードオフの問題ですね。', en: "It's really a question of trade-offs.", n: 'どちらかが正解ではなく、何を優先するかの問題だと整理する。', alts: ["It depends on what we're optimizing for."], sit: '対立を整理するとき' },

  // ---------- 交渉 ----------
  { s: 'negotiation', ja: 'その条件では難しいです。', en: "I'm afraid we can't accept those terms.", n: "I'm afraid で断りを丁寧にする。terms ＝条件。", alts: ["That doesn't quite work for us."], sit: '条件を断るとき' },
  { s: 'negotiation', ja: 'もう少し柔軟に対応していただけませんか？', en: 'Is there any flexibility on that?', n: '価格や納期の譲歩を引き出す、直接的すぎない聞き方。', alts: ['Is there any room for negotiation?'], sit: '譲歩を求めるとき' },
  { s: 'negotiation', ja: 'もし〇〇していただけるなら、△△できます。', en: 'If you can ___, we would be able to ___.', n: '交渉の基本は条件付きの交換。if を使って譲歩とセットで提案する。', alts: ["We could consider ___ if you're willing to ___."], sit: '条件交換を提案するとき' },
  { s: 'negotiation', ja: 'お互いに納得できる落としどころを探しましょう。', en: "Let's find a middle ground that works for both of us.", n: 'middle ground ＝妥協点。協調的な姿勢を示す。', alts: ["Let's find a win-win solution."], sit: '歩み寄りを促すとき' },
  { s: 'negotiation', ja: '社内で検討して、改めてご連絡します。', en: 'Let me discuss this internally and get back to you.', n: 'その場で即答しないための定番。get back to you ＝折り返す。', alts: ['I need to run this by my team first.'], sit: '即答を避けたいとき' },
  { s: 'negotiation', ja: 'それが私たちの最終的な提案です。', en: 'This is our best and final offer.', n: 'これ以上譲れないことを明確に示す。使いどころは慎重に。', alts: ["That's as far as we can go."], sit: '交渉の最終局面で' },
  { s: 'negotiation', ja: '御社にとってのメリットは〇〇です。', en: 'What this means for you is ___.', n: '提案を相手の利益に翻訳して伝える。説得力が一段上がる。', alts: ['The benefit on your side would be ___.'], sit: '提案の価値を伝えるとき' },

  // ---------- 依頼・お願い・断り ----------
  { s: 'request', ja: 'お願いがあるのですが。', en: 'Could I ask you a favor?', n: '頼みごとの前置き。いきなり用件に入らないのが丁寧。', alts: ['Would you mind doing me a favor?'], sit: '頼みごとを切り出すとき' },
  { s: 'request', ja: '金曜日までにご確認いただけますか？', en: 'Would it be possible for you to review this by Friday?', n: 'Would it be possible で期限付きの依頼を丁寧にする。', alts: ['Could you take a look at this by Friday?'], sit: '期限付きでレビューを依頼するとき' },
  { s: 'request', ja: 'ご無理のない範囲でお願いします。', en: 'Only if you have the bandwidth.', n: 'bandwidth ＝（仕事の）余力。相手の負担に配慮する一言。', alts: ['No rush. Whenever you get a chance.'], sit: '負担をかけたくないとき' },
  { s: 'request', ja: '申し訳ありませんが、今回はお引き受けできません。', en: "I'm sorry, but I'll have to pass on this one.", n: 'pass on ＝見送る。this one で「今回は」と限定し、関係を保つ。', alts: ["Unfortunately, I don't have the capacity right now."], sit: '依頼を断るとき' },
  { s: 'request', ja: '少し考える時間をいただけますか？', en: 'Can I get back to you on that?', n: '即答できないときに保留する万能表現。', alts: ['Let me sleep on it.（一晩考えたい）'], sit: '即答できないとき' },
  { s: 'request', ja: '助かります。ありがとうございます。', en: 'That would be a huge help. Thanks.', n: '依頼を受けてもらったときの感謝。huge で気持ちを強める。', alts: ['I really appreciate it.', 'You\'re a lifesaver.（親しい相手に）'], sit: '依頼を受けてもらったとき' },

  // ---------- オンライン会議・電話 ----------
  { s: 'online', ja: '私の声は聞こえていますか？', en: 'Can everyone hear me okay?', n: 'オンライン会議の冒頭の定番確認。', alts: ['Am I coming through clearly?'], sit: 'オンライン会議の開始時' },
  { s: 'online', ja: '画面を共有しますね。', en: 'Let me share my screen.', n: '画面共有の宣言。続けて Can you see it? と確認する。', alts: ['I\'ll share my screen. Can you all see it?'], sit: '資料を見せるとき' },
  { s: 'online', ja: '音声が途切れています。', en: "You're breaking up a little.", n: 'break up ＝（通信が）途切れる。相手を責めない言い方。', alts: ['Sorry, I lost you there for a second.'], sit: '通信が悪いとき' },
  { s: 'online', ja: 'ミュートになっていますよ。', en: "I think you're on mute.", n: 'I think で柔らかく指摘する。オンライン会議で最もよく聞く一言。', alts: ["You're still muted."], sit: '相手がミュートのまま話しているとき' },
  { s: 'online', ja: 'すみません、話がかぶってしまいました。どうぞ。', en: 'Sorry, go ahead.', n: 'オンラインで発言が重なったとき。譲るのがマナー。', alts: ['Sorry, you first.'], sit: '発言が重なったとき' },
  { s: 'online', ja: '後ほど議事録を共有します。', en: "I'll send out the meeting notes afterward.", n: 'send out で参加者全員に送るニュアンス。', alts: ["I'll follow up with a summary by email."], sit: '会議の終わりに' },

  // ---------- プレゼン・説明 ----------
  { s: 'presentation', ja: '本日は3つのポイントについてお話しします。', en: "Today, I'm going to cover three main points.", n: '最初に構成を示すと聞き手が迷わない。cover ＝扱う。', alts: ['I\'ve divided my talk into three parts.'], sit: 'プレゼンの冒頭で' },
  { s: 'presentation', ja: '結論から申し上げます。', en: 'Let me start with the bottom line.', n: 'bottom line ＝結論・要点。英語のビジネスでは結論先行が基本。', alts: ['To cut to the chase, ___.'], sit: '結論を先に伝えるとき' },
  { s: 'presentation', ja: 'このグラフをご覧ください。', en: "As you can see from this chart, ___.", n: 'データを示しながら主張につなげる。chart はグラフ全般に使える。', alts: ["If you look at this graph, you'll notice ___."], sit: 'データを説明するとき' },
  { s: 'presentation', ja: 'ここが最も重要なポイントです。', en: 'This is the key takeaway.', n: 'takeaway ＝持ち帰ってほしい要点。強調したい箇所で使う。', alts: ['If you remember one thing, remember this.'], sit: '要点を強調するとき' },
  { s: 'presentation', ja: '良いご質問ですね。', en: "That's a great question.", n: '質問への受け答えの定番。答えを考える時間稼ぎにもなる。', alts: ['Thanks for raising that.'], sit: '質疑応答で' },
  { s: 'presentation', ja: '確認して、後ほど回答いたします。', en: "Let me look into that and get back to you.", n: 'その場で答えられない質問への誠実な対応。look into ＝調べる。', alts: ["I don't have that number on hand, but I'll follow up."], sit: '答えられない質問を受けたとき' },

  // ---------- まとめ・フォローアップ ----------
  { s: 'closing', ja: '今日の内容をまとめると、〇〇です。', en: "To sum up what we've discussed, ___.", n: '会議やプレゼンの締めに要点を整理する。', alts: ['So, to recap, ___.'], sit: '議論をまとめるとき' },
  { s: 'closing', ja: '先日はありがとうございました。', en: 'Thank you again for your time the other day.', n: 'フォローアップのメールの書き出しの定番。', alts: ['It was great meeting you last week.'], sit: '会議後のお礼メールで' },
  { s: 'closing', ja: '進捗について確認させてください。', en: 'I just wanted to check in on the progress.', n: 'check in ＝様子を確認する。催促を柔らかく伝えられる。', alts: ['Just following up on my previous email.'], sit: '進捗を確認したいとき' },
  { s: 'closing', ja: '何かご不明な点があれば、お気軽にご連絡ください。', en: "Please don't hesitate to reach out if you have any questions.", n: 'メールの締めの定番。reach out ＝連絡する。', alts: ['Let me know if you need anything else.'], sit: 'メールの締めに' },
  { s: 'closing', ja: '認識を合わせておきたいのですが。', en: 'I just want to make sure we are on the same page.', n: 'on the same page ＝認識が一致している。最終確認に。', alts: ['Just to confirm, ___.'], sit: '合意内容を確認するとき' },
  { s: 'closing', ja: '次回は来週の火曜日でいかがでしょうか？', en: 'How does next Tuesday work for you?', n: 'work for you ＝都合がいい。日程調整の定番。', alts: ['Would next Tuesday suit you?'], sit: '次回の日程を決めるとき' },
]
