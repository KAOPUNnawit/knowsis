# Knowsis Skill Pack

The Knowsis pipelines as Agent Skills (SKILL.md), for people who pay for Claude, Gemini or ChatGPT plans. Anthropic and Google do not allow those plans inside other apps (see [ADR 0002](../docs/adr/0002-subscriptions-through-official-routes-only.md)), so the Skill Pack brings Knowsis to the tools where the plans do work.

| Skill | Does |
| --- | --- |
| `knowsis-handout` | Lecture PDF and past papers into a GoodNotes handout |
| `knowsis-peer-tutoring-deck` | Handouts and past papers into student and tutor decks plus PDFs |
| `knowsis-lecture-review` | A timestamped transcript into a topic map, a YouTube description and flags |
| `knowsis-case-presentation` | A case into an interactive presentation with a QR code per slide |
| `knowsis-anki-cards` | Lecture slides into Anki cloze cards |
| `knowsis-spot-trainer` | A gross-lab checklist and an atlas into a spot trainer |
| `knowsis-spot-qa` | A spot-test question file into a question and answer PDF |
| `knowsis-playground` | A person's notes into a study game from one of four templates |

Each skill adds the Knowsis rules (cite everything, an independent second check, a person reviews before publishing) on top of its source prompt in [../prompts](../prompts).

Published for Claude Code, Gemini CLI and other agents at [KAOPUNnawit/knowsis-skills](https://github.com/KAOPUNnawit/knowsis-skills), which syncs these sources with its `scripts/sync.sh` and adds a blind `fact-check` skill.

## Build

```sh
pnpm build:skills
```

This writes one folder per skill to `dist/skills/`, each holding `SKILL.md` and a `references/` folder with its prompt and data (and, for the deck and case skills, a copy of the reference engine), plus a `.zip` of each when the `zip` command exists. Each built `SKILL.md` ends with the repository and commit its prompt came from, read from [../prompts/PROVENANCE.md](../prompts/PROVENANCE.md); the build stops when a skill's prompt has no row there.

## Install

- **Claude Code:** copy a skill folder from `dist/skills/` into `~/.claude/skills/`, then ask for what it does ("make a handout from this lecture").
- **claude.ai (Pro, Max, Team):** upload the skill's `.zip` in the Skills section of claude.ai's settings.
- **Codex, Gemini CLI, Antigravity:** these read the same SKILL.md format; copy the folder into the tool's skills directory (Gemini CLI reads `~/.gemini/skills/`). Folder names differ between versions, so check your tool's documentation.
