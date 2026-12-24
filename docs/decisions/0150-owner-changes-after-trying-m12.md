# 0150 — Changes that the owner asked for after trying M12

- Status: accepted
- Date: 2026-12-24
- Steps: C-11, S-2, F-3, F-4, F-14, F-15

## Context

The owner tried the AppImage of M12 and asked for three changes.

1. **Edit makes a second job.** *Edit in the workspace* loaded a queued job's settings, and *Add to
   queue* then added another job. The old one had to be removed by hand (it was in the Help so).
2. **The window reacts slowly during an encode**, seen when switching from Settings to the queue.
3. **The editor's tabs leave the end of their row empty.** They also wrapped to a second row where one
   row could not hold them.

Item 2 was measured on the owner's laptop (4 cores, 8 threads) with WebKitGTK 2.54 on a virtual screen,
and a 1080p x264 encode:

| Opening | No encode | Encode |
|---|---|---|
| Settings | 0.47 s | 0.99 s |
| Queue | 0.16 s | 0.27 s |

- All of it is script: the view builds every part before the first paint.
- **The priority of FFmpeg makes no difference**: 1.04 s with the same priority as the window, 1.05 s with
  `nice` 10. The window's one busy thread gets a core either way; that core is slower while the others
  work. Six of eight threads for FFmpeg changed little too.
- The server is not the cause: 84 ms was its slowest answer during an encode and an install together.
- The queue's turning mark and the slide of its progress bar cost about 15 % of a core while a job runs, but
  the views open no faster without them. A mark that turns in 12 steps costs WebKit as much as a smooth one.

## Decision

1. `QueueService.replace` and `PUT /api/queue/{id}` put a new job with the new settings in the place of a
   waiting, failed, cancelled or interrupted job, and remove the old job and its log. The new job has an id
   of its own, so the events and other clients need no change. Settings with errors change nothing. A
   `start` that named the old job names the new one.
2. The editor remembers which job of the queue it shows, until another source opens. While that job can be
   replaced, the main button is *Update in queue*, also for a file of a group, and its menu has *Add as a
   new job*. A running, paused or done job is not changed: the button is *Add to queue*, as before.
3. Settings shows its sections one after the other, and the queue its jobs after the header, with a paint
   between them (`useStages`). A link to one section shows them all at once, since the page must scroll.
4. The priority and the threads of FFmpeg stay as they are, and so do the queue's animations.
5. The tabs share the row's width. Where they do not fit they stay close together and the row scrolls, on
   every screen; they do not wrap. On a phone nothing changes.

## Consequences

- During an encode, the first answer of Settings comes after 0.14 s instead of 1.0 s, and the queue's after
  0.11 s instead of 0.31 s. The whole Settings page takes longer than before to be complete (1.5 s
  instead of 1.0 s).
- The tabs move when the preview column folds or opens, because the row gets wider or narrower.
- A CLI command that waits for a job sees it leave the queue when the job is updated, as when it is removed.

## Plan changes

- `03-features.md` §Queue: edit.
- `06-web-app.md`: S-2 route table, F-3 (tabs), F-14 (*Update in queue*).
