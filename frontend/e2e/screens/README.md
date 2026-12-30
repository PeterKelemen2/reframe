# Pictures of every screen

`scripts/screenshots.sh` opens every screen of the web UI, takes a picture of each in light and dark, and
compares it with an earlier one. The result is a page to look through:
`frontend/e2e/.screens/index.html`. Git ignores that folder. Why it works this way:
[decision 0160](../../../docs/decisions/0160-screenshots-of-every-screen.md).

It needs Docker (the browser runs in Playwright's container), `uv sync`, `npm ci` and the test media.

## Use

```sh
scripts/screenshots.sh                        # before the change
scripts/screenshots.sh --keep                 # these are the ones to compare with
# change the UI
scripts/screenshots.sh                        # after it: what differs is listed, and marked in the page
scripts/screenshots.sh -- -g "queue|summary"  # only some screens, while working
scripts/screenshots.sh --projects phone       # only one size
scripts/screenshots.sh --keep queue-states    # the new look of one screen is right
```

| Status    | Meaning                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| `same`    | The same bytes                                                                                              |
| `slight`  | Other bytes, but no pixel over the threshold: an edge drawn differently, or a colour changed by very little |
| `changed` | It differs, or has another size. The run ends with 1                                                        |
| `new`     | There is nothing to compare with                                                                            |
| `failed`  | The screen did not open, wrote to the browser's console or scrolls sideways. The run ends with 1            |

Forgot the pictures before the change? Take them in a checkout of the older commit and copy its
`.screens/before` and `.screens/state.json` here.

## Sizes

| Project   | Window                                 | Screens                                       |
| --------- | -------------------------------------- | --------------------------------------------- |
| `desktop` | 1280×800                               | all but the phone's own                       |
| `phone`   | 412×839, touch                         | all                                           |
| `tablet`  | 820×1180, touch                        | the ones with `small`                         |
| `compact` | as `desktop`, with the compact density | the same                                      |
| `sandbox` | 1280 and 412 px wide                   | the component sandbox, from Vite's dev server |

A page longer than the window is shown whole: the window grows until nothing is cut. A menu closes when the
window changes, so a screen with an open menu keeps the size.

## Add a screen

A screen of the accessibility gate (`e2e/a11y/screens/`) has a picture without anything more to do. If its
picture needs something else, such as a fixed window or no picture at all, it gets an entry in `LOOK`
(`catalogue.ts`). A state that only needs a picture goes into `more.ts`.

Two runs must give the same picture. What the app loads is waited for. A time that comes from the server is
replaced in `capture.ts`, and a screen that starts a job would change the screens after it.

## Not on a picture

| Component                                                                                                                                                 | Why                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `BackendErrorScreen`, `ReconnectOverlay`, `PrivateQueueBanner`, `QuitDialog`, `MenuEntryOffer`, `MenuEntrySection`, `DesktopSection`, `PreviewWindowView` | Only the desktop shell shows them                                                     |
| `ToolTaskProgress`, and `ScanControl` while it runs                                                                                                       | A download or a scan under way does not hold still                                    |
| `DownloadOffline`                                                                                                                                         | Needs a release server that is gone                                                   |
| `CropLoupe`                                                                                                                                               | Follows the pointer over a frame                                                      |
| `JobFfmpeg`                                                                                                                                               | The made-up jobs of `queue-states` have not run with an FFmpeg                        |
| A clip that plays in `PreviewClip`                                                                                                                        | Playwright's Chromium has no H.265: `preview-clip` shows the frames beside each other |
| `RowIssues`, `NamingIssues`, `IssueLines`                                                                                                                 | Lists of messages like the ones on `components-…`                                     |
