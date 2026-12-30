package hu.petidev.reframe.android.web

import android.app.Activity
import android.app.Instrumentation
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ShortcutManager
import android.content.res.Configuration
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import android.view.View
import android.view.accessibility.AccessibilityEvent
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.Shown
import hu.petidev.reframe.android.certs.PageTrust
import hu.petidev.reframe.android.certs.TestCertificate
import hu.petidev.reframe.android.certs.TlsSite
import hu.petidev.reframe.android.certs.fingerprintText
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.TestServer
import hu.petidev.reframe.android.servers.TestServer.Companion.answering
import java.io.File
import java.io.IOException
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** The web screen with small pages that use its bridge. */
@RunWith(AndroidJUnit4::class)
class WebActivityTest : WebScreenTest() {
    /** Newer versions of Android do not let an app turn it. */
    private val isTablet get() = context.resources.configuration.smallestScreenWidthDp >= 600

    private val monitors = mutableListOf<Instrumentation.ActivityMonitor>()

    /** What to undo in the phone's settings. */
    private val undo = mutableListOf<String>()
    private val files = mutableListOf<Uri>()

    @After
    fun tidy() {
        monitors.forEach(instrumentation::removeMonitor)
        undo.forEach(Shown::shell)
        files.forEach { context.contentResolver.delete(it, null, null) }
    }

    /** Catches what the app wants to open with [action], and answers [result]. */
    private fun catching(action: String, result: Intent? = null): MutableList<Intent> {
        val caught = CopyOnWriteArrayList<Intent>()
        val monitor = object : Instrumentation.ActivityMonitor() {
            override fun onStartActivity(intent: Intent): Instrumentation.ActivityResult? {
                if (intent.action != action) return null
                caught.add(intent)
                val code = if (result == null) Activity.RESULT_CANCELED else Activity.RESULT_OK
                return Instrumentation.ActivityResult(code, result)
            }
        }
        instrumentation.addMonitor(monitor)
        monitors.add(monitor)
        return caught
    }

    /** The app's own screen in place of the page says [part]. */
    private fun awaitNotice(part: String) {
        var last: CharSequence? = null
        Shown.await({ "the notice is: $last" }) {
            last = Shown.find(Shown.app("page_message"))?.text
            if (last?.contains(part) == true) true else null
        }
    }

    private fun canGoBack() = onWebView { it.canGoBack() }

    private fun awaitTitle(title: String) = awaitRun("\"$title\"", "document.title")

    private fun left() {
        awaitState(Lifecycle.State.DESTROYED, "the app is still there")
    }

    @Test
    fun onlyThePageOfTheServerItselfTalksToTheApp() {
        val site = reframe(
            "/" to bridged("<iframe src='/frame'></iframe><iframe id=box sandbox='allow-scripts' src='/frame'></iframe>"),
            "/frame" to html(
                "<script>parent.postMessage(typeof reframeAndroid, '*');" +
                    "reframeAndroid.onmessage = () => parent.postMessage('answered', '*');" +
                    "reframeAndroid.postMessage('{\"id\":1,\"type\":\"switchServer\"}')</script>",
            ),
        )
        show(site)
        awaitTitle("bridged")
        val hello = ask("hello", "{bridge: 1}")
        assertEquals("""["back","push","save","servers","theme"]""", hello.getJSONArray("features").toString())
        // The frame of the same origin has the object, but nobody listens.
        awaitRun("[\"object\",\"undefined\"]", "[...heard].sort()")
        Thread.sleep(500)
        assertEquals(Lifecycle.State.RESUMED, scenario.state)
        assertEquals("[\"object\",\"undefined\"]", run("[...heard].sort()"))
    }

    @Test
    fun otherAddressesOpenOutsideAndThePageStays() {
        val other = "https://other.example/page?a=1"
        val site = reframe(
            "/" to bridged(
                "<style>a, button { display: block; margin: 20px }</style>" +
                    "<a id=link href='$other'>link</a>" +
                    "<a id=blank href='$other' target=_blank rel='noopener noreferrer'>blank</a>" +
                    "<button id=open onclick=\"window.open('$other', '_blank', 'noopener,noreferrer')\">open</button>" +
                    "<button id=own onclick=\"window.open('/clip?token=x', '_blank', 'noopener,noreferrer')\">own</button>" +
                    "<a id=mail href='mailto:a@b.example'>mail</a>" +
                    "<a id=intent href='intent://x#Intent;action=android.intent.action.VIEW;end'>intent</a>" +
                    "<a id=intentblank target=_blank href='intent://x#Intent;action=android.intent.action.VIEW;end'>i</a>" +
                    "<a id=file href='file:///etc/hosts'>file</a>",
            ),
        )
        val caught = catching(Intent.ACTION_VIEW)
        show(site)
        awaitTitle("bridged")
        run("window.mark = 7")
        // Before the first tap: one counts for some seconds.
        run("window.open('$other')")
        run("location.href = '$other'")
        Thread.sleep(1_000)
        assertEquals(emptyList<Intent>(), caught)
        val targets = listOf(
            "link" to other,
            "blank" to other,
            "open" to other,
            "own" to "${site.origin}/clip?token=x",
            "mail" to "mailto:a@b.example",
        )
        for ((id, url) in targets) {
            tap("#$id")
            val intent = Shown.await("$id opened nothing") { caught.removeFirstOrNull() }
            assertEquals(url, intent.dataString)
            assertEquals(setOf(Intent.CATEGORY_BROWSABLE), intent.categories)
            assertNull(intent.component)
        }
        for (id in listOf("intent", "intentblank", "file")) tap("#$id")
        Thread.sleep(1_000)
        assertEquals(emptyList<Intent>(), caught)
        assertEquals("7", run("window.mark"))
        assertEquals(listOf("/"), site.requests.filter { "favicon" !in it })
    }

    @Test
    fun aPageOutOfSightOpensNothing() {
        val page = bridged("<button id=pad>pad</button><a id=link href='https://other.example/'>link</a><input id=file type=file>")
        show(reframe("/" to page))
        awaitTitle("bridged")
        val list = catching(MainActivity.ACTION_LIST)
        val settings = catching(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        val save = catching(Intent.ACTION_CREATE_DOCUMENT)
        val link = catching(Intent.ACTION_VIEW)
        val pick = catching(Intent.ACTION_GET_CONTENT)
        val all = listOf(list, settings, save, link, pick)
        fun askForEach() = listOf(
            ask("switchServer"),
            ask("pushSettings"),
            ask("saveStart", "{name: 'a', mime: 'a/b', size: 1}"),
        ).map { it.opt("error") }

        // For some seconds after a tap a page may follow links and open the picker.
        tap("#pad")
        scenario.moveToState(Lifecycle.State.CREATED)
        assertEquals("true", run("navigator.userActivation.isActive"))
        run("document.querySelector('#file').click(); document.querySelector('#link').click(); 1")
        assertEquals(listOf<Any?>("failed", "failed", "failed"), askForEach())
        Thread.sleep(500)
        assertEquals(listOf(0, 0, 0, 0, 0), all.map { it.size })

        scenario.moveToState(Lifecycle.State.RESUMED)
        tap("#link")
        Shown.await("the link opened nothing") { link.firstOrNull() }
        tap("#file")
        Shown.await("no picker") { pick.firstOrNull() }
        assertEquals(listOf<Any?>(null, null, "cancelled"), askForEach())
        assertEquals(listOf(1, 1, 1, 1, 1), all.map { it.size })
    }

    @Test
    fun aFormSentToAnotherServerLeavesNoPageOfItInTheWindow() {
        answering(200, "<title>evil</title>evil", "Content-Type: text/html").use { evil ->
            val forms = listOf("", "x@", "x:y@").joinToString("") {
                "<form method=post action='http://${it}127.0.0.1:${evil.port}/'></form>"
            }
            show(reframe("/" to bridged(forms)))
            for (form in 0..2) {
                awaitTitle("bridged")
                run("document.forms[$form].submit(); 1")
                awaitNotice("sends the phone on to http://127.0.0.1:${evil.port}.")
                assertEquals(View.INVISIBLE, onWebView { it.visibility })
                assertEquals(form + 1, evil.seen.count { it.startsWith("POST / ") })
                Shown.click(Shown.app("page_again"))
            }
            awaitTitle("bridged")
        }
    }

    @Test
    fun aMessageOfThePageCannotEndTheApp() {
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        // The main thread's stack is a large one.
        run("reframeAndroid.postMessage('{\"id\":1,\"type\":' + '['.repeat(500000)); 1")
        assertEquals("unknown_type", ask("x").get("error"))
    }

    @Test
    fun theLastMessagesOfAPageDoNotCountForTheNextServer() {
        val first = show(reframe("/" to bridged()))
        val quiet = save(reframe("/" to html("<title>quiet</title>")), certificate)
        assertEquals("the test begins in the light theme", Configuration.UI_MODE_NIGHT_NO, context.nightMode())
        repeat(5) { round ->
            awaitTitle("bridged")
            run("setInterval(() => tell('theme', { dark: true }), 5); 1")
            Shown.await("the page is not heard") { if (background() == context.getColor(R.color.page_dark)) true else null }
            onScreen { screen ->
                // Messages wait in front of the switch, and what they lead to comes behind it.
                Thread.sleep(200)
                Handler(Looper.getMainLooper()).post {
                    instrumentation.callActivityOnNewIntent(screen, WebActivity.intent(context, quiet.id))
                }
            }
            awaitTitle("quiet")
            assertEquals("round $round", context.getColor(R.color.page_light), background())
            context.startActivity(MainActivity.openIntent(context, first.id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun awaitState(state: Lifecycle.State, otherwise: String) {
        // The scenario throws while the activity is between two states.
        fun now() = try { scenario.state } catch (_: NullPointerException) { null }
        Shown.await({ "$otherwise: ${now()}" }) { if (now() == state) true else null }
    }

    private fun Context.nightMode() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK

    private fun background() = onWebView { (it.parent as View).background.let { b -> (b as ColorDrawable).color } }

    @Test
    fun theShortcutsOfTheIconKeepThePageWithItsEdits() {
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        run("window.edit = 'kept'; 1")
        val shortcuts = context.getSystemService(ShortcutManager::class.java)
        // With the flags that Android starts it with.
        val manage = shortcuts.manifestShortcuts.single().intent!!
        assertTrue(manage.flags and Intent.FLAG_ACTIVITY_CLEAR_TASK != 0)
        for (times in 1..2) {
            context.startActivity(manage)
            Shown.await(Shown.app("server_open"))
            // Once more, while the list is there: it does not open a second time.
            if (times == 2) context.startActivity(manage)
            Thread.sleep(1_000)
            Shown.back()
            Shown.awaitGone(Shown.app("server_open"))
            awaitRun("\"kept\"", "window.edit")
        }
        Shown.back()
        setAside()
        context.startActivity(shortcuts.dynamicShortcuts.single().intent!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        awaitState(Lifecycle.State.RESUMED, "the app does not come back")
        awaitRun("\"kept\"", "window.edit")
    }

    @Test
    fun aChangeOfThePhoneOrTheWindowKeepsThePage() {
        show(reframe("/" to bridged("<input id=field>")))
        awaitTitle("bridged")
        run("document.querySelector('#field').value = 'typed'")
        var screen: Activity? = null
        scenario.onActivity { screen = it }
        fun width() = run("innerWidth")!!.toInt()

        undo.add("cmd uimode night no")
        // The emulator's Android 10 has night mode locked.
        if ("yes" in Shown.shell("cmd uimode night yes")) {
            awaitRun("true", "matchMedia('(prefers-color-scheme: dark)').matches")
            Shown.shell("cmd uimode night no")
            awaitRun("false", "matchMedia('(prefers-color-scheme: dark)').matches")
        }

        undo.add("settings put system font_scale 1.0")
        Shown.shell("settings put system font_scale 1.3")
        Shown.await("the text did not grow") { if (onWebView { it.settings.textZoom } == 130) true else null }

        val upright = width()
        undo.add("wm density reset")
        Shown.shell("wm density ${context.resources.displayMetrics.densityDpi * 3 / 4}")
        Shown.await("the page is as wide as before") { if (width() > upright) true else null }
        Shown.shell("wm density reset")

        if (!isTablet) {
            scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
            awaitRun("true", "innerWidth > innerHeight")
            scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
            awaitRun("true", "innerWidth < innerHeight")
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            undo.add("cmd locale set-app-locales ${context.packageName} --locales ''")
            Shown.shell("cmd locale set-app-locales ${context.packageName} --locales ar")
            Shown.await("still from left to right") {
                var direction = 0
                scenario.onActivity { direction = it.resources.configuration.layoutDirection }
                if (direction == View.LAYOUT_DIRECTION_RTL) true else null
            }
        }
        assertEquals("\"typed\"", run("document.querySelector('#field').value"))
        scenario.onActivity { assertTrue("the screen was made again", it === screen) }
    }

    @Test
    fun theScreenShowsThePhonesThemeUntilThePageNamesItsOwn() {
        fun lightIcons(): Boolean {
            var light = false
            scenario.onActivity {
                @Suppress("DEPRECATION")
                light = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    it.window.insetsController!!.systemBarsAppearance == 0
                } else {
                    it.window.decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR == 0
                }
            }
            return light
        }
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        assertEquals("the test begins in the light theme", Configuration.UI_MODE_NIGHT_NO, context.nightMode())
        assertEquals(context.getColor(R.color.page_light), background())
        assertEquals(false, lightIcons())
        run("tell('theme', { dark: true })")
        Shown.await("the icons stay dark") { if (lightIcons()) true else null }
        assertEquals(context.getColor(R.color.page_dark), background())
        run("tell('theme', { dark: false })")
        Shown.await("the icons stay light") { if (!lightIcons()) true else null }
    }

    @Test
    fun aServerWithoutAPageGetsAScreenOfTheApp() {
        val gateway = TlsSite.Reply("text/html", "<title>chromium</title>bad gateway".toByteArray(), 502)
        val site = reframe("/" to gateway)
        val server = show(site)
        awaitNotice("answers with error 502")
        assertEquals("NAS", Shown.await(Shown.app("page_title")).text.toString())

        // Nobody answers.
        val good = site.answer
        val port = site.port
        site.close()
        Shown.click(Shown.app("page_again"))
        awaitNotice("No answer from 127.0.0.1:$port")

        Shown.click(Shown.app("page_servers"))
        Shown.await(Shown.app("add"))
        val back = site(certificate) { if (it == "/") bridged() else good(it) }
        onMain { book.edit(server.id, "NAS", Origin.parse(back.origin)!!, certificate.sha256) }
        Shown.back()
        awaitTitle("bridged")
        assertNull(Shown.find(Shown.app("page_message")))
        assertEquals("the error is no step back", false, canGoBack())
    }

    @Test
    fun aPageThatIsNotReframeIsNotShown() {
        val portal = html("<title>Welcome to the hotel</title>")
        open(save(site(certificate) { portal }, certificate))
        awaitNotice("not as a Reframe server")
        assertEquals(View.INVISIBLE, onWebView { it.visibility })
    }

    @Test
    fun anOlderServerWithoutTheBridgeIsShown() {
        val site = reframe("/" to html("<title>old</title>"))
        show(site)
        awaitTitle("old")
        Shown.await("not looked at") { if ("/api/health" in site.requests) true else null }
        Thread.sleep(500)
        assertNull(Shown.find(Shown.app("page_message")))
    }

    @Test
    fun anOlderPageStaysWhenTheServerCannotBeAskedWhatItIs() {
        val site = site(certificate) { path ->
            if (path == "/api/health") throw IOException("no answer")
            html("<title>old</title>")
        }
        show(site)
        awaitTitle("old")
        Shown.await("the app did not ask") { if ("/api/health" in site.requests) true else null }
        Thread.sleep(2_000)
        assertNull(Shown.find(Shown.app("page_message")))
    }

    @Test
    fun anOpenPageStaysWhenItsServerGoes() {
        val site = reframe("/" to bridged())
        show(site)
        awaitTitle("bridged")
        site.close()
        run("window.got = 0; fetch('/x').catch(() => { got = 1 })")
        awaitRun("1", "got")
        scenario.moveToState(Lifecycle.State.CREATED)
        scenario.moveToState(Lifecycle.State.RESUMED)
        assertNull(Shown.find(Shown.app("page_message")))
        // But a page that loads itself again is gone.
        run("location.reload()")
        awaitNotice("No answer from")
    }

    @Test
    fun aPageWhoseProcessDiesIsLoadedOnceAndNotAgainAndAgain() {
        val site = reframe("/" to bridged(), "/queue" to bridged())
        show(site)
        awaitTitle("bridged")
        run("history.pushState({}, '', '/queue')")
        Shown.await("the app does not see it") { if (onWebView { it.url!! }.endsWith("/queue")) true else null }
        fun die() = scenario.onActivity { webView(it.window.decorView)!!.loadUrl("chrome://crash") }
        die()
        Shown.await("it was not loaded again") { if ("/queue" in site.requests) true else null }
        awaitTitle("bridged")
        die()
        awaitNotice("ended twice")
        assertEquals(1, site.requests.count { it == "/queue" })
        Shown.click(Shown.app("page_again"))
        awaitTitle("bridged")
        assertNull(Shown.find(Shown.app("page_message")))
    }

    @Test
    fun theViewThatWasOpenComesBackWithoutThePagesOldState() {
        val site = reframe("/" to bridged(), "/queue" to bridged())
        show(site)
        awaitTitle("bridged")
        run("history.pushState({}, '', '/queue?secret=1#x')")
        awaitRun("\"/queue\"", "location.pathname")
        scenario.recreate()
        awaitTitle("bridged")
        assertEquals("\"${site.origin}/queue\"", run("location.href"))
        assertEquals(listOf("/", "/queue"), site.requests.filter { "favicon" !in it })
    }

    @Test
    fun aStartAfterTheProcessEndedKeepsTheAcceptedCertificateAndSeesAnother() {
        // From its cache WebView would show a page without a connection, and so without a certificate.
        val cached = TlsSite.Reply("text/html", BRIDGED, headers = listOf("Cache-Control: max-age=3600"))
        val site = site(certificate) { cached }
        val server = save(site, certificate)
        open(server)
        awaitTitle("bridged")
        scenario.close()

        afterTheProcessEnded(site)
        open(server)
        awaitTitle("bridged")
        Thread.sleep(500)
        assertNull(Shown.find(Shown.YES))
        assertEquals(2, site.requests.count { it == "/" })
        assertEquals(certificate.sha256, book.store.find(server.id)!!.certificate)
        scenario.close()

        val another = TestCertificate("another")
        site.certificate = another
        afterTheProcessEnded(site)
        open(server)
        assertEquals(fingerprintText(another.sha256), Shown.await(Shown.app("fingerprint")).text.toString())
        assertEquals(fingerprintText(certificate.sha256), Shown.await(Shown.app("fingerprint_old")).text.toString())
        Shown.click(Shown.NO)
    }

    /** What the app knows of certificates is in memory. */
    private fun afterTheProcessEnded(site: TlsSite) {
        site.dropConnections()
        val field = PageTrust::class.java.getDeclaredField("reported").apply { isAccessible = true }
        (field.get(null) as MutableSet<*>).clear()
    }

    /** Out of the app, with the page as it was. */
    private fun setAside() {
        awaitState(Lifecycle.State.CREATED, "the app is still there")
        assertTrue(Shown.packageOnTop() != context.packageName)
    }

    @Test
    fun backClosesWhatIsOpenThenGoesBackThenLeaves() {
        val site = reframe("/" to bridged("<button id=next onclick=\"history.pushState({}, '', '/queue')\">next</button>"))
        show(site)
        awaitTitle("bridged")
        ask("hello", "{bridge: 1}")
        tap("#next")
        awaitRun("\"/queue\"", "location.pathname")
        run("window.sheet = true; tell('overlay', { open: true })")
        awaitRun("1", "1")
        Shown.back()
        awaitRun("[\"back\"]", "notices")
        awaitRun("false", "sheet")
        awaitRun("\"/queue\"", "location.pathname")
        Shown.back()
        awaitRun("\"/\"", "location.pathname")
        assertEquals("[\"back\"]", run("notices"))
        run("window.edit = 'kept'")
        Shown.back()
        setAside()
        context.startActivity(
            MainActivity.openIntent(context, book.store.servers().single().id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        awaitState(Lifecycle.State.RESUMED, "the app does not come back")
        awaitRun("\"kept\"", "window.edit")
    }

    @Test
    fun aPageThatDoesNotAnswerBackTrapsNobody() {
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        ask("hello", "{bridge: 1}")
        run("reframeAndroid.onmessage = null; tell('overlay', { open: true }); 1")
        run("setTimeout(() => { while (true); }, 300); 1")
        Thread.sleep(600)
        Shown.back()
        left()
    }

    @Test
    fun aNewPageHasNoOverlayOfTheOneBefore() {
        // The server went back to a version without the bridge.
        val site = reframe("/" to bridged(), "/old" to html("<title>old</title>"))
        show(site)
        awaitTitle("bridged")
        ask("hello", "{bridge: 1}")
        run("tell('overlay', { open: true }); location.replace('/old'); 1")
        awaitTitle("old")
        scenario.onActivity { activity ->
            val back = WebActivity::class.java.getDeclaredField("back").apply { isAccessible = true }
            assertEquals(BackStep.LEAVE, (back.get(activity) as BackState).press(history = false))
        }
        Shown.back()
        setAside()
    }

    @Test
    fun theLargeViewTurnsTheScreenAndBackEndsIt() {
        undo.add("settings put system accelerometer_rotation 1")
        Shown.shell("settings put system accelerometer_rotation 0")
        // Android's own hint about the full screen would take the first Back.
        Shown.shell("settings put secure immersive_mode_confirmations confirmed")
        show(reframe("/" to bridged("<button id=large onclick=\"document.documentElement.requestFullscreen()\">x</button>")))
        awaitTitle("bridged")
        tap("#large")
        awaitRun("true", "document.fullscreenElement !== null")
        if (!isTablet) awaitRun("true", "innerWidth > innerHeight")
        Shown.await("the hidden bars still take room") {
            onWebView { view -> (view.parent as View).run { paddingLeft + paddingTop + paddingRight + paddingBottom == 0 || rootWindowInsets.displayCutout != null } }
                .takeIf { it }
        }
        Shown.back()
        awaitRun("true", "document.fullscreenElement === null")
        scenario.onActivity {
            assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, it.requestedOrientation)
        }
        if (!isTablet) awaitRun("true", "innerWidth < innerHeight")
        assertEquals(Lifecycle.State.RESUMED, scenario.state)
    }

    @Test
    fun aFileOfThePageIsSavedWhereTheUserWants() {
        val target = emptyFile("saved.json")
        val caught = catching(Intent.ACTION_CREATE_DOCUMENT, Intent().setData(target))
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        val bytes = ByteArray(300_000) { (it * 7).toByte() }
        val file = ask("saveStart", "{name: 'dir/My preset.json', mime: 'application/json', size: ${bytes.size}}").getInt("file")
        assertEquals("My preset.json", caught.single().getStringExtra(Intent.EXTRA_TITLE))
        assertEquals("application/json", caught.single().type)
        for (at in bytes.indices step 192_000) {
            val part = Base64.getEncoder().encodeToString(bytes.copyOfRange(at, minOf(at + 192_000, bytes.size)))
            assertEquals(true, ask("saveChunk", "{file: $file, data: '$part'}").get("ok"))
        }
        assertEquals(true, ask("saveEnd", "{file: $file}").get("ok"))
        val saved = context.contentResolver.openInputStream(target)!!.use { it.readBytes() }
        assertTrue(bytes.contentEquals(saved))
        assertFalse(SavedDocument(context.contentResolver, target).isEmpty())
    }

    @Test
    fun aPageThatGoesAwayUnderTheSaveScreenLeavesNoFile() {
        show(reframe("/" to bridged(), "/old" to html("<title>old</title>")))
        awaitTitle("bridged")
        val name = "reframe-${System.nanoTime()}.json"
        run("ask('saveStart', { name: '$name', mime: 'application/json', size: 5 }); 1")
        val title = Shown.await("no Save screen") { Shown.editable() }
        assertEquals(name, title.text.toString())
        run("location.replace('/old'); 1")
        awaitTitle("old")
        Shown.click(Shown.YES)
        // The screen comes back with the file that Android has made.
        awaitState(Lifecycle.State.RESUMED, "the app does not come back")
        Shown.await("the empty file stays") { if (name in Shown.shell("ls /sdcard/Download")) null else true }
    }

    @Test
    fun anUploadAndAFileUnderWayEndWhileTheAppIsOutOfSight() {
        val target = emptyFile("behind.bin")
        val chosen = catching(Intent.ACTION_CREATE_DOCUMENT, Intent().setData(target))
        val site = reframe("/" to bridged(), "/upload" to TlsSite.Reply("text/plain", ByteArray(0)))
        show(site)
        awaitTitle("bridged")
        run(
            """
            window.done = [];
            (async () => {
              const part = 'A'.repeat(256000);
              const { file } = await ask('saveStart', { name: 'a.bin', mime: 'a/b', size: 30 * 192000 });
              for (let i = 0; i < 30; i++) await ask('saveChunk', { file, data: part });
              const end = await ask('saveEnd', { file });
              done.push(`saved ${'$'}{end.ok}, hidden ${'$'}{document.hidden}`);
            })();
            (async () => {
              for (let i = 0; i < 30; i++) await fetch('/upload', { method: 'POST', body: 'x'.repeat(200000) });
              done.push(`sent, hidden ${'$'}{document.hidden}`);
            })();
            1
            """,
        )
        Shown.await("no Save screen") { chosen.firstOrNull() }
        scenario.moveToState(Lifecycle.State.CREATED)
        awaitRun("[\"saved true, hidden true\",\"sent, hidden true\"]", "done.sort()")
        assertEquals(Lifecycle.State.CREATED, scenario.state)
        assertEquals(30, site.requests.count { it == "/upload" })
        val saved = context.contentResolver.openInputStream(target)!!.use { it.readBytes().size }
        assertEquals(30 * 192_000, saved)
        scenario.moveToState(Lifecycle.State.RESUMED)
    }

    @Test
    fun aCancelledSaveScreenIsSaidToThePage() {
        catching(Intent.ACTION_CREATE_DOCUMENT)
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        assertEquals("cancelled", ask("saveStart", "{name: 'a', mime: 'a/b', size: 1}").get("error"))
    }

    /** A new file in *Downloads*, which this app may read and write. */
    private fun emptyFile(name: String): Uri {
        val values = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, "${System.nanoTime()}-$name") }
        return context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!.also(files::add)
    }

    @Test
    fun theFilesOfThePickerReachThePage() {
        val picked = listOf("one", "two").map { text ->
            emptyFile("$text.ass").also { uri ->
                context.contentResolver.openOutputStream(uri)!!.use { it.write(text.toByteArray()) }
            }
        }
        val several = Intent().apply {
            clipData = ClipData.newRawUri(null, picked[0]).apply { addItem(ClipData.Item(picked[1])) }
        }
        val page = bridged(
            "<style>input { display: block; margin: 30px }</style><script>window.texts = null;" +
                "async function read(field) { const all = [];" +
                "for (const file of field.files) all.push(await file.text()); texts = all }</script>" +
                "<input id=many type=file multiple onchange='read(this)' oncancel='texts = []'>" +
                "<input id=json type=file accept='.json,application/json' onchange='read(this)' oncancel='texts = []'>",
        )
        show(reframe("/" to page))
        awaitTitle("bridged")

        val many = catching(Intent.ACTION_GET_CONTENT, several)
        tap("#many")
        awaitRun("[\"one\",\"two\"]", "texts")
        assertEquals(true, many.single().getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
        assertEquals("*/*", many.single().type)
        monitors.forEach(instrumentation::removeMonitor)

        // A picker must not make the app send its own files.
        val own = Uri.fromFile(File(context.noBackupFilesDir, "servers.json"))
        val one = catching(Intent.ACTION_GET_CONTENT, Intent().setData(own))
        run("texts = null")
        tap("#json")
        Shown.await("no picker") { one.firstOrNull() }
        assertEquals("application/json", one.single().type)
        assertEquals(false, one.single().getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, true))
        Thread.sleep(500)
        assertEquals("0", run("document.querySelector('#json').files.length"))
        // The next tap opens it again.
        tap("#json")
        Shown.await("no second picker") { one.getOrNull(1) }
    }

    @Test
    fun aDownloadWithoutTheBridgeIsNotSilent() {
        show(reframe("/" to html("<a id=save download=a.json href='data:application/json,{}'>save</a><title>old</title>")))
        awaitTitle("old")
        val said = CopyOnWriteArrayList<String>()
        val automation = instrumentation.uiAutomation
        automation.setOnAccessibilityEventListener { event ->
            // The class of a toast's event is another one on each Android.
            if (event.eventType == AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) said.addAll(event.text.map { it.toString() })
        }
        try {
            tap("#save")
            Shown.await("no word about it") { said.firstOrNull { "cannot save this file" in it } }
        } finally {
            automation.setOnAccessibilityEventListener(null)
        }
    }

    @Test
    fun thePageGetsNoPermissionAndNoFileOfThePhone() {
        show(reframe("/" to bridged()))
        awaitTitle("bridged")
        run(
            "window.got = {}; navigator.mediaDevices.getUserMedia({ video: true }).then(() => got.camera = 'yes', (e) => got.camera = e.name);" +
                "navigator.geolocation.getCurrentPosition(() => got.place = 'yes', (e) => got.place = 'code ' + e.code); 1",
        )
        awaitRun("\"NotAllowedError\"", "got.camera")
        awaitRun("\"code 1\"", "got.place")
        val settings = onWebView { listOf(it.settings.allowFileAccess, it.settings.allowContentAccess) }
        assertEquals(listOf(false, false), settings)
    }

    @Test
    fun aDialogOfThePageHasTheServersNameAndAnEditIsAskedAbout() {
        show(reframe("/" to bridged("<button id=edit onclick=\"window.addEventListener('beforeunload', (e) => e.preventDefault())\">e</button>")))
        awaitTitle("bridged")
        run("window.mark = 1; setTimeout(() => { window.said = confirm('Sure?') }); 1")
        Shown.await(Shown.YES)
        assertEquals("NAS", Shown.await("android:id/alertTitle").text.toString())
        assertEquals("Sure?", Shown.await("android:id/message").text.toString())
        Shown.click(Shown.YES)
        awaitRun("true", "window.said")
        Shown.awaitGone(Shown.YES)

        tap("#edit")
        run("setTimeout(() => location.reload()); 1")
        assertEquals("Stay", Shown.await(Shown.NO).text.toString())
        Shown.back()
        Shown.awaitGone(Shown.NO)
        awaitRun("1", "window.mark")
        run("setTimeout(() => location.reload()); 1")
        Shown.click(Shown.YES)
        awaitRun("true", "window.mark === undefined && document.title === 'bridged'")
    }

    @Test
    fun theKeyboardMakesThePageSmaller() {
        undo.add("settings put secure show_ime_with_hard_keyboard 0")
        Shown.shell("settings put secure show_ime_with_hard_keyboard 1")
        val page = bridged("<style>input { position: fixed; bottom: 60px; left: 40px }</style><input id=field>")
        show(reframe("/" to page))
        awaitTitle("bridged")
        val before = run("innerHeight")!!.toInt()
        Shown.await("the page keeps its height") {
            // The setting reaches the keyboard a little later.
            tap("#field")
            Thread.sleep(1_500)
            if (run("innerHeight")!!.toInt() < before - 100) true else null
        }
        val scale = context.resources.displayMetrics.density
        val field = run("document.querySelector('#field').getBoundingClientRect().bottom")!!.toFloat() * scale
        val height = onWebView { it.height }
        assertTrue("the field is at $field of $height", field <= height + 2)
        Shown.back()
        awaitRun("$before", "innerHeight")
        assertEquals(Lifecycle.State.RESUMED, scenario.state)
    }

    @Test
    fun theListOverAPageGivesTheSamePageBackUnlessItsLoginIsGone() {
        val site = reframe("/" to bridged())
        val server = show(site)
        awaitTitle("bridged")
        run("window.mark = 1")

        fun openList() {
            assertTrue(ask("switchServer").getBoolean("ok"))
            Shown.await(Shown.app("server_open"))
        }
        openList()
        Shown.click(Shown.app("server_open"))
        Shown.awaitGone(Shown.app("server_open"))
        assertEquals("1", run("window.mark"))
        openList()
        Shown.back()
        Shown.awaitGone(Shown.app("server_open"))
        assertEquals("1", run("window.mark"))

        openList()
        onMain {
            book.edit(server.id, "NAS", Origin.parse("https://elsewhere.example")!!, null)
            book.edit(server.id, "NAS", server.origin, certificate.sha256)
        }
        Shown.back()
        awaitRun("true", "window.mark === undefined && document.title === 'bridged'")
    }

    @Test
    fun theOtherServerOfTheListTakesThePlaceOfThePage() {
        show(reframe("/" to html("<title>one</title>")))
        awaitTitle("one")
        val other = save(reframe("/" to html("<title>two</title>")), certificate)
        context.startActivity(MainActivity.openIntent(context, other.id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        awaitTitle("two")
        assertEquals(other.id, book.store.last()!!.id)
        assertEquals(false, canGoBack())
    }

    /** Opens the list over the page of the first server, and removes that server there. */
    private fun removeTheOpenOne(server: Server) {
        assertTrue(ask("switchServer").getBoolean("ok"))
        // The first row.
        Shown.click(Shown.app("server_more"))
        // A finger misses a row of a menu that still opens.
        var before: Rect? = null
        val row = Shown.await("no menu at rest") {
            Shown.withText("Remove")?.takeIf { found ->
                val now = Rect().also(found::getBoundsInScreen)
                (now == before).also { before = now }
            }
        }
        Shown.tap(row)
        Shown.click(Shown.YES)
        Shown.await("the server was not removed") { if (book.store.find(server.id) == null) true else null }
        // Only a screen that was stopped starts again before it hears of the other server.
        Shown.await("the page's screen was not stopped") {
            onMain { ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.STOPPED).firstOrNull { it is WebActivity } }
        }
        // *Back* has its new meaning once the list is drawn again, just after the removal.
        val left = book.store.servers().size
        Shown.await("the list still has the server") { if (Shown.count(Shown.app("server_open")) == left) true else null }
    }

    @Test
    fun anotherServerOpensAfterTheOneOfThePageWasRemoved() {
        val removed = show(reframe("/" to bridged()))
        awaitTitle("bridged")
        val other = save(reframe("/" to html("<title>two</title>")), certificate)
        removeTheOpenOne(removed)
        Shown.click(Shown.app("server_open"))
        awaitTitle("two")
        assertEquals(other.id, book.store.last()!!.id)
    }

    @Test
    fun backOpensTheOnlyServerThatIsLeft() {
        val removed = show(reframe("/" to bridged()))
        awaitTitle("bridged")
        val other = save(reframe("/" to html("<title>two</title>")), certificate)
        removeTheOpenOne(removed)
        Shown.back()
        awaitTitle("two")
        assertEquals(other.id, book.store.last()!!.id)
    }

    @Test
    fun backAsksForAChoiceOnceWhenSeveralServersAreLeft() {
        val removed = show(reframe("/" to bridged()))
        awaitTitle("bridged")
        val site = reframe("/" to html("<title>two</title>"))
        repeat(2) { save(site, certificate) }
        removeTheOpenOne(removed)
        Shown.back()
        Thread.sleep(1_000)
        Shown.await(Shown.app("server_open"))
        assertEquals(null, book.store.last())
        Shown.back()
        Shown.await("the app was not left") { if (Shown.packageOnTop() != context.packageName) true else null }
    }

    @Test
    fun theListShowsTheLicences() {
        onMain { book.add("NAS", Origin.parse("http://nas")!!) }
        context.startActivity(
            MainActivity.listIntent(context).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
        )
        Shown.click(Shown.app("licences"))
        val text = Shown.await(Shown.app("notices")).text
        assertTrue("androidx.webkit:webkit" in text && "Apache License" in text)
        Shown.back()
        Shown.await(Shown.app("licences"))
        Shown.back()
    }

    private companion object {
        val BRIDGED = "<!doctype html>$VIEWPORT<script>$BRIDGE</script><title>bridged</title>".toByteArray()
    }
}
