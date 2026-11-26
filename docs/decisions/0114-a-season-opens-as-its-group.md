# 0114 — A season opens as its group, and a scope change keeps every edit

- Status: accepted
- Date: 2026-11-26
- Steps: F-3, F-5, F-13

## Context

[0066](0066-m7-batch-season.md) made *Edit group* a mode that the user enters, and kept each
group's state in the page. [0111](0111-the-season-is-the-primary-queue-action.md) made the
season the status bar's primary add, and said that queueing a group makes it the edited group.
PRODUCT.md, principle 3: "One episode, the whole season. Batch work is the normal case."

A design review of the Workspace (2026-11-26, the season folder
`Anime.Show.S01.BluRay.x264-GRP`) found:

- A season folder opened on E01 as one job (the slim "In group" banner), not as the group.
- With E01 open on its own, Video → Rate control set to *Average bitrate* (the header showed
  *Modified*), *Edit group* switched to the group at once. The editor showed *Constant quality
  RF 22* again and the *Modified* chip was gone. `Ctrl+Z` and *Close group* did not bring the
  edit back: `editGroup` closed the job and its undo history.
- *Queue without them* in the status bar's question did the same: queueing made the group the
  edited one, and the editor dropped E01's edit from the screen.
- Undo and redo were keys only (`Ctrl+Z`, `Ctrl+Y`); nothing on the screen offered them.

## Decision

1. **A season opens in group editing.** When an opened folder gives two or more files that
   make one group (a season folder) and no source was active, the editor edits that group,
   showing its representative, with *Edits go to: Group*. *This file only (E01)* is the
   exception the user chooses. Files opened one by one, or a folder whose files make no group,
   open the first file as one job as before. (A path that gave no source of its own path is a
   folder: the client knows no more than that.)
2. **A scope change never drops an edit silently.** The edits are those the shown file got
   since its scope was entered: a job's edits since it was opened, the template's changes in
   scope *Group*, the file's override changes in scope *This file only* (a range is always
   the file's, so it does not count). When the shown file has such edits, *Edit group* (from
   a member open as one job), a change of *Edits go to*, and *Close group* ask first, in a
   small dialog: *Apply to the group*, *Keep for E01 only*, *Discard*, or *Cancel* (`Esc`),
   which changes nothing.
   - *Apply to the group*: the edits go into the template (a derive of the sections they touch,
     as *Apply to group…* does). A per-file value (the range, the output name) stays the file's
     own. Scope *Group*'s edits are in the template already.
   - *Keep for E01 only*: the edits become the file's override, as an edit of scope *This file
     only* would make them, with the override dots, *Reset to group* and *Apply to whole
     group*. Scope *This file only*'s edits are there already. An override cannot add or remove
     an output track, so this choice is disabled, with the reason, for such edits.
   - *Discard*: the edits are dropped; the undo step below brings them back.

   *Edit group* from a member open alone shows that member, so the question and the editor
   name the same file.
3. ***Close group* shows the file as the group gives it.** The job that opens is the shown
   file's resolved job, with its override and the group's preset, not a new draft from the
   preset. So nothing the group holds for that file disappears from the screen.
4. **A scope change is one undo step.** *Edit group*, *Close group* and a change of *Edits go
   to* each record a step that restores the view before it: the job or the group, its scope,
   its shown file, the document as it was before the answer, and that view's own undo history.
   `Ctrl+Z` after *Edit group* gives back the job with its edits; `Ctrl+Y` goes to the group
   again. A history starts at its scope change: the steps of the view it left are reached by
   undoing the change.
5. **Queueing a group does not change what the editor shows.** *Add 12 episodes to queue* (and
   *Queue without them*, and the context menu's *Add group to queue*) resolves a group that is
   not the edited one from its kept state (or a template from the editor's preset) without
   editing it. The crop detection band with its *Cancel* shows above the tabs in any case. Only
   *Open the matrix*, after files with errors, edits the group, through the question in (2).
   This replaces 0111 item 5's "Queueing a group still makes it the edited group".
6. **Undo and redo are on the screen.** Two icon buttons in the workspace header, before the
   preset picker; their tooltips name `Ctrl+Z` and `Ctrl+Y`, and they are disabled when there is
   nothing to undo or redo.

## Consequences

- The season is the default unit of work from the moment it is opened; the slim "In group"
  line is the exception (after *Close group*, or a member opened while its group is not edited).
- The status bar's *changes* question compares the open job with the job that was opened
  (`editor.jobChanged`), not "there is something to undo": a scope change is an undo step but
  no edit of the job.
- A crop that the server detects for the open job (`editor.amend`) is no edit of the job.
- A scope change with edits costs one or two `batch/resolve` requests before the question, and
  *Apply to the group* one `batch/derive`.
- An undo past a scope change shows a view kept in the page. When its source was closed since,
  the undo history is cleared instead.
- Not built: listing the edits in the question. It names the file and where the edits went.

## Plan changes

- `03-features.md` §App layout: the season opens as its group; the undo and redo buttons.
- `04-batch-mode.md` §Three ways to edit: *Edit group* is where a season opens; the question on
  a scope change.
- `06-web-app.md` §F-13: the season opens in group editing; scope changes ask and are undo
  steps; queueing keeps the editor's view.
