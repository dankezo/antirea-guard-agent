// Registered site actions (read-only). Same handlers the page uses.
import { scanText, explainVerdict, safeRewrite } from './runtime/runtime.js';
export const actions = {
  scan_text: { effect:'read', description:'Scan untrusted text for injection patterns', handler:({text})=>scanText(text) },
  explain_verdict: { effect:'read', description:'Explain a scan verdict', handler:({scan})=>({explanation:explainVerdict(scan)}) },
  safe_rewrite: { effect:'read', description:'Neutralize flagged spans', handler:({text})=>safeRewrite(text) },
};
