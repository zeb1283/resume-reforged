# RESUME REFORGED

Resume as code, expanded upon for a new era of job hunting.

## Overview

Resume Reforged is a next-generation way to improve your job hunt. You maintain one
**source material** YAML containing *everything* you have ever done; to apply for a job you
paste a **job description**, and an LLM (using your own API key) selects and lightly
rephrases bullets **strictly from your source material — never inventing or embellishing** —
to produce a one-page **resume YAML**. You edit that YAML freely (every save is a revision),
then **finalize**, which renders a print-quality one-page **PDF** via Typst.

### The Source Material

A version-controlled central YAML file (`source.yaml`) containing the entirety of your work,
school, and life experience — every accomplishment, every technology used, everything you are
even somewhat familiar with. Sections include:

- Basics (name, contact, links)
- Education History
- Work Experience
- Project Experience
- Skill Keywords
- Extracurriculars/Hobbies

Every bullet carries a stable id so tailored resumes can always be traced back to their
source.

### Role Groups & Applications

Resumes are organized into **role groups** (e.g. "Platform Engineer"), each with a **base
resume**. Pasting a new job description either starts a new group (base tailored from your
source material) or **branches** from an existing group's base resume as the starting point
for tailoring.

### The LLM

Bring your own API key (Anthropic, OpenAI, or Google — configured on the Settings page). The
LLM pulls bullet points from your source material to match the job description and crafts a
one-page resume. Nothing is embellished; everything is drawn directly from your experience,
and every generated bullet is programmatically checked against the source — anything
untraceable is flagged for your review. The result is YAML, so you can edit as much as you
like (fully revision-tracked) before finalizing.

### The Converter

Once your resume is complete, finalize it: Resume Reforged renders the YAML into an
ATS-compliant one-page PDF using Typst (compiled in-process — no external install). If the
content overflows one page, you get a warning instead of a two-page resume. v1 outputs PDF
only.

### Versioning

Every save of any YAML document writes a revision snapshot (stored in SQLite) that you can
view and restore — no git knowledge required. Optionally, power users can enable git sync,
which turns the data directory into a real git repository committed on every save. Git is
never required.

## Getting started

Requirements: **Node.js 22+** and **pnpm 10+**.

```sh
git clone <repo-url> resume-reforged
cd resume-reforged
pnpm install
pnpm dev
```

Open <http://localhost:3000>. On first run the app creates its data directory, then visit
**/settings** to add your API key. Visit **/source** to edit your source material in a YAML
editor with live validation — syntax errors and schema violations are flagged inline as you
type, and invalid documents can't be saved. Every save records a revision; the history
panel lets you view any snapshot and restore it (a restore is itself a new revision, so
history is never lost). Visit **/preview** to see the bundled sample resumes
rendered to PDF (with the one-page overflow warning demonstrated by the oversized sample)
and download the result.

The home page is the **dashboard**: it lists your role groups and the applications inside
each, and is where you create groups and applications. **New application** asks for the
company, job title, and pasted job description, then either starts a new role group or
branches from an existing group — if the group already has a base resume, the new
application starts from a copy of it. Each group page shows its applications and base
resume; each application page shows the stored job description and the current tailored
resume (LLM tailoring itself arrives in a later milestone).

Other commands:

```sh
pnpm test     # run the unit test suite (Vitest)
pnpm lint     # ESLint
pnpm build    # production build
pnpm start    # serve the production build
```

> Note: `better-sqlite3` is a native addon. Its build script is allow-listed in
> `pnpm-workspace.yaml` (`onlyBuiltDependencies`) — required under pnpm 10, which blocks
> postinstall scripts by default.

## Data directory

All of your data lives in `~/.resume-reforged/` by default (override with the
`RESUME_REFORGED_DATA` environment variable). It is created on first run:

```
~/.resume-reforged/
  index.db                      # SQLite index (groups, applications, revisions)
  config.json                   # settings incl. API keys — chmod 600, never leaves machine
  source.yaml                   # the source material
  groups/
    platform-engineer/          # group slug
      base.yaml                 # the group's base resume
      acme-corp-sre/            # application slug
        job.md                  # pasted job description
        resume.yaml             # tailored resume (current working copy)
        final/                  # finalized PDFs: <revision>-<date>.pdf
```

YAML files are the source of truth for resume content; SQLite only indexes them and stores
revision snapshots. API keys are stored server-side in `config.json` with `600` permissions
and are never sent to the browser (the Settings page shows only a masked form).

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js (App Router), TypeScript strict |
| UI | Tailwind CSS + shadcn/ui |
| YAML editing | CodeMirror 6 with live schema validation |
| Validation | Zod |
| DB | SQLite via Drizzle ORM (`better-sqlite3`) |
| LLM | Vercel AI SDK (Anthropic, OpenAI, Google — BYOK) |
| PDF | Typst, compiled in-process |
| Tests | Vitest |

## Status

Early development. Scaffolding (app, database, storage layer, settings/API key management),
the YAML schemas, the Typst rendering pipeline (resume template, `/api/render`, PDF preview
page with one-page enforcement), the source-material editor (live inline validation, saving
with full revision history, view/restore), and role groups & applications (dashboard,
create/branch flow, group and application pages) are complete; LLM tailoring is next. v1
runs locally; PDF is the only output format.
