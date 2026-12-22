# 0133 — The Tauri CLI stays at 2.12 until its media plugin can be left out

- Status: accepted
- Date: 2026-12-22
- Steps: D-7, Q-5

## Context

The first release run of `v0.11.0` stopped in the Linux packages job:

```text
appimage-libs: no single package owns these AppImage files:
  usr/lib/gstreamer-1.0/libgsttauriasset.so (…)
```

Tauri CLI 2.13 (bundler 2.11) puts this GStreamer plugin into every Linux package: the AppImage,
the `.deb` and the `.rpm`. It plays media over `asset://`. The bundler carries it as a prebuilt
binary (`gst-plugin/README.md` in the `tauri-bundler` crate: tauri-gstreamer-plugin 0.0.2), and has
no option to leave it out. CLI 2.12 (bundler 2.10) does not have it.

Reframe does not use it. The app looks for the plugin only with Tauri's Cargo feature
`protocol-asset` (`tauri` 2.13.0, `src/app.rs`), which Reframe does not enable; its video comes from
the local server over HTTP. To ship the plugin, the notices and the sources release would have to
cover it and every library linked into it ([0073](0073-gpl-corresponding-source-per-tool-pin.md)).

## Decision

`@tauri-apps/cli` in `desktop/package.json` stays at 2.12.4, the version that built 0.9.0 and
0.10.0. The Rust crates and the JavaScript packages in the app stay at 2.13: the CLI only builds
and bundles.

## Consequences

- An update of the CLI to 2.13 or later needs one of: a bundler option to leave the plugin out, or
  the plugin in the notices and the sources release. Check it with
  `desktop/packaging/linux/build.sh` and `REFRAME_APPIMAGE_LIBS`, as the release does.
- CI does not build the Linux packages, so only a release run or that script finds such a file.

## Plan changes

None: the plan names Tauri 2, not a CLI version.
