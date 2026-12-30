package hu.petidev.reframe.android.web

import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.push.OtherApp
import hu.petidev.reframe.android.servers.Origin
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The page of a real Reframe server in the app. Runs only with a server to go to; real-page-test.sh
 * beside this source set starts one and passes the arguments.
 */
@RunWith(AndroidJUnit4::class)
class RealPageTest : WebScreenTest() {
    private val arguments: Bundle = InstrumentationRegistry.getArguments()

    @Before
    fun needsAServer() {
        assumeTrue("no server was given", arguments.getString("server") != null)
        val server = onMain { book.add("Real server", Origin.parse(arguments.getString("server")!!)!!) }
        open(server)
        awaitShown(".login-screen, .workspace__header")
        // A login of the test before.
        if (count(".login-screen") > 0) {
            press("input[type=password]")
            instrumentation.sendStringSync(arguments.getString("password")!!)
            press("button[type=submit]")
        }
        awaitShown(".workspace__header")
    }

    private fun quoted(text: String) = JSONObject.quote(text)

    private fun count(selector: String) = run("document.querySelectorAll(${quoted(selector)}).length")!!.toInt()

    private fun awaitShown(selector: String, millis: Long = 30_000) = within(millis, "no $selector") { count(selector) > 0 }

    private fun awaitGone(selector: String) = within(30_000, "still $selector") { count(selector) == 0 }

    private fun within(millis: Long, what: String, done: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + millis
        while (!done()) {
            check(SystemClock.uptimeMillis() < end) { "$what; the page shows: ${run("document.body.innerText")!!.takeLast(600)}" }
            Thread.sleep(100)
        }
    }

    /** A finger on the middle of an element, once it is there, on the screen and at rest. */
    private fun press(selector: String) {
        awaitShown(selector)
        run("document.querySelector(${quoted(selector)}).scrollIntoView({ block: 'center', inline: 'center' })")
        val place = "(() => { const e = document.querySelector(${quoted(selector)}); if (!e) return null;" +
            "const b = e.getBoundingClientRect(); const x = b.x + b.width / 2, y = b.y + b.height / 2;" +
            "const hit = document.elementFromPoint(x, y); return hit && (e.contains(hit) || hit.contains(e)) ? { x, y } : null })()"
        var before: String? = null
        var same = 0
        // What the server tells a moment later can move it, too.
        within(30_000, "$selector cannot be tapped") {
            val now = run(place)
            same = if (now != "null" && now == before) same + 1 else 0
            before = now
            same >= 5
        }
        tap(JSONObject(before!!))
    }

    /** The same for the element in [scope] whose text is [text]. */
    private fun press(scope: String, text: String) {
        within(30_000, "no $text in $scope") {
            run(
                "(() => { for (const e of document.querySelectorAll('[data-press]')) e.removeAttribute('data-press');" +
                    "const e = [...document.querySelectorAll(${quoted("$scope button, $scope a, $scope [role=menuitem], $scope [role=option], $scope [role=tab]")})]" +
                    ".find((e) => e.textContent.trim() === ${quoted(text)}); e?.setAttribute('data-press', ''); return !!e })()",
            ) == "true"
        }
        press("[data-press]")
    }

    private fun text(selector: String) = JSONArray("[${run("document.querySelector(${quoted(selector)})?.textContent ?? ''")}]").getString(0)

    private fun view(name: String) {
        press(".nav-bar [data-action=more]")
        press(".nav-sheet [data-view=$name]")
        awaitShown("main[data-view=$name]")
        awaitGone(".nav-sheet")
    }

    private fun openFile(name: String) {
        press(".workspace-parts [data-part=sources]")
        press("main", "Open files…")
        press(".file-browser__entry[data-name=${quoted(name)}]")
        press(".file-browser-dialog [data-action=confirm]")
        awaitGone(".file-browser-dialog")
        awaitShown(".preset-picker__trigger:not([disabled])")
        press(".workspace-parts [data-part=edit]")
    }

    private fun noSidewaysScroll(where: String) =
        assertEquals("$where is too wide", "true", run("document.documentElement.scrollWidth <= innerWidth"))

    @Test
    fun switchTheServerSaveAPresetSendSubtitlesAndSignOut() {
        val upload = arguments.getString("subtitle")!!
        press(".nav-bar [data-action=more]")
        press(".nav-sheet", "Switch server")
        Shown.await(Shown.app("server_open"))
        Shown.back()
        Shown.awaitGone(Shown.app("server_open"))
        awaitGone(".nav-sheet")

        view("presets")
        awaitShown(".preset-details__export")
        run("window.realFetch = fetch; window.exported = null; window.fetch = async (...a) => { const r = await realFetch(...a);" +
            "const url = String(a[0].url ?? a[0]); if (url.includes('/api/presets/export')) r.clone().json().then((j) =>" +
            "{ exported = JSON.stringify(j.document, null, 2) + '\\n' }); return r }; 1")
        press(".preset-details__export")
        // Android's own Save screen.
        val title = Shown.await("no Save screen") { Shown.editable() }
        assertEquals(".json", title.text.takeLast(5).toString())
        val name = "reframe-${System.currentTimeMillis()}.json"
        val typed = Bundle().apply { putString(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, name) }
        check(title.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, typed))
        Shown.click("android:id/button1")
        awaitShown("main[data-view=presets]")
        // The page's own document, with the bytes that it sent.
        val wanted = JSONArray("[${Shown.await("nothing was exported") { run("exported")?.takeIf { it != "null" } }}]").getString(0)
        val path = "/sdcard/Download/$name"
        within(90_000, "$path is not complete") { Shown.shell("stat -c %s $path").trim() == "${wanted.toByteArray().size}" }
        assertEquals(wanted, Shown.shell("cat $path"))
        Shown.shell("rm $path")

        press(".nav-bar a[href='/']")
        awaitShown(".workspace__header")
        openFile("multitrack.mkv")
        press(".editor-tabs", "Subtitles")
        press("[data-action=upload-external]")
        // The file can still move as the picker fills.
        Shown.await("the picker does not give $upload") {
            Shown.withText(upload)?.let(Shown::tap)
            Thread.sleep(1_500)
            if (Shown.packageOnTop() == context.packageName) true else null
        }
        within(30_000, "the subtitle did not arrive") { upload in run("document.body.innerText")!! }

        // A dialog, a sheet, and then the page's history.
        press(".workspace-parts [data-part=sources]")
        press("main", "Open files…")
        awaitShown(".file-browser-dialog")
        Shown.back()
        awaitGone(".file-browser-dialog")
        press(".nav-bar a[href='/queue']")
        awaitShown("main[data-view=queue]")
        press(".nav-bar [data-action=more]")
        awaitShown(".nav-sheet")
        Shown.back()
        awaitGone(".nav-sheet")
        awaitShown("main[data-view=queue]")
        Shown.back()
        awaitShown(".workspace__header")
        assertEquals(Lifecycle.State.RESUMED, scenario.state)

        press(".nav-bar [data-action=more]")
        press(".nav-sheet [data-action=logout]")
        awaitShown(".login-screen")
        assertNull(Shown.find(Shown.app("page_message")))
    }

    /** Through the app of the tests: the server knows its address and sends nothing to it here. */
    @Test
    fun turnTheNotificationsOnAndOff() {
        val way = instrumentation.context.packageName
        if (Build.VERSION.SDK_INT >= 33) Shown.shell("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")
        context.sendBroadcast(OtherApp.toldTo(instrumentation.context, OtherApp.MODE))
        // Google comes first when the phone has it.
        view("settings")
        press("[data-field=phone-way]")
        press("[role=listbox]", "Test ways")
        press("[data-field=phone-notifications]")
        awaitShown("[data-phone]")
        val server = book.store.servers().single()
        within(30_000, "the switch is not on") { book.store.push(server.id)?.sent == true }
        assertEquals(way, book.store.way())
        within(30_000, "the switch is not on in the page") { run("document.querySelector('[data-field=phone-notifications] input')?.checked") == "true" }
        assertEquals(1, count("[data-phone]"))

        // The page starts again: the switch is still on, for one phone.
        run("window.isOld = true; location.reload(); 1")
        awaitRun("1", "window.isOld ? 'old' : document.querySelectorAll('[data-phone]').length")
        within(30_000, "the switch is off") { run("document.querySelector('[data-field=phone-notifications] input')?.checked") == "true" }
        assertEquals(1, count("[data-phone]"))

        press("[data-field=phone-notifications]")
        awaitGone("[data-phone]")
        within(30_000, "the app still has it") { book.store.push(server.id) == null }

        // Signing out ends it too.
        press("[data-field=phone-notifications]")
        awaitShown("[data-phone]")
        press(".nav-bar [data-action=more]")
        press(".nav-sheet [data-action=logout]")
        awaitShown(".login-screen")
        assertNull(book.store.push(server.id))
    }

    /** The demo of the small screens. */
    @Test
    fun queueAFileFollowItAndSeeEveryView() {
        openFile("hdr10-4k.mkv")
        press(".preset-picker__trigger")
        awaitShown(".preset-picker__list [data-preset]")
        run("[...document.querySelectorAll('.preset-picker__list [data-preset]')].find((e) => e.textContent.trim().startsWith('HQ 1080p30')).setAttribute('data-mine', '')")
        press(".preset-picker__list [data-mine]")
        awaitGone(".preset-picker__list")
        press(".status-bar__add")
        press(".nav-bar a[href='/queue']")
        // The only job of a new server. Its card is another element in each part of the queue.
        val card = ".queue-cards [data-job]"
        awaitShown(card)
        press(card, "Start")
        awaitShown("$card[data-state=running]")
        // The first figures push the buttons down.
        awaitShown("$card [data-field=fps]")
        press(card, "Pause")
        awaitShown("$card[data-state=paused]")
        noSidewaysScroll("the queue")
        val first = text("$card [data-field=percent]")
        press(card, "Resume")
        awaitShown("$card[data-state=running]")
        within(120_000, "the progress stays at $first") { text("$card [data-field=percent]").let { it != first && it.first().isDigit() } }
        press(card, "Cancel")
        press("[role=alertdialog]", "Cancel job")
        awaitShown("$card[data-state=cancelled]")

        press(card, "Retry")
        press(card, "Start")
        awaitShown("$card[data-state=done]", 240_000)
        within(30_000, "the finished job has no size") { text("$card [data-field=size]").any(Char::isDigit) }
        press(card, "Log")
        awaitShown(".job-log")
        Shown.back()
        awaitGone(".job-log")

        for (name in listOf("presets", "activity", "settings")) {
            view(name)
            noSidewaysScroll(name)
        }
    }
}
