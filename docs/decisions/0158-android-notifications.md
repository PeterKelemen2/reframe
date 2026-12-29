# 0158 — What the app does with push messages and their registrations

- Status: accepted
- Date: 2026-12-29
- Steps: A-5

## Context

The contract in `m13-breakdown.md` has the messages between the page and the app. It leaves open what happens
when a try fails half-way, which messages are shown when, and what of the UnifiedPush library stays in the app.

The library's source (`connector` 3.3.6, `embedded-fcm-distributor` 3.1.0) was read:

| Question | Answer |
|---|---|
| Who can send the app a broadcast? | Every app: the receiver is exported. It drops one without the token of a registration: a random UUID that only the app and the chosen way know |
| … as if from Google? | Only with the permission `com.google.android.c2dm.permission.SEND`, which Play services define, and with the token |
| Another way is chosen | The library ends every address of the one before at once, before the new one has answered |
| `unregister` | Deletes the token and the keys, so a late answer is dropped |
| The same registration again | The same token and keys. A way that still knows it answers with the same address |

### Android's question for notifications (Android 17, emulator)

| The user | Granted | `shouldShowRequestPermissionRationale` | The next request |
|---|---|---|---|
| was never asked, or closed the question | No | false | Asks |
| refused once | No | true | Asks |
| refused twice | No | **false** | No question, refused at once |
| turned notifications off in the settings | No, and the app is ended | true | Asks |

So "closed" and "refused twice" look alike, but only the second had a refusal before it.

## Decision

**Registrations**

1. **A first try that fails is unregistered.** A late answer finds nothing.
2. **Another way that fails brings back the one before.** Its addresses are gone, so each server is registered
   again there and its page sends the new address.
3. **The switch is on only while the phone has an address, or is about to get one.** A server that lost its
   address without a new one shows it as off. Its next page tries again, once.
4. **The first page of a server after each start of the app registers it again**, as UnifiedPush recommends: a
   way can lose a registration without a word. Mostly the same address comes back.
5. **A message for a server that is gone or off also ends its registration**, so that the server gets a 410.
6. **The app keeps whether the question was refused** (`"refused": true` in `servers.json`) until notifications
   are allowed. Only with it does the page say that Android's settings are the only way.

7. **Another way needs the user's yes in a dialog of the app** when another server has notifications. The
   change ends their addresses, and the warning of the page is no protection: it comes from a server. The dialog
   comes before Android's question and before anything is changed. *No* and *Back* answer `cancelled`. After
   that, the page gets no other dialog until it is touched, or for 30 s.
8. **The device id is taken only as the server makes it**: 16 hex digits.

**What is shown**

9. **One notification for each job.** A later message about the same job replaces the one before, and so does
   the next "Queue finished". The app keeps the newest 10. Android 10 drops each new one of an app that has 25,
   shown or waiting, and the last one says that the queue is finished: 20 messages at once lost it.
   Those of a server are one group, and a tap on it opens that server's queue. Without a group of the app's own,
   Android makes one; a tap on that opened the last server at any view and removed all messages (Android 17).
   A group that has lost its last message to make room is removed by the app. Android 17 does it by itself,
   Android 10 left it as an empty notification.
10. **Nothing is shown while the user works in that server's page**: its screen is the top one, the page is
    loaded, and it has asked for the state of the notifications, which it does once somebody is signed in. In all
    other cases the phone shows the message: in the background, with another server or the list in front, at the
    login page, and in a split screen while the user works in the other half. The page's own message lasts only
    seconds there, and twice is better than never.
11. **A test is always shown.** The page hears nothing of it.
12. **`v` above 1 is dropped.**
13. **A tap goes through the first screen of the app** (`MainActivity`), as the long press on the icon does. An
    open page gets `open` and keeps its edits.
14. **The phone is named as in its settings** (*Device name*): the model is often only a code.

**The library in the app**

15. Its permission `WAKE_LOCK` stays: the receiver takes a wake lock for each message and fails without it. Its
    service for UnifiedPush apps (`RAISE_TO_FOREGROUND`) stays, because the specification
    [asks for it](https://unifiedpush.org/developers/spec/android/); it gives no data. Its screen to choose a
    UnifiedPush app is removed.

## Consequences

- Trying a UnifiedPush app that does not answer costs the other servers their messages until their pages are
  opened. The library has no way to ask an app first.
- The app the user chose as the way can send anything to the app but a message: those are encrypted with keys
  that it does not get.

## Plan changes

`10-android-app.md` A-5: the boxes, and the app's own question about another way.
