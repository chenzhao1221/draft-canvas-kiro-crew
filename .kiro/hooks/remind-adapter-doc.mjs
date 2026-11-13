// Command-only reminder (tasks.md T-01, REQ-18.6). No prompt injection, no tests, no packaging.
// Fires from .kiro/hooks/adapter-doc-sync-reminder.json when a file under
// packages/core/src/adapter/ is saved. It prints one reminder and always exits 0.
const lines = [
  'Draft Canvas: you changed packages/core/src/adapter/.',
  'docs/ADAPTER_INTERFACE.md is the normative description of those types.',
  'Update it in the same change (types, field comments, section 4) and keep both in agreement.',
];
process.stdout.write(`${lines.join('\n')}\n`);
process.exit(0);
