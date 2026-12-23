# M11 task breakdown: small screens (F-21, F-22, F-23)

Working notes of the lead for the branch `m11-small-screens` (from `main` a01067e7). The spec is
[plan/06-web-app.md](plan/06-web-app.md) §F-21 to §F-23, [plan/03-features.md](plan/03-features.md)
§App layout, §Queue, §Help, and [plan/08-roadmap.md](plan/08-roadmap.md) §M11. The owner's choices
are in [0142](decisions/0142-phone-layout-choices.md), the build choices in
[0143](decisions/0143-m11-small-screens-build.md). If the lead's context is summarised, this file
and [status.md](status.md) are the source of truth.

**Not in this run**: a merge into `main`, a push, a version change, a release (0142 item 7); a PWA,
push notifications, swipe gestures, new features, changes to the Python packages, M12.

## Tasks and waves

At most three agents at once, each in its own worktree, effort `high`.

| Wave | Task | Model | Work |
|------|------|-------|------|
| 0 | lead | – | the breakpoint, shell height and safe areas, bar and More sheet, toasts, the queue's question dialog, the Playwright phone projects and the sideways check |
| 1 | A | opus | F-21: the queue's cards; the question before *Cancel*; `queue.md` |
| 1 | B | opus | F-22: the *Sources* / *Edit* / *Preview* switch, workspace header, tab row, status bar; nothing lost |
| 1 | C | sonnet | F-21, F-22: queue controls, *When done*, job log; Settings, Presets, Activity, first run, login, boot, error screens |
| 2 | D | sonnet | F-22: dialogs, drawers, popovers; Help over the whole screen; the season matrix |
| 2 | E | sonnet | F-22: the content of the eight editor tabs |
| 2 | F | opus | F-23: crop handles, range, split, zoomed frame, programme strip by finger; the shared way to a tooltip's content |
| 3 | G | sonnet | F-23: 44 px targets, hover-only information, no zoom on focus |
| 3 | H | sonnet | tests: flow 3 and the gate at phone size, no sideways scroll at 320, 360, 412, 820 px; the rest of the user docs |
| 4 | R1, R2 | opus | two fresh reviews of the branch, no edits; then the fixes |

## Who owns which files

Paths are relative to `frontend/src/` unless they start with `frontend/`, `docs/` or `.github/`. An
agent edits only what it owns; new files go into its own folders. Anything else goes to the lead in
the report. A `*.test.ts` belongs to the owner of the file it tests.

| Task | Owns | Must not touch |
|------|------|----------------|
| A | `components/queue/{QueueTable,JobStateMark,EncoderFixes}.vue`, new `components/queue/*Card*`, `useJobActions.ts` and its like, `views/QueueView.vue` (its body only), `i18n/messages/en/queue.json`, `docs/user/queue.md`, `frontend/e2e/phone/queue.spec.ts`, the desktop queue specs that *Cancel* changes | `QueueControls.vue`, `WhenDoneSelect.vue`, `JobLog.vue`, `PowerBanner.vue` |
| B | `views/WorkspaceView.vue`, `stores/ui.ts`, `components/shell/{EditorTabs,StatusBar,ValidationSummary,UndoButtons,PreviewPanel}.vue`, `components/shell/focus.ts`, new `components/shell/Workspace*.vue`, the closed trigger of `components/presets/PresetPicker.vue` and `components/range/RangeSelector.vue` (not their popovers), `components/sources/{SourcesPanel,SourceItem}.vue`, `components/batch/{GroupBanner,FileOnlyNote}.vue`, `i18n/messages/en/shell.json`, `frontend/e2e/phone/workspace.spec.ts`, `frontend/e2e/support/{phone,app}.ts`, `frontend/e2e/a11y/steps.ts` | `components/{editor,strip,media}/**`, the dialogs |
| C | `components/queue/{QueueControls,WhenDoneSelect,JobLog,PowerBanner}.vue`, the header of `views/QueueView.vue`, `views/{Settings,Presets,Activity}View.vue`, `components/settings/**`, `components/presets/{PresetDetails,PresetTree,PresetChanges,PresetNaming}.vue`, `components/defaults/**` where Settings and Presets show it (not `DefaultsDialog.vue`), `components/language/LanguageListEditor.vue`, `components/naming/{NamingOptionsEditor,ParsedNamePanel,TemplateField,VariableChips}.vue`, `components/shell/{FirstRun,Login,Boot,BackendError}Screen.vue`, `components/shell/{PrivateQueueBanner,ReconnectOverlay}.vue`, `frontend/e2e/phone/views.spec.ts` | `QueueTable.vue`, `queue.json` (ask A through the lead) |
| D | every `*Dialog.vue`, `components/help/HelpPanel.vue`, `components/matrix/**`, `components/language/LanguagePicker.vue`, `components/presets/{PresetImport,PresetPicker}.vue`, `components/crop/CropCheckGrid.vue`, `components/shell/MenuEntryOffer.vue`, the popovers of `RangeSelector.vue`, `StatusBar.vue`, `ValidationSummary.vue` and `ThemeSwitch.vue`, `components/queue/QueueConfirm.vue`, `components/defaults/**`, `styles/main.css`, `frontend/e2e/phone/dialogs.spec.ts` | the tabs, `components/{media,strip,dimensions}/**` |
| E | `components/editor/tabs/**`, `components/{summary,tracks,video,filters,chapters}/**` (not their dialogs), `components/dimensions/{CropSection,PipelineHeader,SizeSection}.vue`, `components/crop/CropMagnifier.vue`, `components/media/TrackTable.vue`, `components/naming/**`, `components/base/{Field,Section,Card,KeyValue,IssueList}.vue`, `frontend/e2e/phone/tabs.spec.ts` | the dialogs, `CropOverlay.vue`, `styles/**` |
| F | `components/dimensions/CropOverlay.vue`, `components/media/{FrameViewer,ScrollStage,SplitCompare,ZoomSelect}.vue`, `components/crop/CropLoupe.vue`, `components/strip/**`, `components/clip/**`, the gestures of `RangeSelector.vue`, `components/shell/PreviewPanel.vue` with its large preview, `components/base/HelpButton.vue`, new `components/base/` files for the tooltip, `frontend/e2e/phone/touch-picture.spec.ts` | the places that use a tooltip (G) |
| G | `frontend/src/**` (the only task there now), `frontend/e2e/phone/targets.spec.ts` | the rest of `frontend/e2e/**` (H), `docs/user/**` |
| H | `frontend/e2e/**` but `phone/targets.spec.ts`, `docs/user/known-limits.md` and each user page with a sentence that M11 made false | `src/**` |

**The lead's**: `App.vue`, `main.ts`, `router/**`, `components/shell/{NavBar,NavRail,AppearanceChoices,ThemeSwitch,ShellToasts,ConnectionStatus}.vue`,
`components/queue/{QueueConfirm.vue,confirm.ts}`, `composables/usePhoneLayout.ts`, `styles/tokens.css`,
`frontend/playwright.config.ts`, `frontend/package*.json`, `.github/**`, this file, 0142.

**Shared** (the lead resolves conflicts): `docs/status.md` (one sentence in the row of the task's
step), `docs/decisions/0143-…` (one section "Task X": what the task chose and why, only what a later
reader needs), `OWN_SCROLLERS` in `frontend/e2e/support/phone.ts` (one line per box, only for a
table, a row of tabs, or code), the check boxes of the task's step in `06-web-app.md`.

## Contracts

Built in wave 0:

- **Layout.** `usePhoneLayout()` (`composables/usePhoneLayout.ts`) gives a readonly ref; stylesheets
  use `:root[data-layout='phone'] .x` (works in a scoped style). No other `@media (width …)` for the
  phone layout. A test sets it with `setPhoneLayout(true)`, and back after itself. Prefer CSS: a
  component that mounts something else per layout loses the state inside it on a turn.
- **Tokens.** `--rf-safe-top/right/bottom/left` (0 on a desktop); `--rf-touch-target` (44px on a
  touch screen, else 0px: `min-height: max(2rem, var(--rf-touch-target))`). `100dvh`, never `100vh`.
- **The shell.** One window high; the page never scrolls. `.nav-bar` is the last row, in the flow.
  `--shell-nav-bar-height` has its height, `--shell-status-bar-height` the status bar's.
- **The queue's questions.** `useQueueConfirm()` (`components/queue/confirm.ts`): `ask({header,
  message, acceptLabel, rejectLabel, accept})` and `close()`. `QueueView` mounts the one dialog
  (`QueueConfirm.vue`). A uses it for *Cancel* on a job, C keeps *Cancel all* on it.
- **Browser checks.** `expectNoSidewaysScroll(page, where)`, `sidewaysFindings(page)` and
  `isPhone(page)` in `frontend/e2e/support/phone.ts`.

Built by a task, used by the later ones:

- **The Workspace's part (B).** `ui.part: 'sources' | 'edit' | 'preview'` in `stores/ui.ts`, kept in
  every layout and used only in the phone layout. `ui.reveal(path)` goes to `edit`. The switch is
  `.workspace-parts` with a `[data-part="…"]` for each part. All three parts stay mounted; the
  hidden ones cannot be focused or read. `showPart(page, part)` in `frontend/e2e/support/phone.ts`
  does nothing on a desktop, and `showTab` / `openFile` use it, so that one test runs in both.
- **A card (A).** `.queue-cards` in place of the table, `[data-job]` with `[data-state]` on the card,
  `data-action="…"` on its buttons as in the table, `data-action="more"` on the *⋯* button; the
  menu's items have the same `data-action`, and `data-move="up"` / `"down"`.
- **A tooltip's content by touch (F).** Replace `import vTooltip from 'primevue/tooltip'` with
  `import { vTooltip } from '@/components/base/tooltip'`; the template stays as it is (the global
  directive of `setup.ts` is still PrimeVue's). A mouse gets PrimeVue's tooltip as before. A finger:
  1. *Text or an icon*: `<span v-tooltip.top="path">Inter….mkv</span>`. A tap shows it and a screen
     reader speaks it; a second tap, a tap elsewhere, Escape, a scroll or a turn closes it. Where a
     mouse has a `title`, keep that and add the modifier `touch`:
     `<span v-tooltip.top.touch="name" :title="name">`. Text inside a button, link, label or row that
     does something (`role="treeitem"`) opens nothing, the tap is the control's: show the content as
     text there, or put it in the menu.
  2. *A disabled control that says why*: `<Button v-tooltip.top="reason" disabled />`, or on a
     `<span>` around it. A tap on it shows the reason. A screen reader does not hear it there, so
     a reason that matters is better as text (`aria-describedby`).
  3. *An icon button*: `<Button v-tooltip.left="name" :aria-label="name" />`. A tap runs the action
     and leaves no tooltip. Nothing else is needed where the icon is clear (X, undo, ⋯); where it is
     not, show the word beside the icon on a touch screen.

## Done when

The plan's lines, word for word (06):

- **F-21**: "at 360, 412 and 820 px a running, a waiting, a failed and a done job show all of the
  above with no sideways scroll (Playwright), and the F-16 gate passes on the cards."
- **F-22**: "a Playwright project at phone size runs flow 3 and opens every view, tab and dialog that
  the F-16 gate knows; at 320 px (WCAG 1.4.10) no page scrolls sideways."
- **F-23**: "the phone-size project runs with touch input and passes, and the M11 demo works by hand
  on one Android phone (Chrome) and one iPhone (Safari); what could not be checked is listed in Not
  verified."

| Task | Done when |
|------|-----------|
| A | F-21's line without the gate (H runs it). Each action works from a card, live progress included; the focus after a state change and after a removal goes where the table puts it; *Move up* / *Move down* change the order; *Cancel* on a running or paused job asks in the cards and the table, a waiting one is cancelled at once, and a job that ends while the question is open is not cancelled |
| B | The switch as 0142 item 2 says. A test for each of: an edit, the open tab, a scroll position in each part and a running request survive a switch, a turn of the phone and a resize to a desktop width and back. The header takes one or two rows at 360 px; the issues and *Add to queue* are there in every part |
| C | At 320, 360 and 412 px and on its side, each of its screens shows everything with no sideways scroll, light and dark, both densities |
| D | Each dialog, drawer and popover of the app fits at 320 and 360 px and on its side: its title, its content (it scrolls) and its buttons can be reached. Help as 0142 item 5. The matrix scrolls in its own box |
| E | Each of the eight tabs can be read and used at 320 and 360 px; a wide table scrolls in its own box |
| F | F-23's third box: "The crop handles, the range and the before/after split work with a finger, and a drag on them does not scroll the page." Tested with real touch events in Chromium. A tooltip's content opens with a tap |
| G | F-23's first, second and fourth boxes |
| H | F-22's line; the user docs have no sentence that M11 made false |

## Rules for every agent (in each brief)

- First `git merge --ff-only m11-small-screens`. Set up: `uv sync`, `npm ci --prefer-offline` in
  `frontend/`, and `cp -a <main checkout>/testdata/media testdata/`.
- CLAUDE.md applies. Load the `code-comments` skill before writing code, and `user-docs` before a
  page of `docs/user/`. Every visible string goes through vue-i18n.
- The same app: its tokens, components, icons and words; light, dark and both densities. No new
  visual language, component library, route or build. The desktop layout does not change, except the
  question before *Cancel*.
- Build what the task says and nothing more. Reuse what is there.
- A test names a defect that a user would see. Break the code once for each new test: it must fail.
- Check in a headless browser at 360 and 412 px, light and dark, and read the screenshots yourself.
- Only private servers: `scripts/dev-server.py` or the e2e servers, on the task's own ports
  (`REFRAME_E2E_PORT`). Never the owner's data folder. Stop only what you started, by pid.
- One Playwright run or full test run at a time on this machine: put `flock <lock file>` before it.
- Do not weaken a test or the accessibility gate, and add nothing to its known lists. Report it.
- Commits have the step ID as scope and end with the co-author line. Never merge into another
  branch, never push.
- The report: what was checked and how, what was not, each file touched outside the list, each
  problem found outside the owned files.

## This machine: commands

8 threads and 11 GB of RAM, often with little free.

```sh
# The phone project alone (its server only), on another port range
E2E_PROJECTS=phone REFRAME_E2E_PORT=8800 npx playwright test phone/

# WebKit does not start on this host (ICU 74 is missing): it runs in Playwright's own image
docker run -d --rm --name m11-webkit --init --ipc=host --network host --user pwuser \
  --workdir /home/pwuser -e HOME=/home/pwuser mcr.microsoft.com/playwright:v1.66.1-noble \
  bash -c "npx -y playwright@1.66.1 run-server --port 8799 --host 127.0.0.1"
PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:8799/ E2E_PROJECTS=phone-webkit E2E_PHONE_FULL=1 \
  npx playwright test
docker stop m11-webkit
```

The connection setting is for every project of the run, so a WebKit run is a run of its own.

**The desktop baseline**: 161 screenshots of `main` a01067e7 (each view, each editor tab, the
group, Help, the queue with a done, a failed and a waiting job) at 1100, 1280, 1440 and 1920 px,
light and dark, in the lead's scratch folder. Two runs of the same build differ only in Settings at
2600 px height (a live value). Compared after each wave.

## Progress

| Date | What |
|------|------|
| 2026-12-22 | **Wave 0**: the base above. 2609 unit tests. The 161 desktop shots match the baseline (Settings: only its *Last check* times). `phone/` passes in Chromium and in WebKit from the container (6 tests), flow 3 in Chromium. Known until C merges: Activity is wider than a phone |
| 2026-12-22 | **Wave 1 launched**: A (ports 8800–8819), B (8820–8839), C (8840–8859) |
| 2026-12-23 | **C merged**: queue controls, job log, Settings, Presets, Activity, first run, login, boot and error screens. `phone/` 14 passed in Chromium. |
| 2026-12-23 | **A and B merged**, wave 1 done: 2761 unit tests; `phone/` and flow 3, 29 passed in Chromium. The 161 desktop shots match the baseline (Settings: only its *Last check* times) |
| 2026-12-23 | **Wave 2 launched**: D (ports 8860–8879), E (8880–8899), F (8900–8919) |
| 2026-12-23 | The whole Chromium suite on wave 1: 144 passed |
| 2026-12-23 | **E merged**: the eight tabs. `phone/tabs` and `phone/views`, 14 passed |
| 2026-12-23 | **F merged**: touch on the picture, the tooltip. `phone/touch-picture`, `workspace`, `tabs` and flow 3, 29 passed. Desktop shots: the group's programme strip has a time column 2 px narrower (the gap mark now fits its box, as F fixed); Settings only its check times |
| 2026-12-23 | **D merged**, wave 2 done: 2790 unit tests, `phone/` with flow 3: 55 tests, all pass (one more after a fix of its helper). Desktop shots: the same two known differences |
| 2026-12-23 | **Wave 3 launched**: G (ports 8920–8939), H (8940–8959) |
| 2026-12-23 | **H merged**: the gate has 67 screens at phone size, all pass after three fixes (PrimeVue's `Select` had no Tab or arrow keys on Android; a menu's `aria-level`; the diagnostics report out of sight on focus). `phone/widths`: no screen scrolls sideways at 412, 360, 320 and 820 px. 2685 unit and 109 server tests (the counts above are of both). CI runs the phone projects in two parts |
| 2026-12-23 | **G merged**, wave 3 done: 44×44 px targets, 16 px field text and what only a hover showed (`phone/targets`, 6 tests). 2686 unit tests; the gate and `phone/` pass at phone size, the gate in desktop Chromium too. Desktop shots: the same two known differences |
| 2026-12-23 | **Wave 4 launched**: R1 (ports 8960–8979), R2 (8980–8999), report only |
| 2026-12-23 | The full phone set in WebKit: 189 passed, 8 skipped (they need Chromium's touch events), 4 failed: three mistakes of the tests (fixed), and the job's menu that a turn puts off the screen (FX1) |
| 2026-12-23 | **R1 reported**: no blocker, one major (*Back* leaves the app with edits and does not close an overlay), minors about focus, the part and the queue. **FX1 launched** (opus, ports 9000–9019): all of them |
| 2026-12-23 | **R2 reported**: no blocker, three majors (the group banner takes the editor's room, a scroll that starts on a slider changes the setting, the queue's list has 108 px on a phone on its side), minors in layout, text and docs. The desktop with a mouse: no difference from `main` but the known ones. **Launched**: FX2 (sonnet, ports 9020–9039: layout, text, docs), FX3 (opus, ports 9040–9059: the sliders) |
| 2026-12-23 | **FX1 merged**: all ten findings of R1. Android's *Back* closes the topmost overlay, leaving with edits asks first, a job's menu is a sheet on a phone. `phone/back`, `queue`, `shell` and `workspace`: 27 passed; the desktop's queue, status bar and flows 2 and 3: 10 passed |
| 2026-12-23 | **FX3 merged**: a finger that goes up or down from a slider's handle scrolls and changes nothing (`base/sliderTouch.ts`), the recommended band is under its place on the track. A swipe from every other kind of control changes no setting. `phone/touch-sliders` and `targets`, 11 passed; the phone set 214 passed |
| 2026-12-23 | Python: 8572 passed, 14 skipped; one property test went over its 200 ms on the busy machine and passes alone |
| 2026-12-23 | **FX2 merged**: the layout, text and docs findings of R2 (the group banner is one line of name, the whole queue scrolls, the open tab in the middle of its row, a filter's help comes into sight). The phone set 216 passed, every Chromium desktop spec 149 passed, 2700 unit tests. The folder browser keeps its buttons with a 20 px browser font (`phone/layout`) |
| 2026-12-23 | **The end of the run**, on the final code: `E2E_PROJECTS=phone` 222 passed; desktop Chromium 147, Firefox 146, WebKit 147; the full phone set in WebKit 203. Three failed first and pass now: the diagnostics report's scroll in Firefox, the job's menu that a turn closed in WebKit, and a widths test that counted a menu fading out. Unit 2709 (twice; `TracksTab`, `BulkEdit` and `TrackMetadataEditor` go near or over their 5 s when this machine is busy, on `main` as here), server 109, Python 8573, both builds, the hosted docs |
| 2026-12-23 | Desktop shots: 22 of 161 differ from the baseline: the group's programme strip (10, the known 2 px), Settings' check times (2), Help's changed sentences (10) |
| 2026-12-23 | **The demo** at phone size, signed in with a password, with a real x265 encode of a 60 s film |
| 2026-12-23 | **The owner tried it on an Android phone**: nine points, all changed ([0144](decisions/0144-m11-changes-after-the-phone-test.md)): bars within 4 px agree, wrapped choices, the switch level with its label, a filter's help in a panel, *Speed* / *Compression*, folds that move, subtitle upload, frames without a half-loaded picture, the large preview on its side, less room under the bar |
| 2026-12-23 | The changes checked: phone and desktop Firefox 370 passed; desktop Chromium and the phone 364, WebKit (desktop and phone) 151, unit and server 2839, Python 8586, both builds, the hosted docs. What failed first passes alone: time limits on a busy machine, two tests that the changes made wrong (the second help text of the subtitle buttons, WebKit's rounding of the turned preview) |

### Known, for a later task

- *Save outputs in …* corrects the files opened later, not the open one; `deployment.md` says that it corrects the job. So in `main` too.
- In *This file only*, a sideways drag on a slider that the system takes away puts the value back, but leaves an override with that value and an undo step.
- The encoder banner's *Check again* (Video) loses the focus while it checks, as a failed job's did. It is so in `main` too, with a mouse as well: left for after M11.
