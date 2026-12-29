"""The decisions of the release workflow (``.github/workflows/release.yml``), one subcommand per
step: the checks before a release, the sources release, the check of the signed Android APK, the
notes, the signed ``SHA256SUMS`` and the publication of a GitHub release.

GitHub is reached only through ``gh``; any ``gh`` failure stops the step, so an API error is never
read as "no release". A release is published only after every asset is up with the local bytes,
and a draft found under its tag is an interrupted run's: the workflow runs one release at a time.
A failure prints ``::error::`` and exits 1; step outputs go to ``$GITHUB_OUTPUT``.
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
RELEASE_DOC = REPO_ROOT / "docs" / "release.md"
SUMS = "SHA256SUMS"
SIGNATURE = "SHA256SUMS.asc"
MANIFEST = "manifest.json"
#: The licence files of the sources release's archives (sources-fetch.py writes it).
TEXTS = "licence-texts.json"

# ASCII digits only, no leading zeros: the spelling PEP 440 and SemVer share.
_FINAL_VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
# WiX refuses a larger ProductVersion, so the MSI would fail after every other build had run.
_MSI_LIMITS = (255, 255, 65535)
_SUMS_LINE = re.compile(r"([0-9a-f]{64}) [ *](\S+)")
# docs/release.md's line with the public half of the Android signing key.
_CERTIFICATE_LINE = re.compile(r"^Android signing certificate, SHA-256:(.*)$", re.MULTILINE)
ANDROID_ID = "hu.petidev.reframe.android"
ANDROID_MIN_SDK = 29
ANDROID_MIN_VERSION = "10"
ANDROID_NOTICES = "assets/THIRD_PARTY_NOTICES"
_PUBLIC_KEY = re.compile(
    r"^-----BEGIN PGP PUBLIC KEY BLOCK-----$.*?^-----END PGP PUBLIC KEY BLOCK-----$",
    re.DOTALL | re.MULTILINE,
)

REQUIRED_SECRETS = (
    "TAURI_SIGNING_PRIVATE_KEY",
    "RELEASE_GPG_PRIVATE_KEY",
    "ANDROID_KEYSTORE",
    "ANDROID_KEYSTORE_PASSWORD",
)
CERTIFICATE = "WINDOWS_CERTIFICATE"
WITH_CERTIFICATE = ("WINDOWS_CERTIFICATE_PASSWORD",)
SECRETS = (*REQUIRED_SECRETS, CERTIFICATE, *WITH_CERTIFICATE)

SOURCES_NOTES = (
    "The source code of the third-party programs and libraries that Reframe's packages bundle: "
    f"one archive per entry of {MANIFEST}, their licence files ({TEXTS}) and their {SUMS}. Each "
    "Reframe release names the sources release it was built with.\n"
)


class ReleaseError(Exception):
    """The release must stop; the message says why and what to do."""


def gh(*args: str) -> bytes:
    """``gh``'s output; any failure, a 404 too, raises."""
    result = subprocess.run(["gh", *args], capture_output=True, check=False)
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", "replace").strip()
        command = " ".join(args)
        raise ReleaseError(f"gh {command[:120]} failed: {detail}")
    return result.stdout


def gh_json(*args: str) -> Any:
    return json.loads(gh(*args))


def gh_list(path: str) -> list[Any]:
    """Every item of a paginated list endpoint."""
    pages = gh_json("api", "--paginate", "--slurp", path)
    return [item for page in pages for item in page]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


@dataclass(frozen=True)
class Want:
    """What a release asset must be."""

    sha256: str
    size: int | None = None


def local_files(paths: Iterable[Path]) -> dict[str, Want]:
    """Each file by its asset name (the file name).

    :raises ReleaseError: two files have one name.
    """
    files: dict[str, Want] = {}
    for path in paths:
        if path.name in files:
            raise ReleaseError(f"two files are named {path.name}; a release has one asset per name")
        files[path.name] = Want(sha256_file(path), path.stat().st_size)
    return files


def asset_problems(assets: Sequence[Mapping[str, Any]], wanted: Mapping[str, Want]) -> list[str]:
    """Why ``assets`` are not exactly ``wanted``: a missing, unfinished, other or extra file."""
    found = {str(asset["name"]): asset for asset in assets}
    problems = []
    for name, want in sorted(wanted.items()):
        asset = found.get(name)
        if asset is None:
            problems.append(f"{name}: missing")
        elif asset["state"] != "uploaded":
            problems.append(f"{name}: not completely uploaded (state {asset['state']})")
        elif want.size is not None and asset["size"] != want.size:
            problems.append(f"{name}: {asset['size']} bytes, expected {want.size}")
        # The API documents the digest as "string or null".
        elif asset.get("digest") not in (None, f"sha256:{want.sha256}"):
            problems.append(f"{name}: {asset['digest']}, expected sha256:{want.sha256}")
    problems += [f"{name}: not a file of this release" for name in sorted(set(found) - set(wanted))]
    return problems


def parse_sums(text: str, what: str) -> dict[str, str]:
    """``sha256sum`` lines as {file name: SHA-256}.

    :raises ReleaseError: a line that is not one, or a name listed twice.
    """
    sums: dict[str, str] = {}
    for line in text.splitlines():
        match = _SUMS_LINE.fullmatch(line)
        if match is None or match.group(2) in sums:
            raise ReleaseError(f"{what}: not a SHA-256 line of a new file: {line!r}")
        sums[match.group(2)] = match.group(1)
    return sums


def archive_names(manifest: Path) -> list[str]:
    try:
        entries = json.loads(manifest.read_text(encoding="utf-8"))["entries"]
        return [str(entry["archive"]) for entry in entries]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ReleaseError(f"{manifest}: not a source manifest ({error})") from error


def releases_with_tag(repo: str, tag: str) -> list[dict[str, Any]]:
    # Only the list has drafts: the by-tag endpoint finds published releases.
    releases = gh_list(f"repos/{repo}/releases?per_page=100")
    return [release for release in releases if release["tag_name"] == tag]


def delete_drafts(repo: str, releases: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deletes each draft, with what was uploaded to it, and returns the published releases."""
    published = []
    for release in releases:
        if release["draft"]:
            print(
                f"::warning::Deleting the draft release {release['tag_name']} (id {release['id']},"
                f" {len(release['assets'])} files) that an interrupted run left"
            )
            gh("api", "-X", "DELETE", f"repos/{repo}/releases/{release['id']}")
        else:
            published.append(release)
    return published


def publish(
    repo: str,
    tag: str,
    paths: Sequence[Path],
    *,
    title: str,
    notes_file: Path,
    latest: bool,
    target: str | None = None,
    verify_tag: bool = False,
) -> str:
    """Makes the release ``tag`` with exactly ``paths`` as assets and returns its URL. It is a
    draft until every asset is up with the local bytes, so nobody sees a partial release.

    :raises ReleaseError: ``tag`` is published already, or the upload is incomplete (the draft
        stays, and the next run deletes it).
    """
    wanted = local_files(paths)
    if delete_drafts(repo, releases_with_tag(repo, tag)):
        raise ReleaseError(
            f"The release {tag} is published already: nothing was changed. A release that is "
            "published is never replaced (docs/release.md, 'When a run fails')."
        )
    create = ["release", "create", tag, "--repo", repo, "--draft", "--title", title]
    create += ["--notes-file", str(notes_file)]
    if target is not None:
        create += ["--target", target]
    if verify_tag:
        create.append("--verify-tag")
    gh(*create, *(str(path) for path in paths))

    drafts = [release for release in releases_with_tag(repo, tag) if release["draft"]]
    if len(drafts) != 1:
        raise ReleaseError(f"{len(drafts)} draft releases have the tag {tag} after the upload")
    problems = asset_problems(drafts[0]["assets"], wanted)
    if problems:
        raise ReleaseError(
            f"The upload to the draft release {tag} is not complete; run the job again (it "
            "deletes the draft first):\n" + "\n".join(f"  {problem}" for problem in problems)
        )
    release = gh_json(
        "api",
        "-X",
        "PATCH",
        f"repos/{repo}/releases/{drafts[0]['id']}",
        "-F",
        "draft=false",
        "-f",
        f"make_latest={str(latest).lower()}",
    )
    if release.get("draft") is not False:
        raise ReleaseError(f"GitHub did not publish the release {tag}")
    return str(release["html_url"])


def _download(repo: str, asset: Mapping[str, Any]) -> bytes:
    return gh(
        "api",
        "-H",
        "Accept: application/octet-stream",
        f"repos/{repo}/releases/assets/{asset['id']}",
    )


def find_sources(
    repo: str, tag: str, manifest: Path, sums_out: Path, texts_out: Path | None = None
) -> bool:
    """Whether the sources release ``tag`` is published with every file of ``manifest``; when it
    is, its ``SHA256SUMS`` is written to ``sums_out`` and its licence texts to ``texts_out``
    (default: next to it). A draft of it is deleted.

    :raises ReleaseError: it is published but incomplete, or it is another manifest's.
    """
    published = delete_drafts(repo, releases_with_tag(repo, tag))
    if not published:
        return False
    assets = published[0]["assets"]
    sums_asset = next((a for a in assets if a["name"] == SUMS and a["state"] == "uploaded"), None)
    if sums_asset is None:
        raise _incomplete(tag, [f"{SUMS}: missing"])
    data = _download(repo, sums_asset)
    sums = parse_sums(data.decode("utf-8"), f"{SUMS} of {tag}")
    archives = {*archive_names(manifest), TEXTS}
    problems = [f"{name}: not in its {SUMS}" for name in sorted(archives - set(sums))]
    problems += [
        f"{name}: in its {SUMS}, not in the manifest" for name in sorted(set(sums) - archives)
    ]
    wanted = {
        MANIFEST: Want(sha256_file(manifest), manifest.stat().st_size),
        SUMS: Want(hashlib.sha256(data).hexdigest(), len(data)),
    }
    wanted |= {name: Want(sha256) for name, sha256 in sums.items()}
    problems += asset_problems(assets, wanted)
    if problems:
        raise _incomplete(tag, problems)
    texts = _download(repo, next(a for a in assets if a["name"] == TEXTS))
    if hashlib.sha256(texts).hexdigest() != sums[TEXTS]:
        raise _incomplete(tag, [f"{TEXTS}: downloaded bytes that are not the ones in its {SUMS}"])
    for path, content in ((sums_out, data), (texts_out or sums_out.with_name(TEXTS), texts)):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return True


def _incomplete(tag: str, problems: list[str]) -> ReleaseError:
    return ReleaseError(
        f"The sources release {tag} is published but does not hold this manifest's files. If no "
        f"Reframe release names it, delete it (gh release delete {tag} --cleanup-tag) and run the"
        " release again:\n" + "\n".join(f"  {problem}" for problem in problems)
    )


def publish_sources(repo: str, tag: str, manifest: Path, files: Path, target: str) -> str:
    """Makes the sources release: the manifest, ``SHA256SUMS``, each fetched archive and their
    licence texts."""
    if manifest.name != MANIFEST:
        raise ReleaseError(f"{manifest}: the manifest's asset must be named {MANIFEST}")
    archives = [*archive_names(manifest), TEXTS]
    sums = parse_sums((files / SUMS).read_text(encoding="utf-8"), str(files / SUMS))
    paths = [manifest, files / SUMS, *(files / name for name in archives)]
    wanted = local_files(paths)
    wrong = sorted(set(sums) ^ set(archives))
    wrong += [name for name in archives if name in sums and sums[name] != wanted[name].sha256]
    if wrong:
        raise ReleaseError(f"{files / SUMS} does not match the archives: {', '.join(wrong)}")
    with tempfile.TemporaryDirectory(prefix="release-notes-") as folder:
        notes = Path(folder) / "notes.md"
        notes.write_text(SOURCES_NOTES, encoding="utf-8")
        return publish(
            repo, tag, paths, title=f"Sources {tag}", notes_file=notes, latest=False, target=target
        )


def version_problems(tag: str, version: str) -> list[str]:
    problems = []
    if tag != f"v{version}":
        problems.append(f"The tag {tag} is not v{version}, the stamped version")
    match = _FINAL_VERSION.fullmatch(version)
    if match is None:
        problems.append(
            f"{version!r} is not X.Y.Z: pre-releases are not released (docs/release.md)"
        )
    elif any(
        int(number) > limit for number, limit in zip(match.groups(), _MSI_LIMITS, strict=True)
    ):
        problems.append(f"{version}: the MSI's version is at most 255.255.65535")
    return problems


def secret_problems(secrets: set[str], timestamp_url: str) -> list[str]:
    """The secrets and variables a release needs that are not set."""
    missing = [name for name in REQUIRED_SECRETS if name not in secrets]
    if CERTIFICATE in secrets:
        missing += [name for name in WITH_CERTIFICATE if name not in secrets]
    problems = [f"The secret {name} is not set (docs/release.md)" for name in missing]
    if CERTIFICATE in secrets and not timestamp_url:
        problems.append(
            f"The variable WINDOWS_TIMESTAMP_URL is not set, but {CERTIFICATE} is (docs/release.md)"
        )
    return problems


def is_highest(version: str, tags: Iterable[str]) -> bool:
    """Whether no ``vX.Y.Z`` tag names a higher version than ``version``."""
    own = _final_key(version)
    if own is None:
        return False
    keys = (_final_key(tag.removeprefix("v")) for tag in tags if tag.startswith("v"))
    return all(key <= own for key in keys if key is not None)


def _final_key(version: str) -> tuple[int, int, int] | None:
    match = _FINAL_VERSION.fullmatch(version)
    if match is None:
        return None
    major, minor, patch = (int(number) for number in match.groups())
    return major, minor, patch


def documented_certificate(doc: Path) -> str:
    """The SHA-256 of the Android signing certificate that ``doc`` names, as 64 hex digits.

    :raises ReleaseError: the line is missing, is there twice or holds no SHA-256.
    """
    lines = _CERTIFICATE_LINE.findall(doc.read_text(encoding="utf-8"))
    value = lines[0].strip().replace(":", "").lower() if len(lines) == 1 else ""
    if not re.fullmatch(r"[0-9a-f]{64}", value):
        raise ReleaseError(
            f"{doc.name} does not name the SHA-256 of the Android signing certificate: it needs "
            "one line 'Android signing certificate, SHA-256: ' with the 64 hex digits "
            "(docs/release.md, 'The Android signing key')"
        )
    return value


def preflight(
    tag: str,
    version: str,
    repo: str,
    secrets: set[str],
    timestamp_url: str,
    doc: Path | None = None,
) -> tuple[list[str], bool]:
    """The reasons not to release, and whether the release is the latest one."""
    problems = version_problems(tag, version) + secret_problems(secrets, timestamp_url)
    try:
        documented_certificate(doc or RELEASE_DOC)
    except ReleaseError as error:
        problems.append(str(error))
    if gh_json("api", f"repos/{repo}")["private"]:
        problems.append(
            f"{repo} is private: the updater, the packages' sources link and the image need a "
            "public repository. Make it public first (docs/release.md)"
        )
    refs = gh_list(f"repos/{repo}/git/matching-refs/tags/v")
    tags = [str(ref["ref"]).removeprefix("refs/tags/") for ref in refs]
    return problems, is_highest(version, tags)


def release_notes(
    changes: str, *, signed: bool, apk: str, check_url: str, sources_url: str, sources_sums: str
) -> str:
    lines = [changes.strip(), ""]
    if not signed:
        lines += [
            "**The Windows installers are not code-signed.** Windows SmartScreen warns before it"
            " starts them.",
            "",
        ]
    lines += [
        "### Android app",
        "",
        f"`{apk}` is the app for Android {ANDROID_MIN_VERSION} or newer. It is not from Google"
        " Play. How to install it: https://reframe.petidev.hu/docs/android/",
        "",
        "### Checksums",
        "",
        f"`{SUMS}` holds the SHA-256 of every file of this release, and `{SIGNATURE}` its GPG"
        f" signature. How to check a download: {check_url}",
        "",
        "### Source code",
        "",
        "The source code of the third-party programs and libraries in these packages:"
        f" {sources_url}",
        "",
        "SHA-256 of each archive:",
        "",
        "```",
        sources_sums.rstrip("\n"),
        "```",
    ]
    return "\n".join(lines) + "\n"


def version_code(version: str) -> int:
    """The versionCode of ``version``: the rule of android/app/build.gradle.kts."""
    match = re.match(r"([0-9]+)\.([0-9]+)\.([0-9]+)", version)
    if match is None:
        raise ReleaseError(f"{version!r} has no X.Y.Z")
    major, minor, patch = (int(number) for number in match.groups())
    return major * 1_000_000 + minor * 1000 + patch


def _tool(path: Path, *args: str) -> str:
    result = subprocess.run([str(path), *args], capture_output=True, check=False)
    output = result.stdout.decode("utf-8", "replace")
    if result.returncode != 0:
        detail = (output + result.stderr.decode("utf-8", "replace")).strip()
        raise ReleaseError(f"{path.name} {args[0]} failed: {detail[-2000:]}")
    return output


def _verify(build_tools: Path, apk: Path, min_sdk: int, max_sdk: int | None = None) -> str:
    args = ["verify", "--verbose", "--print-certs", "--min-sdk-version", str(min_sdk)]
    if max_sdk is not None:
        args += ["--max-sdk-version", str(max_sdk)]
    return _tool(build_tools / "apksigner", *args, str(apk))


def signature_problems(modern: str, older: str, certificate: str) -> list[str]:
    """Why ``apksigner verify``'s answers are not those of a release: ``modern`` for the app's
    minSdk, where Android reads the v3 signature, ``older`` for Android 7 and 8, where apksigner
    reads the v2 one."""
    problems = []
    if not re.search(r"^Verified using v3 scheme .*: true$", modern, re.MULTILINE):
        problems.append("the APK has no v3 signature")
    if not re.search(r"^Verified using v2 scheme .*: true$", older, re.MULTILINE):
        problems.append("the APK has no v2 signature")
    if not re.search(r"^Number of signers: 1$", modern, re.MULTILINE):
        problems.append("the APK does not have one signer")
    found = set(re.findall(r"certificate SHA-256 digest: ([0-9a-f]{64})", modern + older))
    if found != {certificate}:
        problems.append(
            f"the APK's signing certificate is {', '.join(sorted(found)) or 'unknown'}, not "
            f"{certificate} as docs/release.md says: the secret ANDROID_KEYSTORE holds another key,"
            " and installed apps could not be updated with this APK"
        )
    return problems


def badging_problems(badging: str, version: str) -> list[str]:
    """Why ``aapt2 dump badging`` does not describe the release ``version`` of the app."""
    package = re.search(
        r"^package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'",
        badging,
        re.MULTILINE,
    )
    if package is None:
        return ["aapt2 names no package in the APK"]
    wanted = {
        "ID": (package[1], ANDROID_ID),
        "versionCode": (package[2], str(version_code(version))),
        "version": (package[3], version),
    }
    min_sdk = re.search(r"^(?:minSdkVersion|sdkVersion):'([^']*)'$", badging, re.MULTILINE)
    wanted["minSdk"] = (min_sdk[1] if min_sdk else "", str(ANDROID_MIN_SDK))
    problems = [
        f"the APK's {name} is {found!r}, not {expected!r}"
        for name, (found, expected) in wanted.items()
        if found != expected
    ]
    if re.search(r"^application-debuggable$", badging, re.MULTILINE):
        problems.append("the APK is debuggable")
    return problems


def _entries(apk: Path) -> dict[str, str]:
    with zipfile.ZipFile(apk) as archive:
        return {
            info.filename: hashlib.sha256(archive.read(info)).hexdigest()
            for info in archive.infolist()
        }


def check_apk(
    apk: Path, unsigned: Path, version: str, certificate: str, build_tools: Path
) -> list[str]:
    """Why ``apk`` must not be released: it is not ``unsigned``, signed with the documented key,
    or it is not the release ``version``."""
    modern = _verify(build_tools, apk, ANDROID_MIN_SDK)
    older = _verify(build_tools, apk, 24, ANDROID_MIN_SDK - 2)
    problems = signature_problems(modern, older, certificate)
    problems += badging_problems(_tool(build_tools / "aapt2", "dump", "badging", str(apk)), version)
    _tool(build_tools / "zipalign", "-c", "4", str(apk))
    entries, built = _entries(apk), _entries(unsigned)
    if entries != built:
        changed = sorted(
            name for name in {*entries, *built} if entries.get(name) != built.get(name)
        )
        problems.append(f"the signed APK is not the one that was built: {', '.join(changed[:5])}")
    if ANDROID_NOTICES not in entries:
        problems.append(f"the APK has no {ANDROID_NOTICES}")
    return problems


def write_sums(paths: Sequence[Path], out_dir: Path) -> Path:
    files = local_files(paths)
    out_dir.mkdir(parents=True, exist_ok=True)
    sums = out_dir / SUMS
    sums.write_bytes("".join(f"{f.sha256}  {name}\n" for name, f in sorted(files.items())).encode())
    return sums


def documented_public_key(doc: Path) -> str:
    match = _PUBLIC_KEY.search(doc.read_text(encoding="utf-8"))
    if match is None:
        raise ReleaseError(
            f"{doc} has no PGP public key block: add the release key's public key "
            "(docs/release.md, 'The signing key of SHA256SUMS')"
        )
    return match.group(0) + "\n"


@contextlib.contextmanager
def _gnupg_home() -> Iterator[Path]:
    with tempfile.TemporaryDirectory(prefix="gpg-", ignore_cleanup_errors=True) as folder:
        try:
            yield Path(folder)
        finally:
            subprocess.run(
                ["gpgconf", "--homedir", folder, "--kill", "all"], capture_output=True, check=False
            )


def _gpg(home: Path, what: str, *args: str, stdin: str = "") -> None:
    result = subprocess.run(
        ["gpg", "--homedir", str(home), "--batch", "--no-tty", "--yes", *args],
        input=stdin.encode(),
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", "replace").strip()
        raise ReleaseError(f"{what}: {detail}")


def sign(sums: Path, secret_key: str, passphrase: str, public_key: str) -> Path:
    """Writes ``sums``'s detached signature next to it and checks it with ``public_key``, the key
    that users are told to trust.

    :raises ReleaseError: the key cannot sign (a wrong passphrase), or it is not ``public_key``.
    """
    if not secret_key.strip():
        raise ReleaseError("The secret RELEASE_GPG_PRIVATE_KEY is not set (docs/release.md)")
    signature = sums.with_name(SIGNATURE)
    with _gnupg_home() as home:
        _gpg(home, "RELEASE_GPG_PRIVATE_KEY is not a GPG secret key", "--import", stdin=secret_key)
        _gpg(
            home,
            "The release key cannot sign (RELEASE_GPG_PASSPHRASE?)",
            *("--pinentry-mode", "loopback", "--passphrase-fd", "0"),
            *("--armor", "--detach-sign", "--output", str(signature), str(sums)),
            stdin=passphrase,
        )
    with _gnupg_home() as home:
        _gpg(
            home, "The public key in docs/release.md is not a GPG key", "--import", stdin=public_key
        )
        _gpg(
            home,
            f"{SIGNATURE} does not verify with the public key in docs/release.md: the secret "
            "RELEASE_GPG_PRIVATE_KEY holds another key",
            *("--verify", str(signature), str(sums)),
        )
    return signature


def _set_outputs(**values: str) -> None:
    text = "".join(f"{name}={value}\n" for name, value in values.items())
    target = os.environ.get("GITHUB_OUTPUT")
    if target:
        with open(target, "a", encoding="utf-8") as file:
            file.write(text)
    else:
        sys.stdout.write(text)


def _error(message: str) -> None:
    first, *rest = message.splitlines() or [""]
    print(f"::error::{first}")
    for line in rest:
        print(line)


def _preflight(args: argparse.Namespace) -> int:
    secrets = {name for name in SECRETS if os.environ.get(f"{name}_SET") == "true"}
    timestamp_url = os.environ.get("WINDOWS_TIMESTAMP_URL", "")
    problems, latest = preflight(
        args.tag, args.version, args.repo, secrets, timestamp_url, args.doc
    )
    for problem in problems:
        print(f"::error::{problem}")
    if problems:
        return 1
    _set_outputs(version=args.version, latest=str(latest).lower())
    print(f"Releasing {args.version}; the latest release: {str(latest).lower()}")
    return 0


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)

    check = commands.add_parser("preflight", help="the tag, the version, secrets, visibility")
    check.add_argument("--tag", required=True)
    check.add_argument("--version", required=True, help="stamp-version.py --check's output")
    check.add_argument("--repo", required=True, help="OWNER/NAME")
    check.add_argument("--doc", type=Path, default=RELEASE_DOC, help="has the certificate's line")

    apk = commands.add_parser("apk-check", help="is the signed APK the release?")
    apk.add_argument("--apk", type=Path, required=True)
    apk.add_argument("--unsigned", type=Path, required=True, help="what Gradle built")
    apk.add_argument("--version", required=True)
    apk.add_argument("--build-tools", type=Path, required=True, help="the Android SDK's folder")
    apk.add_argument("--doc", type=Path, default=RELEASE_DOC, help="has the certificate's line")

    find = commands.add_parser("sources-find", help="is the sources release complete?")
    find.add_argument("--repo", required=True)
    find.add_argument("--tag", required=True)
    find.add_argument("--manifest", type=Path, required=True)
    find.add_argument("--sums-out", type=Path, required=True)
    find.add_argument(
        "--texts-out", type=Path, help=f"where its {TEXTS} goes (default: next to --sums-out)"
    )

    sources = commands.add_parser("sources-publish", help="make the sources release")
    sources.add_argument("--repo", required=True)
    sources.add_argument("--tag", required=True)
    sources.add_argument("--manifest", type=Path, required=True)
    sources.add_argument("--files", type=Path, required=True, help="sources-fetch.py's --out")
    sources.add_argument("--target", required=True, help="the commit the tag is made on")

    notes = commands.add_parser("notes", help="write the release notes")
    notes.add_argument("--changes", type=Path, required=True, help="release-notes.py's output")
    notes.add_argument("--signed", required=True, help="'true' when the installers are signed")
    notes.add_argument("--apk", required=True, help="the file name of the APK")
    notes.add_argument("--check-url", required=True, help="how to check a download")
    notes.add_argument("--sources-url", required=True)
    notes.add_argument("--sources-sums", type=Path, required=True)
    notes.add_argument("--out", type=Path, required=True)

    sums = commands.add_parser(
        "sums",
        help="SHA256SUMS of FILEs and its signature (RELEASE_GPG_PRIVATE_KEY, "
        "RELEASE_GPG_PASSPHRASE)",
    )
    sums.add_argument("--out-dir", type=Path, required=True)
    sums.add_argument("--public-key-doc", type=Path, default=RELEASE_DOC)
    sums.add_argument("files", nargs="+", type=Path, metavar="FILE")

    release = commands.add_parser("publish", help="make the GitHub release of a version")
    release.add_argument("--repo", required=True)
    release.add_argument("--tag", required=True)
    release.add_argument("--title", required=True)
    release.add_argument("--notes-file", type=Path, required=True)
    release.add_argument("--latest", required=True, choices=["true", "false"])
    release.add_argument("--verify-tag", action="store_true", help="the tag must exist already")
    release.add_argument("files", nargs="+", type=Path, metavar="FILE")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.command == "preflight":
            return _preflight(args)
        if args.command == "sources-find":
            found = find_sources(args.repo, args.tag, args.manifest, args.sums_out, args.texts_out)
            _set_outputs(found=str(found).lower())
            print(f"{args.tag}: {'published and complete' if found else 'not published'}")
        elif args.command == "sources-publish":
            print(publish_sources(args.repo, args.tag, args.manifest, args.files, args.target))
        elif args.command == "apk-check":
            certificate = documented_certificate(args.doc)
            problems = check_apk(
                args.apk, args.unsigned, args.version, certificate, args.build_tools
            )
            for problem in problems:
                print(f"::error::{problem}")
            if problems:
                return 1
            print(f"{args.apk.name}: {args.version}, signed with the key of {args.doc.name}")
        elif args.command == "notes":
            text = release_notes(
                args.changes.read_text(encoding="utf-8"),
                signed=args.signed == "true",
                apk=args.apk,
                check_url=args.check_url,
                sources_url=args.sources_url,
                sources_sums=args.sources_sums.read_text(encoding="utf-8"),
            )
            args.out.write_bytes(text.encode("utf-8"))
            print(text, end="")
        elif args.command == "sums":
            public_key = documented_public_key(args.public_key_doc)
            path = write_sums(args.files, args.out_dir)
            signature = sign(
                path,
                os.environ.get("RELEASE_GPG_PRIVATE_KEY", ""),
                os.environ.get("RELEASE_GPG_PASSPHRASE", ""),
                public_key,
            )
            print(f"{path}, {signature}")
        else:
            print(
                publish(
                    args.repo,
                    args.tag,
                    args.files,
                    title=args.title,
                    notes_file=args.notes_file,
                    latest=args.latest == "true",
                    verify_tag=args.verify_tag,
                )
            )
    except (ReleaseError, OSError, zipfile.BadZipFile) as error:
        _error(str(error))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
