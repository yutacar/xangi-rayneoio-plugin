// Applied only by /api/device/inbox when source === rayneo-io.
export function rayneoPolicy(input:string,env:NodeJS.ProcessEnv=process.env,requested?:unknown,provider?:unknown){
  const text=input.trim().normalize('NFKC')
  const detail=/(詳し[くい]|くわしく|詳細|深掘り|掘り下げ|もっと長く|in (?:more )?detail|detailed|elaborate|tell me more|explain more|详细|詳細|展开说|具体说)/i.test(text)
    && !/(詳しくなくて|詳しくしない|詳細不要|no details|不用详细)/i.test(text)
  const raw=Number(env.XANGI_RAYNEO_REPLY_CHARS)
  const chars=Number.isInteger(raw)&&raw>=50&&raw<=2000?raw:200
  const concise=!detail&&env.XANGI_RAYNEO_SHORT_REPLY!=='false'
  const guide='[RayNeo iO] '+(concise?
    'この回答だけ、結論を先に、およそ'+chars+'文字以内で簡潔に。前置きや追加提案は省略。':
    'この回答には短文の文字数制限を適用せず、必要な詳しさで説明してください。')+
    ' 質問の言語で、Markdown装飾のないプレーンテキストで回答してください。'
  // Unknown queries retain the workspace lookup. This never disables actual tools.
  const personal=/以前|前回|さっき|記憶|予定|私の|自分の|過去|履歴|プロジェクト|ファイル|会話|メモ|覚えて|設定|workspace|project|\b(my|our|previous|remember|history|file)\b|我的|之前|项目|记录/i
  const simple=/^(こんにちは|おはよう|こんばんは|ありがとう|おやすみ|你好|早上好|谢谢|hello\b|hi\b|thanks\b)|翻訳|訳して|英語で|和訳|計算|天気|気温|ニュース|とは[？?。]?$|\b(translate|calculate|weather|news|what is)\b|翻译|天气|新闻|^[\d\s+*/×÷().=-]+$/i
  // Standalone general questions do not need a private-workspace search.
  const general=/^(?:.{1,48}(?:って何|とは何|の意味|の定義|を英語で|を日本語で)|(?:define|how many|convert|how much is|what does) .{1,72}|(?:什么是|请解释|换算).{1,48})[？?。.! ]*$/i.test(text)
  const privateContext=/これ|それ|この|その|さっき|うちの|自宅|明日やる|メール|タスク|todo|予定|日記|議事録|会議|ログ|リポジトリ|資料|添付|連絡先|\b(?:this|that|email|meeting|repo|task|notes|calendar|my|our|your)\b|这个|那个|邮件|日程/i.test(text)
  const skip=!detail&&env.XANGI_RAYNEO_PREFLIGHT!=='always'&&!personal.test(text)&&!privateContext&&(simple.test(text)||general)
  if(typeof requested==='string'&&/^[A-Za-z0-9_][A-Za-z0-9_+.@:/-]{0,255}$/.test(requested)&&
    typeof provider==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(provider)){
    return {guide,detail,skip,defaults:{defaultBackend:provider,defaultModel:requested}}
  }
  const backend=env.XANGI_RAYNEO_BACKEND?.trim()
  const model=env.XANGI_RAYNEO_MODEL?.trim()
  return {guide,detail,skip,defaults:{
    ...(backend?{defaultBackend:backend}:{}),...(model?{defaultModel:model}:{})
  }}
}

// Only repeat a verified answer to an exact, context-independent arithmetic question.
// No conversation text, tools, network results or arbitrary assistant output is cached.
const answers = new Map<string,{until:number;answer:string}>();
export function arithmeticCache(input:string, scope:string, now=Date.now()){
  if(process.env.XANGI_RAYNEO_CACHE==='off'||input.length>80)return;
  const q=input.normalize('NFKC').trim();
  const match=/^(?:計算して[、 ]*|calculate +|计算 *)?(\d{1,6}) *([+*×÷/-]) *(\d{1,6})(?: *=|は|はいくつ|是多少)?[?。]?$/i.exec(q);
  if(!match)return;
  const a=Number(match[1]),b=Number(match[3]),op=match[2];
  const number=op==='+'?a+b:op==='-'?a-b:op==='*'||op==='×'?a*b:a/b;
  if(!Number.isSafeInteger(number))return;
  const key=JSON.stringify([scope,q]);
  const prior=answers.get(key);
  return {
    hit:prior&&prior.until>now?prior.answer:undefined,
    save(raw:string){
      const answer=raw.normalize('NFKC').trim();
      const value=String(number);
      if(![value,value+'.',value+'です。',value+'です',value+'。'].includes(answer))return;
      if(answers.size>=64)answers.delete(answers.keys().next().value!);
      answers.set(key,{until:now+300000,answer});
    }
  };
}
