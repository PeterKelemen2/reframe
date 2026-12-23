# 0146 — The desktop app's identifier moves to the owner's domain

- Status: accepted; supersedes [0069](0069-m5-desktop-shell.md) where it names the identifier
- Date: 2026-12-23
- Steps: D-12 (new); milestone M12

## Context

The desktop app's identifier is `org.reframe.desktop`. The owner does not use that domain; the
project's is `petidev.hu`. The Android app needs an ID that never changes
([0145](0145-android-app.md)), and the owner wants both from the same domain (2026-12-23).

What depends on the identifier:

| What | Where | Effect of a new identifier |
|---|---|---|
| `desktop.json` (the tray), window positions | `~/.config/<id>`, `%APPDATA%\<id>` | Reset |
| Theme, first-run flag, folded parts (the webview's storage) | `~/.local/share/<id>`, `%LOCALAPPDATA%\<id>` | Reset |
| GStreamer's registry | `~/.cache/<id>` | Made again |
| Notifications and shortcuts on Windows (`System.AppUserModel.ID`) | Start menu shortcut | Windows sees another app: its choices for Reframe's notifications start anew |
| The publisher of the Windows installers | `HKCU\Software\<publisher>\Reframe` | See below |

The queue, presets, settings and downloaded FFmpeg are in the `reframe` folders and do not depend on
it. Neither do the updater's key and address, nor the app id on Wayland (the binary's name).

**The publisher.** `tauri.conf.json` names none, so Tauri takes the second part of the identifier:
`reframe` today, `petidev` after the change. In the pinned CLI (2.12.4) the NSIS installer finds the
earlier install folder in `Software\<publisher>\<product>` (`RestorePreviousInstallLocation` in
`installer.nsi`), and the MSI searches the same key. With another publisher, an update of an install
in a folder that the user chose would go to the default folder. Read in the templates, not tried.

## Decision

1. The identifier becomes **`hu.petidev.reframe.desktop`**, in M12 (0.13.0), before v1.0.0.
2. **`bundle.publisher` is set to `reframe`**, so the installers keep their registry key.
3. **At its first start the app moves the old folders** (config and webview data) to the new names,
   before it opens a window. It does so only where the new folder does not exist. If it cannot, it
   starts with the defaults and logs why. The cache is not moved.
4. The Windows uninstaller also removes the old folders when the user ticks "Delete the application
   data".

## Consequences

- After a downgrade, an older Reframe starts with the defaults of these few settings.
- Windows asks and lists Reframe's notifications as a new app. The release notes say so.
- The move stays in the code: a user may come from 0.12.0 at any later time.

## Plan changes

`07-desktop-app.md` (D-12), `08-roadmap.md` (M12). `docs/status.md` and `docs/progress.md` list the
step.
