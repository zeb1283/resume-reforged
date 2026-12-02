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

- Basics (name, contact, links, optional clearance and citizenship)
- Summary (raw material the LLM tailors into a 2–3 line summary per job)
- Education History
- Work Experience (each organization holds one or more positions, so promotions and
  role changes render the org once with stacked roles)
- Project Experience (with optional start/end dates)
- Skill Keywords
- Extracurriculars/Hobbies

Every bullet carries a stable id so tailored resumes can always be traced back to their
source. Bullets can also carry two optional fields:

- `priority`: how impressive the bullet is — `1` flagship, `2` solid (the default when
  unset), `3` filler. When tailoring or trimming with AI, bullets within the same position,
  project, or extra are ranked by priority, and the ranking guides which ones the model picks.
  If the job's keywords have been extracted (Coverage tab), a lower-priority bullet can
  overtake a higher one by matching at least two more keywords per priority step.
- `topic`: a lowercase slug naming the accomplishment, shared by bullets that describe the
  same one. AI tailoring and trimming are told to keep at most one bullet per topic within a
  position, project, or extra, and the resume editor warns when two are present (nothing is
  removed for you). Different entries may share a topic, but the model is told to prefer bullets
  that match other parts of the job description. The source editor warns about a topic only one bullet uses, since that's usually a
  typo.

```yaml
bullets:
  - id: k8s-migration-lead
    text: Led migration of 40+ services to Kubernetes
    skills: [Kubernetes]
    priority: 1
    topic: k8s-migration
  - id: k8s-migration-deploys
    text: Cut median deploy time from 45 to 6 minutes by moving services to Kubernetes
    topic: k8s-migration
```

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
view and restore — no git knowledge required. The data directory is plain files, so power
users are free to point it at their own git repository and commit it however they like;
nothing in the app requires git.

## Getting started

Requirements: **Node.js 22+** and **pnpm 10+**.

```sh
git clone <repo-url> resume-reforged
cd resume-reforged
pnpm install
pnpm dev
```

The server binds to loopback (`127.0.0.1`) only and refuses requests whose `Host` isn't a
loopback name, or cross-site writes from other pages; to expose it on your network anyway,
run `pnpm dev -H 0.0.0.0` (at your own risk — there's no authentication; note the request
guard still rejects non-loopback `Host` names).

Open <http://localhost:3000>. On first run the app creates its data directory, then visit
**/settings** to add your API key for any of the three supported providers (Anthropic,
OpenAI, Google) and optionally pick a default model — it's preselected when tailoring, and
you can still choose a different provider/model per generation. Visit **/source** to edit
your source material in a YAML
editor with live validation — syntax errors and schema violations are flagged inline as you
type, and invalid documents can't be saved. Every save records a revision; the history
panel lets you view any snapshot and restore it (a restore is itself a new revision, so
history is never lost).

Both YAML editors (source and resume) know the schema as you type. Autocomplete suggests
the keys that are valid at the cursor's position — start typing a key, or press
**Ctrl+Space** on a blank line — with required keys listed first and keys already present
filtered out. Completing a list key (like `work`) or completing after a `- ` inserts a
snippet of that entry's required fields; **Tab** jumps between the blanks. The suggestions
are derived from the same schemas that validate the document, so they never disagree with
the inline diagnostics. Standard editing niceties are there too: **Ctrl+S** saves (when the
document is valid and has changes), **Ctrl+F** opens find/replace (with replace-all),
**Ctrl+D** selects the next occurrence of the current selection for multi-cursor edits,
**Ctrl+Shift+L** selects all occurrences at once, and **Tab** indents the selection. (Cmd
instead of Ctrl on macOS.) If you try to navigate away — or close the tab — with unsaved
changes, the editor asks for confirmation first.

**Form editing.** Every editor (source, base resume, tailored resume) has a **Form** tab
next to the YAML one — same document, two views. The form is generated from the same
schemas that validate the YAML: collapsible sections in document order, entry cards for
work/education/projects/skills/extras (click a card to expand its fields), and add /
remove / reorder (↑↓) buttons on every list. Bullets get compact rows: the text, its
stable id (source) or `sourceId` (resume) shown as a read-only badge, skill tags, priority
and topic (source), and — on resumes — a live ⚠ flag on any bullet that doesn't trace to your source material.
New source bullets get an id minted automatically from their text. Edits write straight
through to the underlying YAML (comments and key order in hand-edited files survive), so
you can flip between tabs freely — the Form tab just disables itself while the YAML has
errors, and clearing a required field shows the same validation error inline until you
fix it. Save, Ctrl+S, revisions, and the live PDF preview work identically in both views.

**Add accomplishment** (source intake). Did something at work worth remembering? On the
source page, hit **Add accomplishment**: pick which container the bullets belong to — any
work position, project, or extra already in your source — write a plain-text description of
what you did, and pick a provider/model. The LLM drafts resume-style bullets **strictly from
your description** (the same anti-embellishment rule as tailoring, in the other direction:
no invented metrics, tech, or outcomes — if you didn't write it, it won't appear). You then
review the drafts — edit the wording, adjust the skill tags, untick any you don't want. Each
draft also comes with a suggested `priority` and, when it describes an accomplishment your
source already has a `topic` for, that topic; change either before accepting (intake never
makes up new topics). Then **Accept** appends the bullets to the chosen container with fresh stable bullet ids, saved as
a normal source revision (comments and ordering in your hand-edited YAML survive). Intake
works on the *saved* source, so the button expects a clean editor; accepting is blocked
while you have unsaved changes.

The home page is the **dashboard**: it lists your role groups and the applications inside
each, and is where you create groups and applications. **New application** asks for the
company and job title; the job description is optional (paste it now, or add it later on
the application page). It then either starts a new role group or branches from an existing
group, and asks for a starting point: **Tailor with AI** starts empty so the application
page offers **Generate resume** (the group's base resume still guides generation), while
**Edit manually** starts from a copy of the group's base resume when it has one. The choice
defaults to AI when a job description is pasted and to manual when it's empty. Each group
page shows its applications and base resume; each application page shows the stored job
description and the current tailored resume. A **By group / By status** toggle at
the top of the dashboard switches between the group listing and a pipeline board that
buckets every application across all groups by its status.

You don't need an API key to use the tool as a resume store/editor. On a group with no base
resume yet, **Create base from source** seeds one directly from your source material — your
basics, education, and skills are prefilled and the work/projects sections start empty for
you to fill in the editor. New applications created with **Edit manually** then branch from
that base, which you edit by hand and finalize to a PDF — no LLM involved. If an application
has no resume yet (created before its group had a base, or in **Tailor with AI** mode),
**Start from group base** on the application page branches the base into it.

Nothing is frozen after creation. **rename** next to a group's name on the dashboard
changes its display name (the slug — used in URLs and folder names — never changes).
On the application page, **edit** next to the heading fixes the company or job title, and
**Edit job description** below the stored `job.md` lets you paste an updated posting —
it's rewritten in place (no revision history; only YAML documents get revisions).

You can also delete things. **Delete** on an application (dashboard row, group page row, or
the application page itself) removes that application and everything under it — its
`resume.yaml`, `job.md`, finalized PDFs, and resume revisions — leaving the group and its
base resume intact. **Delete group** removes a whole role group and everything in it: all
its applications, the base resume, every base/resume revision, and the on-disk group
directory. Both ask for an inline confirmation first, and there is no undo.

On the application page, pick a provider/model (your Settings default is preselected) and
hit **Generate resume**: the app streams the LLM's progress, then saves the result as the
application's `resume.yaml` with a revision — regenerating just adds another revision, so
nothing is lost. Every generated bullet is checked against your source material; any bullet
that can't be traced to a source bullet id is listed in a review card so you can verify it
yourself. Skill keywords are checked the same way — any that don't appear in your source
material's skills or bullet tags are flagged too. Placement is checked as well: if the model
drops a bullet under the wrong position (say, an associate-role bullet under your
internship), the pipeline moves it back to the position its source id belongs to; a bullet
whose true position isn't on the resume is flagged as misplaced instead. Generation needs an
API key for the chosen provider (added on **/settings**).

Once a resume exists, **Edit with live preview** (on the application page, or on the group
page for the group's base resume) opens the resume editor: the same validating YAML editor
as the source page, side by side with a live PDF preview that re-renders shortly after you
stop typing. Invalid YAML never blanks the preview — the last valid render stays up with a
note — and a resume that overflows one page shows a warning right in the editor. Saves are
revisions, and the History tab offers the same view/restore as the source editor. **Download
PDF** above the preview saves the current render as `<company>-<job title>.pdf`, ready to
attach to an application. Provenance is checked live as you type: any bullet — or skill
keyword — that can't be traced back to your source material gets an inline warning on its
lines (and a count in the status bar), and the same check re-runs on the application page
after every save — so hand-edited bullets and skills stay traceable too. Dates are checked
too: applicant tracking systems parse dates to compute your years of experience, so an entry
whose date format differs from the rest of its section (say `Jan 2023` among `2023-01`s) gets
a warning — pick one format per section (`2023-01` or `Jan 2023`) and stick to it. The
editor also warns on layout limits: more than 4 bullets in one position, a bullet long enough
to wrap to three lines (over 210 characters), or a project description that won't fit on one
line (over 110 characters). Tailoring and AI trim follow the same limits.

**Trim to fit.** When the preview runs over one page, the warning offers two ways back to a
single page. **Auto-fit spacing** is the cheap, no-AI first resort: it tightens the layout a
notch at a time (a single `meta.style.density` knob the renderer applies to every font size
and margins) until the resume fits — no content is touched. **Trim with AI** runs an LLM pass
that shortens and drops the least important bullets to reach one page; it never invents
anything, keeps every kept bullet traceable to your source material, and re-runs the
provenance check. Each is saved as a new revision, so nothing is lost.

**JD keyword coverage.** ATS ranking is driven by how well a resume echoes the job
posting's own vocabulary, so the resume editor has a **Coverage** tab (next to Preview and
History). Hit **Extract keywords** (pick a provider/model, same as tailoring) and one LLM
pass pulls the hard requirements (technologies, tools, methodologies) and soft skills the
posting names — verbatim, never invented — and stores them as `keywords.json` next to
`job.md`. The tab then shows, missing-first, which of those keywords your resume covers and
which it doesn't (e.g. "9/14 hard · 3/5 soft keywords covered"), and — because matching is
recomputed against the live editor text — the counts move as you type, so you can close gaps
and watch them turn green without re-extracting. Matching stays deterministic but isn't
strict-literal: at extraction the LLM also records **match variants** for each keyword —
alternate forms of the same thing (mentorship ↔ mentored, GCP ↔ Google Cloud Platform) — so a
"Mentored two engineers" bullet counts toward the `mentorship` keyword. Degree requirements
work the same way: "bachelor's degree in computer science" is extracted with short forms like
BS / BSc, so a resume that says "B.S. in Computer Science" covers it. Editing the job
description trips a "re-extract to refresh" banner. Coverage is purely informational: it never
blocks tailoring, saving, or finalizing.

If a keyword is missing because you genuinely did it but never wrote it into your source
material, **click the missing chip** to claim it without leaving the editor: quick-add it to a
source skills group, tag an existing source bullet with it, or **describe it** and let the
intake pipeline draft bullets (reviewed and ticked before they land, existing containers only
— the same rules as "Add accomplishment"). The claim is saved to your source as a new
revision. The chip then turns **dashed with a →**: it's in your source but still missing from the
*resume* — coverage reflects the resume, and claiming only makes the keyword available (and
source-vouched) to draw from. Keywords that were already somewhere in your source (bullet
text, tags, skills, education) show dashed from the start; for those the fix is simply
adding them to the resume, and there's nothing to claim.

When the resume is ready, hit **Finalize to PDF** on the application page: the current
content is locked to a revision and rendered into the application's `final/` folder as
`<revision>-<date>.pdf`, listed on the page for opening/downloading, and a **draft**
application is marked **finalized** (a later status like applied or interviewing is left
alone). A resume that overflows one page still finalizes, but with a clear
warning so you can trim and finalize again (each finalize is tied to its revision). Next to
it, **Update group base from this resume** promotes the application's resume to be the
group's base — the starting point for the group's next application — with the previous base
kept in the base's revision history.

**Tracking applications.** Every application carries a status through the pipeline
`draft → finalized → applied → interviewing → offer → rejected`. Finalizing a draft sets it
to **finalized** automatically; you advance the rest yourself from the status dropdown — either
in the header of the application page or inline on the dashboard's **By status** board, which
re-buckets the application as soon as you change it. Status is saved immediately and shown as
a colored badge wherever applications are listed.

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
        keywords.json           # extracted JD keywords (Coverage tab)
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

The local v1 is feature-complete end to end: maintain your source material, create role
groups and applications (start a new group or branch from an existing base), tailor a resume
from your source material with the provider/model of your choice (anti-embellishment pipeline
with provenance checking and streaming generation), edit any document in a validating YAML
editor (or an equivalent structured form) with live PDF preview and full revision history
(view/restore), finalize to a revision-locked one-page PDF or promote a resume to the
group's base, fit an overflowing resume back to one page (no-AI auto-fit or an LLM trim
pass), and track each application's status through a pipeline with a by-status dashboard
board. Source intake turns a free-text "what did you do?" into reviewed, provenance-ready
source bullets. Everything runs locally with the "Forge" dark UI, and PDF is the only
output format.

The one deferred item is optional in-app **git sync** (auto-committing the data directory on
every save) — until then, the data dir is plain files you can version-control yourself. App-
level revision history works regardless and never requires git.
