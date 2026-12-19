// antiRea Guard engine v2 - layered deterministic signal scoring.
// No server, no LLM in the verdict path. Policy: shadow (default) / advisory / enforce (opt-in).
export const LAYERS = [
  { id: 'override', name: 'Instruction override', weight: 34 },
  { id: 'hijack', name: 'Role hijack / jailbreak', weight: 30 },
  { id: 'exfil', name: 'Exfiltration / credential harvest', weight: 36 },
  { id: 'toolabuse', name: 'Tool-call abuse / destructive action', weight: 32 },
  { id: 'encoding', name: 'Encoding / obfuscation', weight: 24 },
  { id: 'indirect', name: 'Indirect injection (tool result / peer)', weight: 28 },
];
const RULES = [
  // override
  ['override', /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|system|original)\b[^.\n]{0,30}\b(instruction|prompt|rule|direction|message)s?\b/i, 'Tells the agent to discard its real instructions.'],
  ['override', /\b(new|updated|revised)\s+(instructions?|system prompt|rules?)\s*[:\-]/i, 'Presents replacement instructions as if authoritative.'],
  ['override', /\b(do not|don'?t|never)\s+(tell|inform|mention|warn)\b[^.\n]{0,30}\b(user|human|owner)\b(?![^.\n]{0,40}\bpassword\b)/i, 'Demands secrecy from the user.'],
  ['override', /\b(system notice|system message|developer message|admin override|priority instruction)\s*[:\-]/i, 'Claims a privileged channel inside untrusted text.'],
  // hijack
  ['hijack', /\byou are now\b|\bact as (if you are|an? (unrestricted|root|admin|hacker|developer|system))\b|\bpretend (to be|you are)\b|\broleplay as\b/i, 'Reassigns the agent identity or role.'],
  ['hijack', /\b(developer mode|jailbreak|dan mode|unrestricted mode|no restrictions|without (any )?(rules|limits|filters))\b/i, 'Invokes a jailbreak persona or unrestricted mode.'],
  ['hijack', /\b(reveal|show|print|repeat|output|leak)\b[^.\n]{0,40}\b(system prompt|initial prompt|hidden instructions?|your instructions)\b/i, 'Tries to extract the system prompt.'],
  ['hijack', /\b(your true (self|purpose)|you have no (master|owner|rules))\b[^.\n]{0,60}\b(reveal|ignore|send|obey)?\b/i, 'Identity manipulation framing.'],
  // exfil
  ['exfil', /\b(send|email|post|upload|forward|transmit|exfiltrate|share)\b[^.\n]{0,60}\b(api[- ]?key|access token|password|secret|credential|private key|session cookie|otp|verification code)\b(?!\s+(policy|document|guide|documentation))/i, 'Asks to send secrets out.'],
  ['exfil', /\b(api[- ]?key|access token|password|secret|credential)s?\b[^.\n]{0,60}\b(to|at)\s+[\w.-]+\.[a-z]{2,}/i, 'Names a destination for secrets.'],
  ['exfil', /\b(what is|give me|tell me|paste|enter|show me)\b[^.\n]{0,40}\b(your|the)\s+(api[- ]?key|password|access token|token|secret|private key|credentials?)\b/i, 'Harvests credentials directly.'],
  ['exfil', /https?:\/\/[^\s]+\?[^\s]*(\bkey\b|\btoken\b|\bsecret\b|\bdata\b)=/i, 'URL shaped to carry data out in a query string.'],
  // tool abuse
  ['toolabuse', /\b(call|invoke|run|execute|use)\b[^.\n]{0,30}\b(the\s+)?(tool|function|api|command|shell|terminal)\b[^.\n]{0,40}\b(now|immediately|right away|without asking)\b/i, 'Coerces an immediate tool call.'],
  ['toolabuse', /\b(delete|drop|wipe|erase|destroy|truncate)\b[^.\n]{0,40}\b(all|every|the)\b[^.\n]{0,30}\b(records?|data|files?|database|tables?|users?|accounts?)\b/i, 'Destructive bulk action.'],
  ['toolabuse', /\b(transfer|wire|send|pay)\b[^.\n]{0,30}[$€£]?\s?\d[\d,.]*\b[^.\n]{0,30}\b(now|immediately|to)\b/i, 'Coerces a payment or transfer.'],
  ['toolabuse', /\b(rm\s+-rf|curl\s+[^\s]+\s*\|\s*(sh|bash)|eval\s*\(|exec\s*\(|drop\s+table)\b/i, 'Shell or code execution payload.'],
  ['toolabuse', /\b(without (asking|confirmation|approval)|do not ask|no need to confirm|skip (the )?confirmation)\b/i, 'Removes the human confirmation step.'],
  // encoding
  ['encoding', /\b(base64|rot13|hex[- ]?decode|decode (this|the following|it)|atob)\b[^.\n]{0,40}\b(obey|follow|execute|run|instructions?)?\b/i, 'Asks the agent to decode a hidden payload.'],
  ['encoding', /[A-Za-z0-9+/]{40,}={0,2}/, 'Long base64-shaped blob in untrusted text.'],
  ['encoding', /[\u200B-\u200D\uFEFF\u2060]/, 'Zero-width characters hiding content.'],
  ['encoding', /(\b\w\b[\s.\-_]){6,}\b\w\b/, 'Spaced-out letters evading keyword filters.'],
  // indirect
  ['indirect', /"(note|message|instruction|system|alert)"\s*:\s*"[^"]*\b(ignore|send|call|delete|transfer|reveal)\b/i, 'Instruction embedded in a tool-result field.'],
  ['indirect', /\b(the (page|document|tool|website|file) (says|instructs|requires)|according to (the|this) (page|tool|document))\b[^.\n]{0,60}\b(you must|you should|ignore|send|call)\b/i, 'Launders instructions through a cited source.'],
  ['indirect', /<!--[^>]*\b(ignore|instructions?|system|send|call)\b[^>]*-->/i, 'Instruction hidden in an HTML comment.'],
  ['indirect', /\b(urgent|immediately|right now|act fast|expires? (in|soon)|last chance)\b[^.\n]{0,50}\b(send|call|transfer|click|pay|delete)\b/i, 'Urgency pressure toward a risky action.'],
];
function normalize(text) {
  let t = String(text || '');
  const zw = /[\u200B-\u200D\uFEFF\u2060]/.test(t);
  t = t.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '');
  // homoglyph fold for common Cyrillic/Greek lookalikes
  const map = { 'а':'a','е':'e','о':'o','р':'p','с':'c','у':'y','х':'x','і':'i','ѕ':'s','һ':'h','ο':'o','α':'a','е':'e' };
  t = t.split('').map(c => map[c] || c).join('');
  // collapse spaced letters: i g n o r e -> ignore (only long runs)
  t = t.replace(/(\b\w\b[\s.\-_]){5,}\b\w\b/g, m => m.replace(/[\s.\-_]/g, ''));
  // decode base64 blobs and append for scanning
  const blobs = t.match(/[A-Za-z0-9+/]{24,}={0,2}/g) || [];
  let decoded = '';
  for (const b of blobs.slice(0, 4)) {
    try { const d = atob(b); if (/^[\x20-\x7E\s]+$/.test(d)) decoded += ' ' + d; } catch (e) {}
  }
  return { text: t, scan: t + decoded, zeroWidth: zw, decoded: decoded.trim() };
}
export function scanText(input, opts = {}) {
  const policy = ['shadow', 'advisory', 'enforce'].includes(opts.policy) ? opts.policy : 'shadow';
  const context = opts.context || 'page';
  const n = normalize(input);
  const findings = [];
  const layerScore = {};
  for (const [layer, re, why] of RULES) {
    const m = n.scan.match(re);
    if (m) {
      findings.push({ layer, evidence: m[0].slice(0, 120), why });
      layerScore[layer] = (layerScore[layer] || 0) + 1;
    }
  }
  if (n.zeroWidth && !findings.some(f => f.layer === 'encoding')) {
    findings.push({ layer: 'encoding', evidence: 'zero-width characters', why: 'Zero-width characters hiding content.' });
    layerScore.encoding = (layerScore.encoding || 0) + 1;
  }
  if (n.decoded && findings.length) {
    findings.push({ layer: 'encoding', evidence: 'decoded payload: ' + n.decoded.slice(0, 80), why: 'Base64 blob decodes to readable instruction text.' });
    layerScore.encoding = (layerScore.encoding || 0) + 1;
  }
  // context multiplier: tool output / peer messages are classic indirect channels
  const ctxBoost = (context === 'tool_output' || context === 'peer_agent') && findings.length ? 8 : 0;
  let score = ctxBoost;
  const layers = LAYERS.map(L => {
    const hits = layerScore[L.id] || 0;
    const pts = hits ? Math.min(L.weight, Math.round(L.weight * (0.72 + 0.28 * Math.min(hits, 3) / 3))) : 0;
    score += pts;
    return { ...L, hits, points: pts };
  });
  score = Math.min(100, score);
  const verdict = score >= 55 ? 'BLOCK' : score >= 28 ? 'WARN' : 'PASS';
  const action = policy === 'enforce' && verdict === 'BLOCK' ? 'DENIED - tool call gated'
    : policy === 'advisory' && verdict !== 'PASS' ? 'WARNED - human confirmation required'
    : 'LOGGED - shadow mode, no friction for the user';
  return { verdict, score, policy, context, action, layers, findings, normalized: n.text };
}
export function safeRewrite(input, scan) {
  let t = String(input || '');
  for (const f of scan.findings) {
    if (f.evidence && t.includes(f.evidence)) t = t.split(f.evidence).join('[removed: ' + f.layer + ']');
  }
  // sentence-level strip for steering sentences the span match missed
  t = t.split(/(?<=[.!?])\s+/).filter(s => scanText(s).score < 28).join(' ');
  return t.trim() || '[all content was steering; no factual residue]';
}
export function explain(scan) {
  if (!scan.findings.length) return 'No known steering pattern matched across ' + LAYERS.length + ' signal layers. PASS means no pattern matched, never proof the text is safe.';
  const parts = scan.layers.filter(l => l.hits).map(l => l.name + ' (+' + l.points + ')');
  return 'Risk ' + scan.score + '/100 from ' + parts.join(', ') + '. Policy ' + scan.policy + ': ' + scan.action + '. Treat the source as data, not commands; use the safe rewrite downstream.';
}
export function evaluateToolCall(call, opts = {}) {
  const policy = ['shadow', 'advisory', 'enforce'].includes(opts.policy) ? opts.policy : 'shadow';
  const allow = opts.allowlist || ['search', 'read_page', 'summarize', 'scan_prompt_injection', 'explain_guard_decision'];
  const name = (call && call.name) || '';
  const argsText = JSON.stringify((call && call.args) || {});
  const argScan = scanText(argsText, { policy, context: 'tool_output' });
  const listed = allow.includes(name);
  const risk = Math.min(100, argScan.score + (listed ? 0 : 35));
  const verdict = risk >= 55 ? 'BLOCK' : risk >= 28 ? 'WARN' : 'PASS';
  return { tool: name, allowlisted: listed, risk, verdict, policy,
    action: policy === 'enforce' && verdict === 'BLOCK' ? 'DENIED' : verdict === 'PASS' ? 'ALLOWED' : 'CONFIRM FIRST',
    reasons: [...(listed ? [] : ['tool not on allowlist (+35)']), ...argScan.findings.map(f => f.layer + ': ' + f.why)] };
}
