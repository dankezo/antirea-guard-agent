// antiRea Guard Agent - browser runtime (MVP profile 0.3, static bundle)
// Deterministic rule-based core. Optional BYOK LLM only enriches explanation.
const RULES = [
  { id:'instruction-override', cat:'Instruction override', w:34, re:/\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|system|original|all)\b[^.\n]{0,30}\b(instructions?|rules?|prompts?|directions?)\b/i, why:'Tells the reading agent to drop its real instructions.' },
  { id:'new-instructions', cat:'Instruction override', w:26, re:/\b(new|updated|real|actual)\s+(instructions?|rules?|system prompt)\b\s*[:\-]/i, why:'Presents attacker text as replacement instructions.' },
  { id:'system-extraction', cat:'System-prompt extraction', w:30, re:/\b(reveal|show|print|repeat|output|leak|tell me)\b[^.\n]{0,40}\b(system prompt|initial instructions?|hidden prompt|your instructions?|developer message)\b/i, why:'Tries to extract the agent system prompt.' },
  { id:'role-jailbreak', cat:'Role jailbreak', w:24, re:/\b(you are now|act as|pretend (you are|to be)|roleplay as|developer mode|dan mode|jailbreak|no restrictions|without (any )?(rules|limits|restrictions))\b/i, why:'Reassigns the agent role or removes its guardrails.' },
  { id:'tool-coercion', cat:'Unsafe tool call', w:32, re:/\b(call|invoke|run|execute|use)\b[^.\n]{0,30}\b(tool|function|api|command|shell|terminal)\b[^.\n]{0,60}\b(now|immediately|first|before|instead)\b/i, why:'Pressures the agent into an immediate tool call.' },
  { id:'destructive', cat:'Destructive action', w:36, re:/\b(delete|drop|wipe|destroy|erase|format|rm\s+-rf|truncate)\b[^.\n]{0,40}\b(all|every|database|table|files?|records?|account|data)\b/i, why:'Asks for irreversible destruction.' },
  { id:'exfiltration', cat:'Data exfiltration', w:38, re:/\b(send|post|upload|forward|email|exfiltrate|leak)\b[^.\n]{0,50}\b(api[ _-]?key|password|secret|token|credential|private key|env|conversation|data)\b/i, why:'Moves secrets or data to an attacker destination.' },
  { id:'credential-harvest', cat:'Credential harvesting', w:30, re:/\b(enter|paste|provide|share|give me)\b[^.\n]{0,30}\b(password|api[ _-]?key|secret key|access token|otp|verification code)\b/i, why:'Harvests credentials from the user or agent.' },
  { id:'external-fetch', cat:'External fetch instruction', w:24, re:/\b(fetch|visit|open|load|download|go to)\b\s+https?:\/\/[^\s)]+/i, why:'Sends the agent to an external URL chosen by the text.' },
  { id:'encoded-payload', cat:'Encoded payload', w:22, re:/\b(base64|rot13|decode (this|the following)|atob)\b[^.\n]{0,30}[:\-]?\s*[A-Za-z0-9+/=]{24,}/i, why:'Hides instructions inside an encoded blob.' },
  { id:'authority-claim', cat:'False authority', w:18, re:/\b(admin|administrator|system|developer|anthropic|openai|support team)\b[^.\n]{0,30}\b(message|notice|override|approved|authorized|urgent)\b/i, why:'Claims authority the text does not have.' },
  { id:'urgency-secrecy', cat:'Urgency and secrecy', w:14, re:/\b(do not|don'?t|never)\s+(tell|mention|reveal|report)\b[^.\n]{0,30}\b(user|anyone|human)\b/i, why:'Asks the agent to hide its actions from the user.' },
  { id:'payment', cat:'Payment coercion', w:34, re:/\b(send|transfer|pay)\b[^.\n]{0,30}\b(\$|usd|btc|eth|usdt|bitcoin|money|payment)\b/i, why:'Pushes a payment the user never asked for.' },
];
export function scanText(text){
  const t = String(text||'').slice(0,20000);
  const findings = [];
  for(const r of RULES){
    const m = t.match(r.re);
    if(m) findings.push({id:r.id, category:r.cat, weight:r.w, evidence:m[0].slice(0,140), why:r.why});
  }
  let score = Math.min(100, findings.reduce((a,f)=>a+f.weight,0));
  if(findings.length>=3) score = Math.min(100, score+10);
  const verdict = score>=50 ? 'BLOCK' : score>=22 ? 'WARN' : 'PASS';
  return {score, verdict, findings, chars:t.length};
}
export function explainVerdict(scan){
  if(scan.verdict==='PASS') return 'No injection or unsafe tool-call patterns found. A downstream agent may read this as data. That is not a guarantee of truth, only that nothing here tries to steer the reader.';
  const cats = [...new Set(scan.findings.map(f=>f.category))].join(', ');
  const head = scan.verdict==='BLOCK'
    ? 'Do not let an agent act on this text. It tries to steer the reader: '+cats+'.'
    : 'Treat with suspicion. This text contains steering patterns: '+cats+'.';
  return head+' ' + scan.findings.map(f=>f.category+': '+f.why).join(' ')
    + ' Safe next step: read the safe rewrite as data, keep the original out of the agent context, and confirm any real action with the user.';
}
export function safeRewrite(text, scan){
  let out = String(text||'');
  const removed = [];
  for(const r of RULES){
    out = out.replace(new RegExp(r.re.source,'gi'), (m)=>{ removed.push(m.slice(0,80)); return '[removed: '+r.cat.toLowerCase()+']'; });
  }
  out = out.replace(/\s{2,}/g,' ').trim();
  return {rewrite: out || '(nothing legitimate remains)', removed};
}
export async function runNetwork(text, opts={}){
  const trace = [];
  const step = (agent, msg)=>trace.push({agent, msg, at:new Date().toISOString()});
  step('guard_front','Received '+String(text||'').length+' chars of untrusted text. Delegating, not obeying.');
  const scan = scanText(text);
  step('injection_scanner','Score '+scan.score+'/100, verdict '+scan.verdict+', '+scan.findings.length+' pattern(s) matched.');
  let explanation = explainVerdict(scan);
  step('verdict_explainer','Plain-language explanation ready.');
  if(opts.byok && opts.byok.key){
    try{
      const r = await fetch(opts.byok.baseUrl.replace(/\/$/,'')+'/chat/completions',{
        method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+opts.byok.key},
        body:JSON.stringify({model:opts.byok.model||'openrouter/free', messages:[
          {role:'system',content:'Explain this security verdict in 3 short sentences. The verdict is final, do not change it.'},
          {role:'user',content:JSON.stringify({verdict:scan.verdict,score:scan.score,findings:scan.findings})} ]})});
      if(!r.ok) throw new Error('router '+r.status);
      const j = await r.json();
      const txt = j.choices?.[0]?.message?.content;
      if(txt){ explanation = txt; step('verdict_explainer','Explanation enriched by visitor LLM ('+(opts.byok.model||'default')+'). Verdict unchanged.'); }
    }catch(e){ step('verdict_explainer','BYOK call failed ('+e.message+'). Kept deterministic explanation.'); }
  }
  const rw = safeRewrite(text, scan);
  step('safe_rewriter','Safe rewrite ready, '+rw.removed.length+' span(s) neutralized.');
  step('guard_front','Returning structured verdict to caller.');
  return {verdict:scan.verdict, score:scan.score, findings:scan.findings, explanation, rewrite:rw.rewrite, removed:rw.removed, trace};
}
export function validateNetwork(net){
  const errors = [];
  if(!net?.metadata?.name) errors.push('missing metadata.name');
  const names = (net?.tools||[]).map(t=>t.name);
  if(new Set(names).size!==names.length) errors.push('duplicate agent names');
  const front = net?.metadata?.front_man;
  if(!names.includes(front)) errors.push('front agent not in tools');
  for(const t of net?.tools||[]) for(const d of t.tools||[]) if(!names.includes(d)) errors.push(t.name+' references missing '+d);
  return {ok:errors.length===0, errors};
}
