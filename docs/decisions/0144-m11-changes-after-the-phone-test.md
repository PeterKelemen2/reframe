# 0144 — M11: what the owner's first test on a phone changed

- Status: accepted
- Date: 2026-12-23
- Steps: C-5, S-2, F-7, F-8, F-9, F-22, F-23

## Context

The owner used the M11 build in Chrome on an Android phone and listed nine points. Most are plain
fixes. These needed a choice.

## Decision

1. **Bars that differ by 4 px or less are the same bars.** `cropdetect` gives another value for a soft
   or noisy edge on each frame, so *Automatic* warned about `B 260` against `B 258`. The automatic
   crop is still the most common result. Each edge that has a bar then takes the largest of the
   samples within 4 px of that result (`CROP_TOLERANCE`), and these samples count as agreeing. The
   warning needs a larger difference. An edge without a bar stays: one dark frame must not cut 2 px
   from a full picture. *Conservative* is unchanged. This narrows the warning of
   [0110](0110-crop-review-in-every-crop-mode.md).
2. **A subtitle file can come from the client's device** (`POST /api/subtitles/upload`), an exception
   to the plan's *no uploads*: a phone has the file that the server lacks. Films stay out, they are
   too large. The file goes to `<data>/uploads/subtitles`, not to a media root: a root may be
   read-only and is the user's own folder. A path there is allowed only as an external subtitle. An
   upload is at most 64 MB. One that ffprobe refuses is deleted at once. An upload that no queued
   job uses is removed after 30 days, when the next one comes. The desktop app has no button for it:
   its file dialog shows the same computer.
3. **The large preview on a phone is on its side.** In the tap, the page asks for full screen and for
   landscape, which Chrome on Android gives. Where the browser refuses (Safari on an iPhone), and
   while the window is still upright, the dialog is drawn a quarter turn clockwise with CSS `rotate`.
   Pointers then need the picture's own axes (`components/media/turned.ts`). The end of the full
   screen closes the preview, so *Back* is pressed once. The strip has only its time and frames
   there: with the lanes of six tracks the picture was a stamp.
4. **A picture is shown only once it is decoded** (`components/media/frameImages.ts`). Until then the
   last one stays, and after 0.2 s the word that the next one is on its way fades in over it. Loaded
   images are held up to 120 megapixels, by the frame's key: each answer signs a new address for the
   same picture, which the browser would load again. The preview store also keeps the last 50 render
   answers of the shown file.
5. **Folds move with the Web Animations API** (`components/base/fold.ts`), from the measured height:
   CSS cannot animate to `auto` in every browser we support. With reduced motion nothing moves. A
   field that is revealed in a closed section is scrolled to after the fold.
6. **A filter's help on a phone is a panel from the right**, opened by an ⓘ before its name. It
   replaces the scroll to the help below the list.
7. **The bar at the bottom keeps 16 px less than the safe area** where the phone has a thin gesture or
   home line. With Android's three buttons (an inset over 40 px) it keeps all of it. Firefox on Android
   reports that inset although its page ends above the buttons
   ([bug 2057232](https://bugzilla.mozilla.org/show_bug.cgi?id=2057232)), so there the bottom inset is 0
   everywhere.

## Consequences

- A film with a real 2 to 4 px change of its picture height loses those rows in *Automatic*.
- The server's data folder can grow by the uploads of 30 days.
- The turn of the screen itself and the bar's height can be seen only on a real phone.

## Plan changes

- `01-scope.md`: the non-goal about uploads. `03-features.md`: Crop, Filters, the preview panel.
  `06-web-app.md`: the subtitles routes.
