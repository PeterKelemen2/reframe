# 0133 — Help inside the app, and the same pages hosted

- Status: accepted
- Date: 2026-12-22
- Steps: F-24, D-11, Q-8, Q-9

## Context

The release checklist of M10 asks for user docs (quick start, presets, batch mode, keyboard
shortcuts, getting FFmpeg). The plan names the folder, `docs/user/`, but not where a user reads
the pages. One page exists, `ffmpeg.md`; only the README links to it, and the app has no help.

The owner wants (2026-12-22): Markdown files, shown in a help section of the desktop app and the
web UI, that works offline and can be searched; and later the same pages on the web, for readers
who do not have the app running. The owner's domain `reframe.petidev.hu` points to this
repository's GitHub Pages (domain verified, certificate issued, Pages source "GitHub Actions").

What we checked (2026-12-22, `ffmpeg.md` and a test page, in a scratch folder):

| Question | Result |
|---|---|
| Does VitePress build the pages as they are? | Yes, 1.6.4 and 2.0.0-alpha.21, with `base: '/docs/'` |
| `npm audit` | VitePress 1.6.4: 1 critical, 2 moderate (its Vite 5), no fix available; our audit job fails on that. 2.0.0-alpha.21 (Vite 8): none. Astro Starlight: 6 moderate |
| A link to a page outside the folder (`../deployment.md#gpu`) | The build fails |
| A link to a heading that does not exist | **Not found** by either version: the build passes |
| Heading anchors | Not GitHub's when a heading has punctuation: `2 passes & C++/CLI: what's new?` is `_2-passes-c-cli-what-s-new`, on GitHub `2-passes--ccli-whats-new` |
| `{{ 1 + 1 }}` in a page | Runs as a Vue expression: the page shows `2` |

The app's Content Security Policy allows no `eval` and no foreign origin, on the web and on the
desktop. The desktop app's `open_external` opens preview clips only and refuses any other link.
The `github-pages` environment lets only the branch `main` deploy, and the release workflow runs
on a `v*` tag.

## Decision

1. **One source: `docs/user/*.md`.** The app, the hosted site and GitHub show the same files.
   They use what all three render: CommonMark, tables, relative links to `.md` files, images in
   `docs/user/images/`. No raw HTML, no `{{ }}`, no generator-only syntax.
2. **The pages are part of the app.** The frontend build turns them into HTML and the text for the
   search. Nothing is fetched while the app runs, so the help works offline and always describes
   the installed version. The build uses `markdown-it` with raw HTML off; the search is MiniSearch
   (MIT, no dependencies), in the browser.
3. **The help is a panel from the right**, over the open view, which stays as it was. It is 70 to
   80 % of the window's width: 80 % in a small window, 70 % in a large one. Below 768 px it takes
   the full width (the owner's limits are for desktop windows; 80 % of a phone is too narrow for a
   page list or a table).
4. **Anchors follow GitHub's rule everywhere**, and our own check finds dead links, dead anchors
   and missing images, since VitePress does not find dead anchors.
5. **External links** in a help page open in the system's browser. The desktop shell accepts
   `https` links to a short list of hosts, no others.
6. **`docs/deployment.md` moves to `docs/user/deployment.md`.** It is a page for users, `ffmpeg.md`
   links to it, and a link out of the folder works neither in the app nor on the site.
7. **Hosted at `https://reframe.petidev.hu/docs/`** with VitePress on GitHub Pages, published by
   each release, so the site describes the latest release. `https://reframe.petidev.hu/` redirects
   to it until there is a landing page. One version only. VitePress 2, stable if it is out when
   Q-9 starts, else a pinned pre-release: it only builds static files and is in no artefact.
   GitHub's Wiki is not used: it is a repository of its own, so the pages would exist twice.
8. **Order:** a milestone **M10b — Help and docs**, before M11: F-24 and D-11, then Q-8, then Q-9.
   0.12.0 is still M11's release ([0132](0132-small-screens-in-m11.md)) and contains M10b too,
   unless the owner releases M10b on its own first.

## Consequences

- A step that changes what a help page describes must update the page in the same commit. Q-8 adds
  this rule to `CLAUDE.md`.
- The frontend build reads a folder outside `frontend/`: the Docker build has to copy `docs/user/`.
- The help is English only, like the app. A second language needs a folder per language.
- The hosted site has no pages for older releases; their help is in the app itself.
- A correction of a page reaches the site with the next release. The owner can publish `main` by
  hand when it describes nothing unreleased.
- The owner has to allow `v*` tags to deploy to the `github-pages` environment before Q-9's first
  release, or the deployment is refused.
- If the Pages site is ever turned off, remove the `reframe` CNAME record too: GitHub warns that
  a domain that points to a disabled site can be taken over.

## Plan changes

`08-roadmap.md` (M10b, the graph, the release checklist), `06-web-app.md` (F-24, a line in F-22,
the structure), `07-desktop-app.md` (D-11), `09-quality-and-release.md` (Q-8, Q-9),
`03-features.md` (Help), `02-architecture.md` (the repository layout). `docs/status.md` and
`docs/progress.md` list the new steps.
