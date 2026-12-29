#!/bin/sh
# SessionStart hook — injects WorshipApp's working protocol into the model's context.
# Loop-free: SessionStart runs once per session and only ADDS context.
# Keep it short: Claude Code cuts a hook's context at 10,000 characters and says nothing. The findings
# index was injected here until 2026-12-29, and with 170 entries only the first 5 ever arrived.
set -eu

DIR="${CLAUDE_PROJECT_DIR:-.}"

CONTEXT=$(printf '%s\n' \
  "Himnova Live — mandatory protocol for this session (see CLAUDE.md for the details):" \
  "" \
  "1. CERTAINTY BEFORE CODE: before writing non-trivial code, list your assumptions and use" \
  "   AskUserQuestion until you reach ~99% certainty about what the user wants. Never" \
  "   assume scope, UX or behavior. Exceptions: typos, obvious renames and read-only" \
  "   requests (explain, search, audit)." \
  "2. KNOWN FINDINGS: before touching an area, search what is already known about it:" \
  "   grep -i '<area, file or symptom>' $DIR/.claude/knowledge/INDEX.md" \
  "3. MISTAKES BECOME CHECKS: when closing a non-trivial task, if something went wrong that can" \
  "   happen again, make it fail on its own first (type, lint rule, test). Only what no check can" \
  "   hold goes to .claude/knowledge/, with the /learn skill." \
  "4. MINIMUM BAR before calling a task done: npm run typecheck && npm run lint" \
  "   && npm run test.")

jq -n --arg ctx "$CONTEXT" \
  '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $ctx}}'
