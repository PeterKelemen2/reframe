# 0148 — What an update to the new identifier needs from the installers

- Status: accepted
- Date: 2026-12-23
- Steps: D-12

## Context

[0146](0146-desktop-identifier.md) moves the desktop app to `hu.petidev.reframe.desktop`. Read in
the templates of the pinned Tauri CLI (2.12.4):

- **NSIS keeps a shortcut's application id.** `CreateOrUpdateStartMenuShortcut` and
  `CreateOrUpdateDesktopShortcut` in `installer.nsi` return early for a shortcut that targets the
  installed program, before `SetLnkAppUserModelId`. After an update, the shortcuts of 0.12.0
  would still carry `org.reframe.desktop`, while the app sends its notifications under the new id.
  Windows shows a desktop app's notification only under the id of an installed shortcut.
- **NSIS "Delete the application data"** removes `%APPDATA%\<identifier>` and
  `%LOCALAPPDATA%\<identifier>` of the current identifier only.
- **The MSI** has no such choice (`main.wxs`). It makes its shortcuts again at an upgrade, with
  the new id.
- **MSI upgrade code** comes from the product name, not from the identifier.

## Decision

1. `windows/hooks.nsh` sets the application id on the start menu and desktop shortcuts that
   target the installed program, after every NSIS install.
2. The hook removes the two `org.reframe.desktop` folders at "Delete the application data". The
   MSI gets nothing.

## Consequences

- To check on Windows: after an update the start menu shortcut has the new id, and a
  notification shows.
- A shortcut that the user pinned to the taskbar is a copy that the installer does not change.

## Plan changes

None.
