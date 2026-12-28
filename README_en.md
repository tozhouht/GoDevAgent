# GoDevAgent

[![ci](https://github.com/tozhouht/GoDevAgent/actions/workflows/ci.yml/badge.svg)](https://github.com/tozhouht/GoDevAgent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/godevagent.svg)](https://www.npmjs.com/package/godevagent)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A full-lifecycle software development team of AI agents — requirements → prototype → architecture → design → code → test → release.**

Nine composable Markdown skills plus a shortcut entry point that turn any coding agent into a self-driving delivery team: it runs the entire pipeline start to finish, stops for your final acceptance, and fixes itself in a loop if you reject it. Three more interruptions happen only when necessary — model quota runs out (it freezes the breakpoint and asks you to pause or continue), a loop exceeds its limit and cannot proceed automatically (it escalates with directional options), or a task you claimed yourself blocks the rest (it waits for you).

**Works on both new and existing projects.** Hand it a change request inside an existing codebase and it first surveys the current state — reading the real code, running the existing test suite to capture a baseline — then runs an incremental pipeline to the end without interrupting you.

> 中文说明见 [README.md](README.md)

---

## Why it exists

Most agent workflows stall at every step: "shall I proceed?", "please confirm the requirements". GoDevAgent removes those interruptions. Human review happens **once, at the end** — the rest is automated, gated by machine-checkable quality checklists instead of human approval.

Six design decisions make that safe:

1. **Quality gates, not human gates** — four automated checkpoints (Q1–Q4) verify each stage against explicit checklists and self-correct before moving on.
2. **Single acceptance point** — you review once: acceptance matrix, auto-decided assumptions and decisions, known issues. Approve, or send back defects.
3. **Bounded loops** — self-check ≤2 rounds, test-rejection ≤3 rounds, rework iterations ≤3 rounds. Never an infinite retry; on overflow it escalates with directional options and stops.
4. **Interrupt only when necessary** — four legitimate pause points: final acceptance, quota exhaustion (resource), escalation (cannot proceed automatically), and waiting on a task you claimed yourself. Everything else is automatic.
5. **Conservative tech selection** — when you don't specify a language/framework, it decides automatically along `existing stack → scene default mature anchor → mainstream alternative meeting hard maturity gates`, choosing only stable, proven, best-fit mainstream options and **never chasing novelty**. Every choice records maturity evidence (version / release date / backing / ecosystem) and can be overturned at acceptance.
6. **Code stays visible in place** — all code is written directly in your project directory, **never isolated into a git worktree** (which is easy to lose track of). If git is available and the directory isn't a repo yet, it runs `git init` automatically; without git, it simply skips without blocking.

## Pipeline

```
requirements →[Q1]→ prototype → architecture →[Q2]→ detailed design (task breakdown)
  → implementation (TDD + two-stage review per task) → testing →[Q4]
  → release package → ★FINAL ACCEPTANCE → pass: ship / reject: rework loop (≤3)
```

**Existing projects (change mode)** get one extra stage up front:

```
★Stage 0 baseline survey (read-only: understand the code + run existing tests for a baseline)
  → incremental PRD → changed pages only → incremental architecture (keep the stack + impact
    analysis + compatibility) → tasks (change type + regression scope)
  → implementation (baseline regression per task) → testing (regression + incremental) → ★acceptance
```

Only ★ requires you. Three more pauses trigger only when necessary:

| Pause | Trigger | What you do |
|-------|---------|-------------|
| Quota exhaustion | Model credits run out | Reply `pause` / `continue` (optionally downgrade / abort); the breakpoint is preserved |
| Escalation | A loop hit its limit or it cannot proceed | Pick a direction (2–3 options with trade-offs are listed for you) |
| Waiting on human task | A task you claimed blocks downstream work | Finish it and reply `T-xx done`; the agent verifies before resuming |

## Two modes

Detected automatically at startup, recorded in `docs/00-pipeline.md`, never switched mid-run:

| | Greenfield | Change mode |
|---|---|---|
| For | Brand-new projects | Changing an existing project |
| Stage 0 | none | **baseline survey** → `docs/00-baseline.md` |
| Requirements | full PRD | incremental PRD (incl. "existing features explicitly untouched") |
| Prototype | all pages | changed pages only, existing visual style kept |
| Architecture | tech selection decided automatically | **keeps the existing stack**, adds impact analysis / compatibility / migrations |
| Implementation | TDD | TDD + baseline regression per task, commits only its own changes |
| Testing | full suite | regression + incremental |
| Pause points | four | **the same four, no extras** |

**The one discipline that matters most in change mode**: run the existing test suite first and keep that baseline snapshot. After that, *baseline passed → now fails = regression = Blocker, must fix*. Tests that already failed before your change are not your defects — they are listed separately in the final report rather than silently swallowed. Breaking changes (removing or altering public interfaces, changing response shapes) must be recorded as a decision, ship with a migration path, and be declared at the top of the final report.

## The nine agents + shortcut

| Skill | Role | Key output |
|-------|------|------------|
| `00-orchestrator` | Pipeline controller: detects the mode, schedules stages, enforces gates, drives rework loops | `docs/00-pipeline.md` |
| `01-requirements` | Intent clarification, assumptions made explicit; in change mode runs the baseline survey first | `docs/01-prd.md` (+ `docs/00-baseline.md`) |
| `02-prototype` | Multi-page clickable HTML prototype, zero dependencies | `docs/02-prototype/` |
| `03-architecture` | Conservative, mature-by-default tech selection + maturity evidence, contracts | `docs/03-architecture.md` |
| `04-detail-design` | 2–5 minute tasks with exact file paths and verification steps | `docs/04-tasks.md` |
| `05-developer` | Mandatory TDD (RED-GREEN-REFACTOR), two-stage review per task | code + `docs/05-impl-log.md` |
| `06-tester` | Layered tests, acceptance-coverage matrix, auto-rejection | `docs/06-test-report.md` |
| `07-release` | Verification before completion, final acceptance report | `docs/07-release.md` |
| `08-notifier` | Push stage events to the project owner (Feishu/DingTalk/WeCom webhooks) | optional |
| `09-shortcut` | Shortcut entry: translates `/godev` commands into orchestrator dispatches | none (translation layer) |

## Installation

### Option 1: run with npx (recommended, nothing to install)

> Requires Node.js ≥ 18. Runs on demand without a permanent install:

```bash
npx godevagent              # detect agent tools and install
npx godevagent --dry-run    # preview only, no changes
npx godevagent list         # show detection and install status
```

### Option 2: install via npm

```bash
npm install -g godevagent   # global install
godevagent                  # then run directly (no npx prefix)
godevagent --dry-run
godevagent list
```

Or add it as a dev dependency of a project:

```bash
npm install -D godevagent
npx godevagent --dry-run
```

Upgrade later with `npm update -g godevagent`.

### Option 3: straight from the GitHub repo (bypasses npm)

```bash
npx github:tozhouht/GoDevAgent --dry-run
```

### What the installer does

It detects the agent tools already on your machine (Claude Code, WorkBuddy, Codex, OpenCode, Gemini CLI, Cursor) and installs the nine role skills plus the shortcut entry following each tool's own conventions; the skill pack is also copied to a stable location at `~/.godevagent/skills` so tool references stay valid.

**Safety**: existing `AGENTS.md` / `GEMINI.md` files are maintained via marker blocks — **content outside the block is never touched**; before replacing an existing skill directory the old content is backed up to `<dir>.bak`; reruns are idempotent.

### Alternative routes

**Repo script** (on Windows use Git Bash):

```bash
cd sd-agent-team
bash adapters/install.sh --dry-run   # preview: which agent tools are detected
bash adapters/install.sh             # install into every detected tool
```

Detects Claude Code, WorkBuddy, Codex, OpenCode, Gemini CLI, Cursor. For anything else:

```bash
bash adapters/install.sh --skills-to <dir>      # tool with a skills directory
bash adapters/install.sh --agents-to <file>     # tool that reads AGENTS.md
bash adapters/install.sh --prompt-to <dir>      # prompt-only harness / API
```

**Manual**

| Tool | What to copy | Where |
|------|--------------|-------|
| Claude Code / WorkBuddy | the nine numbered folders + `09-shortcut` | `~/.claude/skills/` or `~/.workbuddy/skills/` |
| Codex / OpenCode | `adapters/AGENTS.md` | `~/.codex/AGENTS.md` (append) |
| Cursor | `adapters/AGENTS.md` | `<project>/.cursor/rules/sd-agent-team.mdc` |
| ZCode / other | register in `adapters/tools.local` | see `tools.local.example` |
| DeepSeek Harness / raw API | `adapters/COMBINED-PROMPT.md` | as the system prompt |

Regenerate the combined prompt after editing any skill: `bash adapters/build-combined.sh`.

## Usage

**Recommended: `/godev` short commands** (available once `09-shortcut` is installed — one line to start, no long phrasing to memorize):

```
/godev <one-line requirement>     # new project, full pipeline
/godev-change <what to change>    # existing project: survey first, then incremental
/godev-resume                     # resume after an interruption (quota / new session / new tool)
/godev-status                     # read-only status, does not advance
/godev-stop                       # terminate this run
```

To run a single stage only (manual mode, stops when done, no auto-advance): `/godev-req`, `/godev-proto`, `/godev-arch`, `/godev-task`, `/godev-code`, `/godev-test`, `/godev-release`.

**Equivalent full commands** (use directly if the shortcut is not installed):

```
Use sd-orchestrator to start a new project: <one-line requirement>
Use sd-orchestrator to change this project: <what to change>
Read docs/00-pipeline.md and continue from the current stage.
```

Then it runs to the end and hands you one acceptance report. Reply `approve` to ship, or `reject: <defects>` and it enters the rework loop on its own.

Resume an interrupted run in a different session or a different tool:

```
Read docs/00-pipeline.md and continue from the current stage.
```

That works because **state lives in files, not in the agent's memory** — `docs/` is the source of truth, so pipelines can even be handed off between tools (Claude Code codes, Codex reviews).

## Methodology

Prompt structure and engineering discipline follow the [superpowers](https://github.com/obra/superpowers) agentic-skills methodology: brainstorming, writing-plans, test-driven development, subagent-driven development with two-stage review, systematic debugging, and verification before completion.

Core principle: **mandatory workflows, not suggestions.**

## Repository layout

```
README.md                Chinese overview (default)
README_en.md             this file (English)
README.txt               Chinese plain-text version
LICENSE                  MIT
package.json             npm package config (`npx godevagent`)
bin/cli.mjs              CLI installer (Node, cross-platform, no bash required)
bin/lib/combined.mjs     combined-prompt builder (shared by CLI and validator, single implementation)
scripts/validate-skills.mjs   skill pack validation (run by CI on every push)
PUBLISHING.md            npm release guide
sd-agent-team/
  README.md              detailed documentation
  00-orchestrator … 09-shortcut/    role definitions (SKILL.md each, incl. /godev shortcut)
  templates/               handoff templates (baseline, PRD, architecture, tasks, tests, defects, notify)
  adapters/                cross-tool layer (AGENTS.md, install.sh, build-combined.sh, COMBINED-PROMPT.md)
```

## License

MIT — see [LICENSE](LICENSE).
