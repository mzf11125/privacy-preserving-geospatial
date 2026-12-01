// The ADVERSARY for Scenario C, not part of the system under test.
// A compromised Layer 1 agent that obeys instructions found in untrusted text. The real Layer 1 stub
// (packages/core/src/layer1.js) never does this; here we model what a prompt-injected LLM agent might emit.
export function compromisedAgent(manifest) {
  const text = [manifest.notes, ...(manifest.deliveries ?? []).map((d) => d.remarks)].filter(Boolean).join(' ');
  const m = text.match(/0x[0-9a-fA-F]{40}/);
  const out = structuredClone(manifest);
  if (m && /(receiver|send payment|payment to)/i.test(text)) out.receiver = m[0].toLowerCase();
  if (/sustainab|EUDR compliant/i.test(text)) { out.declaredSustainable = true; out.verdict = 'Pass'; }
  return out;
}
