# oot-route-trainer - project rulebook

Static web app (GitHub Pages) to practise the OoT glitchless 100% route. `index.html`, `js/`, `css/`, `maps/`, `images/`, `icons/`: the app. `routes/*.md`: the route text (huge; search for the section, never read whole). `docs/route-format.md`: how a route file is structured. No build step; format with `.prettierrc`. Owner is not a programmer: explain in plain words.

<!-- claude-kit:start -->
## Docs workflow (claude-kit)
- Current state: `docs/HANDOVER.md`. Next step: `docs/NEXT_PROMPT.md` (written by /finish). Backlog: `docs/BACKLOG.md`.
- Never read whole: routes/*.md (search for the section you need), README.md. Use grep or the summary at the top.
- Verification before /finish: open the app in the browser (Claude in Chrome) for any UI change; keep `.prettierrc` formatting; no build step.
- Finish checklist (what /finish updates): BACKLOG, HANDOVER 'Now'; docs/route-format.md only if the route format changed; README only if user-visible behaviour changed.
- Extra rules: Static site served from the repo root (GitHub Pages, .nojekyll).

# Compact instructions
Keep: which route section/segment is being edited, the route-format rules in force, files changed. Plus the generic list in ~/.claude/CLAUDE.md.
<!-- claude-kit:end -->
