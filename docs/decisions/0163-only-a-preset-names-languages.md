# 0163 — Only a preset names the languages of its tracks

- Status: accepted
- Date: 2027-01-02
- Steps: C-9, C-12, F-10

## Context
Which tracks a file keeps depended on two places: the **Languages** of a preset's audio and subtitle
defaults, and, when these were empty, **Preferred audio languages** and **Preferred subtitle
languages** in the settings ([0031](0031-audio-and-subtitle-selection-stage.md)). The owner found the
settings confusing and wants all language choices of a finetuned preset in the preset. The built-in
presets are for a quick start, so they may keep every language.

## Decision
1. **`languages.preferred_audio` and `languages.preferred_subtitle` are removed** from the settings,
   and with them every `preferred_languages` of the selection stage. A selection without languages
   keeps every track.
2. **The favourites stay**: they only order the language picker, which no preset can do. They now also
   give out the first language colours ([0113](0113-the-spotting-list-visual-world.md)).
3. **Settings version 4**: the migration drops both lists. They are not copied into the user's
   presets, because an upgrade must not change a preset unasked.
4. The defaults dialog shows the language list at once, without the switch to the settings' languages,
   and says that an empty list keeps every track.

## Consequences
- Somebody who had set preferred languages gets more tracks than before with a preset that names
  none, never fewer, until they name them in a preset of their own.
- A built-in preset never looks for forced subtitles to burn in, because this needs the user's
  language. A copy with languages does.
- A per-file override that adds languages to a group's template without any is now always
  `batch.override_invalid`: it changes the matrix columns.
- Reframe before this version finds a newer settings file, uses the default settings and leaves the
  file unchanged.

## Plan changes
`03-features.md` (App layout, Track selection, Settings), `06-web-app.md` (Settings),
`09-quality-and-release.md` (user docs).
