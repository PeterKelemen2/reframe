# 0082 — A generated language table replaces langcodes and language_data at run time

- Status: accepted; built 2026-11-15 on `m10-hardening` (C-20 done on Linux)
- Date: 2026-11-15
- Steps: C-20 (new); also C-6, Q-5

## Context

`reframe.languages` (C-6) is built on `langcodes` 3.5 and `language_data` 1.4 (which needs
`marisa-trie`, a compiled library). It uses them for:

- **Tags**: parsing and checking any BCP 47 tag against the IANA registry, and the canonical
  form (`iw` → `he`, `aa-AN` → `aa-CW`); ISO 639-1, 639-2/B, 639-2/T and 639-3 codes; the
  macrolanguage (`yue` → `zh`, for the Matroska `Language` element).
- **Names**: the English name (`display_name("en")`) and the native name (`autonym()`) of any
  tag. Both reach users: the picker, and the `{lang_name}` and `{lang_native}` variables of
  track-name templates (`batch/rules.py`, `batch/audio_rules.py`), for any track language,
  `de-AT` too.
- **Name search**: `Language.find` turns a name in any of 356 CLDR locales into a tag. The
  picker uses it when nothing in its list matches (`allemand`, `német`), and `normalize` uses it
  for names.

The installed size is about 27 MB: `language_data` 24 MB (of it 9.9 MB of name tries and
4.5 MB of names per locale), `langcodes` 1.3 MB, and `marisa-trie`. Every package ships it.

### The check (2026-11-15, `langcodes` 3.5.1, `language_data` 1.4.0)

A scratch script built the table that a dev-time script would generate from the two libraries,
and compared it with today's functions:

| What | Result |
|------|--------|
| Core table: every IANA language subtag (8213) with its canonical tag, English name, native name and ISO codes; English names of every script (209), region (304) and variant (108); the picker list | 774 KB JSON, 167 KB gzipped, built in 0.4 s |
| English names of 138,778 tags (every listed base language × every region, × 60 scripts, and the list) | **All equal** when composed as `Language (detail, detail)`, with two rules: a script that is the language's IANA `Suppress-Script` is left out (`ar-Arab` → "Arabic"; holds for all 131 such languages), and `und`, `mul`, `zxx`, `mis` with a detail compose as "Unknown language (…)" (331 tags) |
| `normalize` of 8248 one-subtag inputs (every registry language subtag, the listed tags, deprecated and ISO 639-2/B codes) | All equal but `hbs`, which `OVERRIDES` already handles in code |
| Native names of variants that are not in the list (`de-AT` → "Deutsch (Österreich)") | Need the region and script names in each locale: 2.06 MB, 632 KB gzipped for all 356 locales |
| Name search without the names in other locales | Of 60,535 names of the listed languages in all CLDR locales, today 60,313 resolve; with English and native names only, 10,471 do. **49,842 are lost**, for example `német`, `Ungarisch`, `allemand`, `アファル語` |
| Those names kept in the table | 2.02 MB, 618 KB gzipped (1.35 MB, 396 KB for the listed languages only) |
| English names of every registry language as search input | 18 of 8213 resolve differently: duplicate or ambiguous names (`Geji` is `gyz` and `gji`; `Serbian (Montenegro)` gives `sr` today, `sr-ME` from the table) |

Not checked by this run: the canonical form of tags with more than one subtag (extlang, a
grandfathered tag, region and variant aliases), and the exact rule of langcodes' fuzzy name
match (a prefix of at least 4 characters, which today turns `achenés` into `yif`).

## Decision

1. **A generated data file replaces `langcodes`, `language_data` and `marisa-trie` at run
   time.** `scripts/gen-language-data.py` builds it from the two libraries, which move to the
   dev dependency group. The file is committed in `reframe/definitions/data/` and read with
   the standard library.
2. **Everything stays as it is now. Nothing is dropped.** The file holds:
   - the IANA registry subtags with their type, `Deprecated`, `Preferred-Value`,
     `Suppress-Script` and `Macrolanguage` fields;
   - the alias tables that langcodes applies, and the canonical tag of each language subtag;
   - ISO 639-1, 639-2/B, 639-2/T and 639-3 codes;
   - English names of languages, scripts, regions and variants, and native names;
   - region and script names in each locale, for the native name of any variant;
   - language names in each locale, for the name search, with langcodes' name normalisation
     and its matching rules, so `német` still finds Hungarian's word for German.
3. **Split into a core part and lazy parts.** The core part (codes, canonical forms, English
   and native names) is read at the first use. The names per locale are read only when a
   native name of an unlisted variant or a name search needs them.
4. **`reframe.languages` keeps its public API and its results.** Its implementation reads the
   table. A deliberate change of a result (for example dropping the fuzzy prefix match) is a
   separate decision.
5. **Checks** (dev and CI, with the libraries installed):
   - `scripts/gen-language-data.py --check` fails when the committed file differs from a new
     build;
   - an equivalence test compares `normalize`, `english_name`, `native_name`,
     `to_matroska_legacy`, `to_mp4`, `search` and `matches` with the library-based results over
     a fixed corpus: every registry language subtag, every listed base language with every
     region and script, deprecated, extlang and grandfathered tags, and the names of every
     listed language in every locale.
6. **Licences**: the file holds CLDR and IANA registry data. The notices (Q-5) carry their
   terms instead of the entries of the three libraries.
7. **When**: in M10, before the release checklist (step C-20).

## Consequences

- About 27 MB and one compiled dependency leave every package. The file is about 4.8 MB
  (about 1.4 MB gzipped).
- An update of CLDR or the IANA registry is a run of the script and a commit, no longer a
  dependency update. Dependabot no longer sees it, so the release checklist gets a line to
  build the file again from the newest library versions.
- The 18 ambiguous English names show that "the same results" needs one rule per tie. The
  equivalence test fixes each one to today's result.
- To revisit: the native names of unlisted variants (632 KB gzipped) and the names in other
  locales (618 KB) are the large parts. If the size matters later, they can be cut down, but
  only with a decision, because users see both.

## Plan changes

- `05-core.md`: new section **C-20 Language data table**; the core's dependency list; C-6's
  `languages.py` line.
- `02-architecture.md`: the Languages row of the stack table.
- `07-desktop-app.md`: the PyInstaller hidden-imports note (langcodes data).
- `08-roadmap.md`: C-20 in M10.
- `09-quality-and-release.md`: the licensing table (CLDR and IANA data).

## Built

### Built: L (the table)

**The files.** `scripts/gen-language-data.py` writes three gzipped JSON files (sorted keys, gzip
`mtime` 0) into `reframe/definitions/data/`. `--check` compares the JSON inside the files, so
another zlib build cannot fail it; the script does not write a file whose JSON is the same.
Built from `langcodes` 3.5.1, `language_data` 1.4.0 (CLDR 40), registry `File-Date` 2021-08-06:

| File | Holds | Read | JSON | gzipped |
|------|-------|------|------|---------|
| `language-core.json.gz` | registry subtags by type (ranges expanded) with `Deprecated`, `Preferred-Value`, `Suppress-Script`, `Macrolanguage`; the grandfathered tags; langcodes' alias tables (language, territory, CLDR macrolanguage); ISO 639 alpha-3 /T and /B; the canonical tag of each language subtag and alias (where it is not the subtag); English names of languages, scripts and regions; the native names of the canonical tags of all registry language subtags and of the picker list | first use | 260,761 B | 107,907 B |
| `language-locale-names.json.gz` | names of scripts and regions in every locale, language names in the locales that can name them in an autonym, CLDR's likely subtags, matching distances and display separators | native name of a tag outside the core's list (`de-AT`) | 2,134,453 B | 657,624 B |
| `language-search.json.gz` | language_data's two name tables (English names; names in every locale), each name with the tag that `find` gives | a name that is not in the picker list (`allemand`, `német`) | 1,447,875 B | 527,230 B |
| Total | | | 3.84 MB | 1.29 MB |

Rebuilt on 2026-12-29 from `langcodes` 3.5.2: only the version in the core's `source` changed. An
update of either library, a patch too, needs a new build and its version in the `[data]` tables of
`tools/licence-texts.toml`; until then the `--check` step stops every Python CI job.

The definitions loader reads its TOML files by name, so it does not see these files. The wheel
ships them (checked with `uv build`). Load times on the AMD desktop: core 5–8 ms, then
`language_list()` 4 ms (before: `langcodes` import 17 ms + 64 ms); locale names 25–28 ms; name
tables 29–33 ms. `reframe.languages` reads them with `gzip`, `json` and `importlib.resources`.

**The code.** `reframe.languages` keeps every public name and signature. It holds its own port
of the langcodes algorithms that the results depend on: the BCP 47 parser (with its quirks:
any three-character subtag after the language counts as an extlang, at most three), the
alias normalisation, the validity check, `simplify_script`, `prefer_macrolanguage`, alpha-3,
`display_name` (variants are not named), and for the autonym of other tags CLDR's likely
subtags, the matching distance and `closest_match`. The name search is the trie lookup as a
dict: the exact key, else the longest prefix of at least 4 characters, English table first.

**Plan text that is not exactly today's result.** The English names compose as
`Language (detail, detail)`, but only the script and region (langcodes does not name variants:
`de-1901` is "German"). Only `und` with a detail composes as "Unknown language (…)";
`mul-US` is "Multiple languages (United States)" today and stays so (0082's check counted the
other three because its compose rule used the "Undetermined" override for every one).

**Equivalence test** (`tests/languages/test_equivalence.py`, skipped without the libraries;
the oracle `tests/languages/oracle.py` is the library-based module as it was). Corpus, fast part:
14,066 registry inputs (every registry subtag alone, upper-case forms, every extlang with its
prefixes, every grandfathered and redundant tag, every variant with its prefixes, deprecated
scripts, regions and variants on four languages, every key of the language and territory alias
tables, 98 odd inputs), the 418 listed base languages with 34 regions and 20 scripts (22,572
tags: `validate` and `entry` only; the other functions only on region `172` and script `Kawi`,
which the registry does not have), the 38,345 names of the listed languages in every CLDR
locale, 3,302 picker queries for `search`, 65,416 `matches` / `same_language` pairs, hypothesis on any
input. Slow part: the listed languages with every region and script (215,688 tags), every
registry language with 3 regions and 2 scripts (41,070), every key of both name tables with the
added and cut forms (195,201; the prefix match: `achenés` → `yif`), `search` for all 38,345
locale names. Functions: `normalize`,
`validate`, `english_name`, `native_name`, `to_matroska_legacy`, `to_mp4`, `to_matroska_ietf`,
`base_language`, `short_code`, `entry`, `language_list`, `search`, `matches`, `same_language`.
No difference. Time on the AMD desktop: fast part 19 s, slow part about 130 s; CI runs both
(it does not deselect `slow`).

**Ties.** Because the tables are langcodes' own, every tie keeps langcodes' resolution (its
`AMBIGUOUS_PREFERENCES`, the English table first, a code before a name). The 84 names of a
registry language that resolve to another language or to none (`Geji` → `gyz`, not `gji`;
`Serbian (Montenegro)` → `sr`; `Pulaar` → `ff`; `Akan` → `ak` for `fat` and `tw`; `中文` → `zh`
for `cmn`; names with digits or a leading `'` → none) are pinned in
`tests/languages/test_ties.py`, which runs without the libraries.

**Without the libraries.** `tests/languages/test_without_libraries.py` blocks the three imports
in a child Python and runs every kind of call. By hand: a venv with only the wheel built by
`uv build` and its runtime dependencies (`reframe[cli]`; no `langcodes`, `language-data`,
`marisa-trie`): `import reframe`, `reframe probe`, `reframe plan --json` (a draft) and
`reframe batch --dry-run` on the fixtures, `search("német")`, `normalize("Ungarisch")`,
`native_name("de-AT")` all work, and none of the three modules is loaded.

**Licences (for P).** The search table holds the names of language_data's Wiktionary code list
(`wiktionary/codes-en.csv`, CC BY-SA) beside CLDR and IANA names; `languages.py` is a port of
langcodes code (MIT). Whether the notices keep langcodes' and language_data's MIT texts and add
Wiktionary's terms is P's and the lead's call.

#### Review fixes (FE, 2026-11-15)

1. **The Kelvin sign.** `normalize` lowered code-shaped input before the ASCII shape check,
   and the Kelvin sign (U+212A) lowers to an ASCII `k`: `"Ko"` gave `ko` (Korean) where
   the libraries give `fuj`, `"UOK"` gave `ema` where they give `None`. The shape is now
   checked on the input as given. A scan of Unicode (Python 3.14) finds 20 non-ASCII
   characters with an ASCII letter in their lower, upper, title or casefold form (U+00DF,
   U+0130, U+0131, U+0149, U+017F, U+01F0, U+1E96–U+1E9A, U+1E9E, U+212A, U+FB00–U+FB06); only
   the Kelvin sign is the whole of an ASCII letter under `lower()`. The equivalence test
   computes the list and puts each character in place of its letters in every code and name of
   the picker list: 8,757 inputs, all tag functions and `search`, about 9 s. Before the fix it
   failed (`"ABK"` gave `ab`, the libraries `None`; a first run over 3,931 such inputs
   found 1,729 differences, all with the Kelvin sign); after it, no difference.
2. **The probe cache** (with 0081's review fixes): `parser_fingerprint` hashes `languages.py`
   and the three tables, so a change to them invalidates the cached probes.

### Built: P (the notices and the frozen sidecar)

1. **The sidecar spec**: `language_data` is no longer a data package; `langcodes`,
   `language_data` and `marisa_trie` are in `excludes` (they stay installed as dev
   dependencies); no hidden import is needed. `collect_data_files("reframe.definitions")`
   takes the three tables.
2. **The frozen build** (2026-11-15): `_internal/reframe/definitions/data/` holds
   `language-core.json.gz` (107,907 B), `language-locale-names.json.gz` (657,624 B) and
   `language-search.json.gz` (527,230 B), byte-identical to the committed files; no
   top-level module or folder of the executables' archives or `_internal/` is `langcodes`,
   `language_data`, `marisa_trie` or `pymediainfo`
   (`test_the_frozen_sidecars_modules_and_libraries_are_read`). The frozen CLI's `probe`
   names `jpn Japanese` and `eng English` from the tables
   (`test_the_frozen_cli_names_languages_from_its_bundled_tables`). C-20 "Done when" 3's
   frozen part holds.
3. **The notices** get a section "Language data (in Reframe's language tables)", in the
   desktop and the Docker notices, from new `[data."…"]` tables in `tools/licence-texts.toml`
   (each with version, licence, URL, where it was read and the text):
   - **Unicode CLDR 40**: the "UNICODE, INC. LICENSE AGREEMENT - DATA FILES AND SOFTWARE"
     text (Copyright © 1991-2021, the "(a) or (b)" notice clause) of `unicode-license.txt`
     in `unicode-org/cldr` at tag `release-40` (SHA-256 `7467c67c…`, a UTF-8 BOM removed),
     as SPDX `Unicode-DFS-2016`. The `cldr-json` repository's `LICENSE` at `40.0.0` is an
     older text (1991-2019, with a third clause on modified files); CLDR's own file of the
     release is used. The data files in language_data carry their own headers
     (`languageInfo.xml` 1991-2020, `supplementalData.xml` 1991-2025), so the entry says
     "as language_data 1.4.0 (CLDR 40) and langcodes 3.5.1 carry it".
   - **IANA Language Subtag Registry**, File-Date 2021-08-06 (language_data's copy; IANA's
     current file is 2026-09-17): IANA states no licence, copyright or terms of use for it;
     the entry says so and links the registry.
   - **Wiktionary: List of languages** (the owner question's default: kept): the names of
     language_data's `data/wiktionary/codes-en.csv` in the search table, with a CC BY-SA
     attribution (the Wiktionary contributors, the page, the modification, the licence).
     Wiktionary:Copyrights (read 2026-11-15) dual-licenses the text under CC BY-SA 4.0 and
     the GFDL; the list's copy dates from 2021 or earlier, so the entry names CC BY-SA and
     "today 4.0" rather than a version for that copy.
   - **langcodes 3.5.1** and **language_data 1.4.0**: their MIT texts from the wheels, as
     "derived from" entries (the ported algorithms; the curated data).
   No langcodes, language-data or marisa-trie entry comes from pip-licenses any more: the
   sidecar does not ship them and the image's `uv export --no-dev` does not install them.
   A run on this host (cargo-about is not installed: the Rust section was stubbed) wrote
   38 Python packages for the sidecar (linux-x64, windows-x64) and 33 for the image, five
   language-data entries, and no langcodes, language_data, marisa-trie, pymediainfo or
   MediaInfoLib entry.
4. **Tests**: the data entries carry the CLDR text and the MIT notices; their langcodes and
   language_data versions and the registry's File-Date equal the installed libraries' (a
   library update that rebuilds the tables fails until the notices follow); a table without
   its text stops the notices; both notices have the section.

### The equivalence check (the lead, 2026-11-15)

On the final tree, the whole equivalence suite including the slow sweeps
(`uv run pytest packages/reframe/tests/languages packages/reframe/tests/test_languages.py`)
passed: 251 tests in 156 s, no result different from `langcodes` 3.5.1 / `language_data`
1.4.0. Its corpus covers this decision's check and the two parts the check left out: every
listed base language with every region and script (215,688 tags), every registry language
with regions and scripts, 14,066 registry inputs (extlang, grandfathered, deprecated, alias
keys), every key of the name tables and their prefix forms (195,201, the fuzzy prefix match
too), every name of the listed languages in every locale through `search`, and since review
R2 the 20 non-ASCII characters whose case forms are ASCII (8,757 inputs).
`scripts/gen-language-data.py --check` passes.

## Review

Review R2 (2026-11-15, the scope of 0081 and this decision; details in 0081 "Review") found
two nits here, both fixed by task FE with a test that failed before: the Kelvin sign (U+212A)
was lowercased to `k` before the code's ASCII check (`'Ko'` gave Korean, the libraries `fuj`),
and the probe cache's fingerprint did not cover `languages.py` and the tables. A fuzz of
20,121 odd inputs found no other difference.

### Plan changes made with the build

05 §C-20: English names do not name a variant (`de-1901` is "German"), and only `und` with a
detail composes as "Unknown language (…)" (`mul-US` is "Multiple languages (United States)"):
the libraries' results, which the check above described too broadly (task L).

### Owner questions (defaults kept)

- The name search holds names from `language_data`'s Wiktionary list (CC BY-SA), as the
  libraries did. Default: keep them, with a CC BY-SA attribution in the notices (task P).
- The full equivalence sweep adds about 2 minutes to each Python CI job; it is not marked
  out of CI.
