package hu.petidev.reframe.android.web

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsetsController
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.webkit.WebViewCompat
import hu.petidev.reframe.android.BuildConfig
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.app
import hu.petidev.reframe.android.keepClearOfBars
import hu.petidev.reframe.android.push.Notifications
import hu.petidev.reframe.android.push.PushScreen
import hu.petidev.reframe.android.push.Way as PushWay
import hu.petidev.reframe.android.push.WayDialog
import hu.petidev.reframe.android.servers.Address
import hu.petidev.reframe.android.servers.CheckResult
import hu.petidev.reframe.android.servers.Failure
import hu.petidev.reframe.android.servers.Message
import hu.petidev.reframe.android.servers.Server
import hu.petidev.reframe.android.servers.message
import java.io.IOException
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/** One server's web UI on the whole screen, or why there is none. */
class WebActivity : Activity(), PageEvents, PageHost, PagePush, PushScreen {
    private enum class State { LOADING, OPEN, FAILED }

    private val handler = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private val saving = Saving(
        choose = { name, mime -> startForResult(saveIntent(name, mime), SAVE) },
        work = work,
        main = { handler.post(it) },
        later = { millis, task -> handler.postDelayed(task, millis) },
    )
    private val bridge = Bridge(this, saving, this, BuildConfig.VERSION_NAME)
    private val back = BackState()

    private var frame: FrameLayout? = null
    private var largeView: LargeView? = null
    private var serverId: String? = null
    private var page: WebPage? = null
    private var opened: Server? = null
    private var isShown = false
    private var state = State.LOADING

    /** Shown in place of a page. Null while there is one, and while the wait for it is short. */
    private var notice: View? = null
    private var reason: Message? = null

    /** The page's theme, once it has named one. */
    private var pageDark: Boolean? = null

    /** The view to open: the one that was open when Android ended the page. */
    private var path = "/"

    /** Where a tapped notification leads. Null once the page was sent there. */
    private var wanted: String? = null
    private var lastDeath: Long? = null
    private var check: Thread? = null
    private var chosenFiles: ValueCallback<Array<Uri>>? = null
    private var backCallback: OnBackInvokedCallback? = null

    /** Whether this is the screen that the user works in: not so in a split screen beside another app. */
    private var isOnTop = false

    /** Whether nothing lies over the page. A page goes on out of sight, and must not open anything there. */
    private var isInFront = false

    /** The page asks for the state of its notifications as soon as somebody is signed in. */
    private var isSignedIn = false
    private var permissionAnswer: ((String?) -> Unit)? = null
    private var wayDialog: WayDialog? = null

    /** When the user last said no to [wayDialog]. Null once the page was touched after it. */
    private var wayRefusal: Long? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android starts a screen that it ended with its first intent, not with the last one.
        serverId = savedInstanceState?.getString(STATE_SERVER) ?: intent.getStringExtra(EXTRA_SERVER)
        path = savedInstanceState?.getString(STATE_PATH) ?: "/"
        if (savedInstanceState == null) wanted = intent.wanted()
        if (app.book.store.find(serverId) == null) {
            startActivity(MainActivity.listIntent(this))
            finish()
            return
        }
        drawBehindBars()
        if (!Profiles.supported(this)) {
            showOldWebView()
            return
        }
        app.screens.add(this)
        val frame = FrameLayout(this)
        this.frame = frame
        largeView = LargeView(this, frame)
        setContentView(frame)
        frame.makeRoomForPage(Profiles.majorOf(Profiles.webViewVersion(this)) >= SAFE_AREAS)
        showColours()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        serverId = intent.getStringExtra(EXTRA_SERVER)
        wanted = intent.wanted()
        follow()
        askAgain()
    }

    /** The user opened the server again after a no to its certificate. */
    private fun askAgain() {
        val page = page ?: return
        if (!page.hasRefused || page.isAsking) return
        if (state == State.OPEN) page.checkCertificate() else load()
    }

    private fun Intent.wanted(): String? = if (getBooleanExtra(EXTRA_QUEUE, false)) "/queue" else null

    override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
        super.onTopResumedActivityChanged(isTopResumedActivity)
        isOnTop = isTopResumedActivity
    }

    override fun onStart() {
        super.onStart()
        isShown = true
        follow()
        page?.view?.onResume()
    }

    // The list lies over this screen: the server under it can change or go. After a quick way
    // back this screen was only paused, never stopped.
    override fun onResume() {
        super.onResume()
        isInFront = true
        follow()
    }

    override fun onPause() {
        isInFront = false
        super.onPause()
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        wayRefusal = null
    }

    override fun onStop() {
        page?.keepLogin()
        // JavaScript goes on: an upload and a file that is being saved end by themselves.
        page?.view?.onPause()
        isShown = false
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_SERVER, serverId)
        // Not the WebView's own state: it brings a page back without a connection, and so without a
        // look at the certificate.
        outState.putString(STATE_PATH, page?.path ?: path)
    }

    override fun onDestroy() {
        app.screens.remove(this)
        closePage()
        work.shutdown()
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    /** Shows the server as the list has it: the same page, or a new one. */
    private fun follow() {
        if (isFinishing) return
        val server = app.book.store.find(serverId)
        if (server == null) {
            // onStart comes before onNewIntent, which can name another server than the removed one.
            if (isInFront) finish()
            return
        }
        try {
            app.book.store.setLast(server.id)
        } catch (_: IOException) {
            // The next start opens another server: not worth a message.
        }
        if (frame == null) return
        if (page?.fits(server) == true) {
            goWhereWanted()
            return
        }
        val before = opened
        if (before != null && (before.id != server.id || before.origin != server.origin)) {
            path = "/"
            pageDark = null
            lastDeath = null
        } else if (page == null && state == State.FAILED && wanted == null) {
            // Its page died twice: only *Try again* or a tapped notification opens it.
            return
        }
        closePage()
        openPage(server)
    }

    private fun openPage(server: Server) {
        val page = WebPage(this, server, this)
        this.page = page
        opened = server
        frame!!.addView(page.view, 0, matchParent())
        showColours()
        page.view.requestFocus()
        path = wanted ?: path
        wanted = null
        load()
    }

    /** The page that is open is told, and not loaded again: it can have edits. */
    private fun goWhereWanted() {
        val to = wanted ?: return
        val page = page ?: return
        if (state != State.OPEN) {
            wanted = null
            path = to
            if (!page.isAsking) load()
        } else if (isSignedIn) {
            wanted = null
            bridge.notify("open", "path" to to)
        }
    }

    private fun closePage() {
        forgetPage()
        handler.removeCallbacksAndMessages(LOAD)
        chosenFiles = null
        val page = page ?: return
        this.page = null
        largeView?.remove()
        frame?.removeView(page.view)
        page.close()
    }

    /** The page in the window is over: what it had begun ends with it. */
    private fun forgetPage() {
        handler.removeCallbacksAndMessages(CHECK)
        check?.interrupt()
        check = null
        page?.let { app.push.closed(it.server.id) }
        wayDialog?.close()
        wayDialog = null
        bridge.newPage()
        newPage()
    }

    private fun load() {
        val page = page ?: return
        state = State.LOADING
        reason = null
        page.view.visibility = View.VISIBLE
        page.load(path)
        handler.removeCallbacksAndMessages(LOAD)
        // Many servers answer at once: no word about a wait that nobody notices.
        if (notice != null) showNotice() else handler.postDelayed(::showNotice, LOAD, WAIT_MILLIS)
        handler.postDelayed({ if (!page.isAsking) giveUp(page) }, LOAD, LIMIT_MILLIS)
        updateBack()
    }

    private fun giveUp(page: WebPage) {
        page.view.stopLoading()
        fail(Failure.NoAnswer)
    }

    private fun fail(failure: Failure) {
        val origin = page?.server?.origin ?: return
        fail(CheckResult.Failed(origin, failure).message())
    }

    private fun fail(why: Message) {
        forgetPage()
        handler.removeCallbacksAndMessages(LOAD)
        state = State.FAILED
        reason = why
        largeView?.leave()
        // Chromium's own error page is in it.
        page?.view?.visibility = View.INVISIBLE
        showNotice()
        updateBack()
    }

    private fun tryAgain() {
        val server = app.book.store.find(serverId) ?: return
        // The page's process can have ended, and the view with it.
        if (page == null) openPage(server) else load()
    }

    @SuppressLint("InflateParams")
    private fun showNotice() {
        val frame = frame ?: return
        val server = app.book.store.find(serverId) ?: return
        hideNotice()
        val view = layoutInflater.inflate(R.layout.screen_no_page, frame, false)
        view.keepClearOfBars()
        val why = reason
        view.findViewById<TextView>(R.id.page_title).text = server.name
        view.findViewById<TextView>(R.id.page_message).text =
            why?.text(this) ?: getString(R.string.connecting, server.origin.authority)
        view.findViewById<View>(R.id.page_progress).visibility = if (why == null) View.VISIBLE else View.GONE
        view.findViewById<View>(R.id.page_again).apply {
            visibility = if (why == null) View.GONE else View.VISIBLE
            setOnClickListener { tryAgain() }
        }
        view.findViewById<View>(R.id.page_servers).setOnClickListener { switchServer() }
        notice = view
        frame.addView(view, matchParent())
        showColours()
    }

    private fun hideNotice() {
        frame?.removeView(notice ?: return)
        notice = null
        showColours()
    }

    private fun matchParent() =
        FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

    // The page

    override fun pageStarted() {
        // An error page of WebView starts, too.
        if (state == State.FAILED) return
        forgetPage()
        handler.removeCallbacksAndMessages(LOAD)
        state = State.OPEN
        hideNotice()
        updateBack()
    }

    override fun pageFinished() {
        handler.removeCallbacksAndMessages(CHECK)
        // A page that says hello while it loads can be heard a little later.
        if (!bridge.greeted) handler.postDelayed(::checkPage, CHECK, HELLO_MILLIS)
    }

    /** An old server's page says nothing over the bridge, and neither does a stranger's. */
    private fun checkPage() {
        val page = page ?: return
        if (state != State.OPEN || bridge.greeted || check != null) return
        val now = app.book.store.find(page.server.id) ?: return
        val address = Address(now.origin.scheme, now.origin.host, now.origin.port)
        check = thread(name = "page-check", isDaemon = true) {
            val result = try {
                app.serverCheck().check(address, now.acceptance)
            } catch (_: InterruptedException) {
                return@thread
            }
            val asked = Thread.currentThread()
            handler.post { if (check === asked) judge(result) }
        }
    }

    private fun judge(result: CheckResult) {
        val failure = (result as? CheckResult.Failed)?.failure ?: return
        if (state != State.OPEN || bridge.greeted) return
        when (failure) {
            // The page says itself that its connection is lost.
            Failure.NoAnswer, Failure.NotHttps, Failure.TlsFailed, is Failure.Untrusted -> Unit
            is Failure.NotReframe, Failure.HostRefused, Failure.ApiVersion, is Failure.Redirect -> fail(failure)
        }
    }

    override fun pageFailed(failure: Failure) = fail(failure)

    override fun pageDied() {
        val now = SystemClock.elapsedRealtime()
        val again = lastDeath.let { it != null && now - it < DEATH_MILLIS }
        lastDeath = now
        closePage()
        val server = app.book.store.find(serverId) ?: return
        if (again) {
            fail(Message(R.string.page_died))
        } else {
            state = State.LOADING
            // Out of sight it can wait: Android took the memory for something else.
            if (isShown) openPage(server)
        }
    }

    override fun pageMoved() {
        if (state == State.OPEN) page?.path?.let { path = it }
        updateBack()
    }

    override fun certificateAccepted() {
        // An open page asks the user first when it has edits.
        if (state == State.OPEN) page?.reload() else load()
    }

    override fun certificateRefused() {
        // An open page stays: the right certificate can come back, as after a stranger's Wi-Fi.
        val origin = page?.server?.origin ?: return
        if (state != State.OPEN) fail(Message(R.string.check_untrusted, listOf(origin.authority)))
    }

    override fun openOutside(url: String) {
        if (!isInFront || !mayOpenOutside(url)) return
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            say(R.string.no_app_for_link)
        }
    }

    override fun downloadWithoutBridge() = say(R.string.no_download)

    override fun enterLargeView(view: View, left: WebChromeClient.CustomViewCallback) {
        largeView?.enter(view, left)
        updateBack()
    }

    override fun leaveLargeView() {
        largeView?.remove()
        updateBack()
    }

    private fun say(text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    // The bridge

    override fun message(text: String, reply: (String) -> Unit) = bridge.receive(text, reply)

    override fun newPage() {
        back.newPage()
        saving.drop()
        isSignedIn = false
        updateBack()
    }

    override fun heard() = back.heard()

    override fun switchServer(): Boolean {
        if (!isInFront) return false
        startActivity(MainActivity.listIntent(this))
        return true
    }

    override fun theme(dark: Boolean) {
        pageDark = dark
        showColours()
    }

    override fun overlay(open: Boolean) {
        back.overlay(open)
        updateBack()
    }

    override fun backDone(handled: Boolean) {
        back.answered(handled, hasHistory).let(::go)
    }

    // Notifications

    override fun state(answer: Answer) {
        val id = page?.server?.id ?: return
        if (!isSignedIn) {
            isSignedIn = true
            app.push.opened(id)
            goWhereWanted()
        }
        app.push.state(id, answer)
    }

    override fun turnOn(publicKey: Any?, way: Any?, answer: Answer) {
        val id = page?.server?.id ?: return
        app.push.turnOn(id, publicKey, way, answer, ::askForWay, ::askForNotifications)
    }

    override fun registered(device: Any?, answer: Answer) {
        app.push.registered(page?.server?.id ?: return, device, answer)
    }

    override fun turnOff(answer: Answer) {
        app.push.turnOff(page?.server?.id ?: return, answer)
    }

    override fun openSettings(answer: Answer) {
        if (!isInFront) return answer.failed("failed")
        try {
            startActivity(Notifications.settingsIntent(this))
            answer.ok()
        } catch (_: ActivityNotFoundException) {
            answer.failed("failed")
        }
    }

    override fun pushChanged(id: String) {
        if (isSignedIn && page?.server?.id == id) bridge.notify("pushChanged")
    }

    override fun isShowing(id: String): Boolean =
        isOnTop && state == State.OPEN && isSignedIn && page?.server?.id == id

    private fun askForWay(way: PushWay, done: (String?) -> Unit) {
        if (!isInFront) return done("failed")
        // The page can turn off what it asked for while the question about it is still open.
        if (wayDialog != null) return done("busy")
        // Else a page that asks again and again could hold the user.
        val since = wayRefusal?.let { SystemClock.elapsedRealtime() - it }
        if (since != null && since < REFUSAL_MILLIS) return done("cancelled")
        wayDialog = WayDialog(this, way) { yes ->
            wayDialog = null
            wayRefusal = if (yes) null else SystemClock.elapsedRealtime()
            done(if (yes) null else "cancelled")
        }
    }

    private fun askForNotifications(done: (String?) -> Unit) {
        if (app.notifications.areOn()) return done(null)
        if (!isInFront) return done("failed")
        // Up to Android 12, and for a single channel, only Android's settings help.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        ) {
            return done("permission_blocked")
        }
        app.push.noteRefusal(shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
        permissionAnswer = done
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERMISSION)
    }

    override fun onRequestPermissionsResult(request: Int, permissions: Array<String>, results: IntArray) {
        super.onRequestPermissionsResult(request, permissions, results)
        if (request != PERMISSION) return
        val done = permissionAnswer ?: return
        permissionAnswer = null
        if (app.notifications.areOn()) return done(null)
        val canAsk = shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        done(app.push.noteRefusal(canAsk))
    }

    // Back

    private val hasHistory: Boolean get() = page?.view?.canGoBack() == true

    @Deprecated("Android 12 and older")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() = pressBack()

    private fun pressBack() {
        if (largeView?.isOpen == true) {
            largeView?.leave()
            updateBack()
        } else if (state == State.OPEN) {
            go(back.press(hasHistory))
        } else {
            finish()
        }
    }

    private fun go(step: BackStep?) {
        when (step) {
            BackStep.ASK_PAGE -> {
                bridge.notify("back")
                handler.removeCallbacksAndMessages(BACK)
                handler.postDelayed({ go(back.expired(hasHistory)) }, BACK, ANSWER_MILLIS)
            }
            BackStep.HISTORY -> page?.view?.goBack()
            BackStep.LEAVE -> moveTaskToBack(true)
            BackStep.END -> finish()
            null -> Unit
        }
        updateBack()
    }

    /**
     * From Android 13 on, *Back* comes through a callback. Without one, Android ends this screen, and
     * the edits in the page with it.
     */
    private fun updateBack() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val wanted = largeView?.isOpen == true || state == State.OPEN
        val current = backCallback
        if (wanted && current == null) {
            val callback = OnBackInvokedCallback(::pressBack)
            backCallback = callback
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
        } else if (!wanted && current != null) {
            onBackInvokedDispatcher.unregisterOnBackInvokedCallback(current)
            backCallback = null
        }
    }

    // Files

    override fun chooseFiles(params: WebChromeClient.FileChooserParams, chosen: ValueCallback<Array<Uri>>) {
        chosenFiles?.onReceiveValue(null)
        chosenFiles = chosen
        if (!startForResult(pickIntent(params), PICK)) {
            chosenFiles = null
            chosen.onReceiveValue(null)
        }
    }

    private fun startForResult(intent: Intent, request: Int): Boolean {
        if (!isInFront) return false
        return try {
            startActivityForResult(intent, request)
            true
        } catch (_: ActivityNotFoundException) {
            say(R.string.no_file_app)
            false
        }
    }

    @Deprecated("The platform's own way without AndroidX")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(request, result, data)
        when (request) {
            PICK -> {
                chosenFiles?.onReceiveValue(pickedFiles(result, data))
                chosenFiles = null
            }
            SAVE -> saving.chosen(data?.data?.takeIf { result == RESULT_OK }?.let { SavedDocument(app.contentResolver, it) })
        }
    }

    // The look

    private fun drawBehindBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Newer versions do this by themselves.
            @Suppress("DEPRECATION")
            window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
    }

    /** The background behind the page and the icons of the bars: the page's, else the phone's theme. */
    private fun showColours() {
        val phoneDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        val dark = if (notice == null) pageDark ?: phoneDark else phoneDark
        val background = getColor(if (dark) R.color.page_dark else R.color.page_light)
        frame?.setBackgroundColor(background)
        page?.view?.setBackgroundColor(background)
        notice?.setBackgroundColor(background)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else bars, bars)
        } else {
            @Suppress("DEPRECATION")
            val bars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            @Suppress("DEPRECATION")
            window.decorView.apply {
                systemUiVisibility = if (dark) systemUiVisibility and bars.inv() else systemUiVisibility or bars
            }
        }
    }

    // A change of the phone's settings or of the window keeps the page, with everything typed in it.
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        page?.setFontScale(newConfig.fontScale)
        // Its texts and colours are those of the time it was made.
        if (notice != null) showNotice() else showColours()
    }

    private fun showOldWebView() {
        setContentView(R.layout.screen_old_webview)
        findViewById<View>(R.id.screen).keepClearOfBars()
        val version = Profiles.webViewVersion(this) ?: getString(R.string.webview_unknown)
        findViewById<TextView>(R.id.message).text =
            getString(R.string.webview_old, version, Profiles.MIN_WEBVIEW)
        findViewById<View>(R.id.store).setOnClickListener { openStore() }
        findViewById<View>(R.id.servers).setOnClickListener { startActivity(MainActivity.listIntent(this)) }
    }

    private fun openStore() {
        val webView = WebViewCompat.getCurrentWebViewPackage(this)?.packageName ?: "com.google.android.webview"
        for (address in listOf("market://details?id=", "https://play.google.com/store/apps/details?id=")) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address + webView)))
                return
            } catch (_: ActivityNotFoundException) {
                // No store app: try the browser.
            }
        }
        Toast.makeText(this, R.string.no_store, Toast.LENGTH_LONG).show()
    }

    companion object {
        private const val EXTRA_SERVER = "server"
        private const val EXTRA_QUEUE = "queue"
        private const val STATE_SERVER = "server"
        private const val STATE_PATH = "path"
        private const val PICK = 1
        private const val SAVE = 2
        private const val PERMISSION = 3

        /** From this version on, WebView gives a page the safe areas on every side. */
        private const val SAFE_AREAS = 144

        private const val WAIT_MILLIS = 1_000L
        private const val LIMIT_MILLIS = 20_000L
        private const val HELLO_MILLIS = 1_000L
        private const val ANSWER_MILLIS = 1_500L

        /** A screen reader's click is no touch, so a no does not count for ever. */
        private const val REFUSAL_MILLIS = 30_000L

        /** Two deaths of the page within this time are a loop. */
        private const val DEATH_MILLIS = 60_000L

        // The handler's names for what it has to forget.
        private val LOAD = Any()
        private val BACK = Any()
        private val CHECK = Any()

        fun intent(context: Context, id: String, toQueue: Boolean = false): Intent =
            Intent(context, WebActivity::class.java).putExtra(EXTRA_SERVER, id).putExtra(EXTRA_QUEUE, toQueue)
    }
}
