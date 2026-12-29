# 0156 — How the release builds, signs and checks the Android APK

- Status: accepted
- Date: 2026-12-28
- Steps: Q-11

## Context

Q-11 says that the release workflow builds and signs the APK, that the key is a secret of the release
environment, that a wrong or missing key fails the release, and that the APK carries the notices of
its libraries. It does not say where Gradle and the key meet, how a wrong key is recognised, or how
the notices are made. The key cannot be replaced: another one forces every user to uninstall
([0145](0145-android-app.md)).

## Decision

1. **Only GitHub's own actions run in a job with the key.** One job builds the unsigned release APK
   with no secret. A second one checks its SHA-256 and signs it with `zipalign` and `apksigner` of the
   pinned build-tools (v2 and v3; v1 is for Android before 7). A third one, without the secrets,
   checks the result. The order of the steps does not protect a key: the runner's process holds a
   job's secrets to the job's end, and code of the same job can read them there.
2. **The two secrets belong to the environment `release`**, which the signing job and a first job
   declare. The first one runs no action and tells the others only whether they are set. With the tag rule `v*`, a workflow on a branch cannot read
   them. Repository secrets of the same names work too. The older secrets stay repository secrets.
3. **The certificate's SHA-256 is a line in `docs/release.md`**, beside the public half of the other
   release key, and users check a download against it. A repository variable can be changed without
   a commit, and a wrong change would let a release out that no installed app can take. Without the
   line's value the first job fails.
4. **The sources release waits for the signed APK**, so a wrong keystore or password stops the run
   before anything is published. The release is some minutes longer.
5. **The check after the signing**: the certificate, one signer, v2 and v3, the ID, the version and
   `versionCode` of the release, `minSdk` 29, not debuggable, and the same contents as the unsigned
   APK.
6. **The notices are `assets/THIRD_PARTY_NOTICES`.** Gradle hands
   `scripts/third-party-notices.py --platform android` the artifacts and POMs of the variant's runtime
   classpath. A licence that is not Apache-2.0, BSD-3-Clause or MIT fails the build, as does one
   without a text: the Apache text is taken from a library that ships it, BSD and MIT need the
   library's own file or one committed in the script. R8 is listed too: it writes code of its own
   into the APK. An asset needs no rule against the resource shrinker.
7. **No dependency list for Google** in the signing block (`dependenciesInfo`): it is encrypted for
   Google, so nobody else can read what the APK says, and only Google Play uses it.

## Consequences

- A build of any variant runs `python3` (`python` on Windows) and needs no package of it.
- A new library under another licence, or a BSD or MIT one without a licence file, needs a change in
  the script.
- A library's parent POMs are now resolved, so the checksum file holds them.
- `coreLibraryDesugaring` is not on the runtime classpath: if it is ever turned on, the notices must
  read it too.

## Plan changes

None.
