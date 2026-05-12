# Skill Manager

A local web UI to browse and archive [Claude Code](https://claude.ai/code) skills installed on your machine.

## What it does

- Lists all active skills from `~/.claude/skills/` (local) and `~/Downloads/presales-interns/skills/` (presales)
- Live search + source tabs (All / Local / Presales)
- Archive a skill → moves its folder to `_archived/`, hiding it from Claude Code's session-start context
- Restore brings it back

## Usage

```bash
node ~/.claude/skill-manager/server.js
```

Open `http://localhost:3456`.

No dependencies — Node.js built-ins only (`http`, `fs`, `path`, `url`, `os`).

## Archive mechanism

Archiving moves a skill folder into an `_archived/` subdirectory at the same level:

- Local: `~/.claude/skills/foo/` → `~/.claude/skills/_archived/foo/`
- Presales: `…/skills/se/okta-discovery/` → `…/skills/se/_archived/okta-discovery/`

Claude Code's session-start hook skips `_archived/` directories, so archived skills stop appearing in the context window. Fully reversible.
