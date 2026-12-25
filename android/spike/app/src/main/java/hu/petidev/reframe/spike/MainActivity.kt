package hu.petidev.reframe.spike

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.usage.UsageStatsManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.MediaStore
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ProfileStore
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.security.MessageDigest
import java.security.cert.X509Certificate
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush

/** Driven by `am start` with a `cmd` extra (see the README); it answers in events.log. */
@SuppressLint("SetJavaScriptEnabled")
class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var custom: View? = null
    private var customEnd: WebChromeClient.CustomViewCallback? = null
    private var files: ValueCallback<Array<Uri>>? = null
    private var page: JavaScriptReplyProxy? = null

    /** Accepted certificates: origin to SHA-256. `*` accepts every one for that origin. */
    private var accepted = mapOf<String, String>()
    private var back = "history"
    private var ime = "none"
    private var turn = false
    private var flushOnStop = false

    /** `back=state`: the page has said that an overlay is open. */
    private var overlay = false
    private var backRegistered = false
    private val backCallback = android.window.OnBackInvokedCallback { goBack() }
    private var saving: ByteArray? = null

    private fun log(what: String) = Events.add(this, what)

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this)
        root.setBackgroundColor(Color.DKGRAY)
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        root.setOnApplyWindowInsetsListener { _, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars())
                val cutout = insets.getInsets(WindowInsets.Type.displayCutout())
                val keyboard = insets.getInsets(WindowInsets.Type.ime())
                log("insets bars=$bars cutout=$cutout ime=$keyboard density=${resources.displayMetrics.density}")
                if (ime == "pad") {
                    root.setPadding(0, 0, 0, keyboard.bottom)
                    if (keyboard.bottom > 0) {
                        // In landscape the buttons are at the side: only the bottom is under the keyboard.
                        val buttons = insets.getInsets(WindowInsets.Type.navigationBars())
                        return@setOnApplyWindowInsetsListener WindowInsets.Builder(insets)
                            .setInsets(WindowInsets.Type.ime(), android.graphics.Insets.NONE)
                            .setInsets(WindowInsets.Type.navigationBars(), android.graphics.Insets.of(buttons.left, buttons.top, buttons.right, 0))
                            .build()
                    }
                }
            } else {
                @Suppress("DEPRECATION")
                log("insets system=${insets.systemWindowInsets} cutout=${insets.displayCutout} density=${resources.displayMetrics.density}")
                if (ime == "pad") {
                    // The WebView gives the page the top only: the app keeps the other sides free.
                    @Suppress("DEPRECATION")
                    root.setPadding(insets.systemWindowInsetLeft, 0, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                    @Suppress("DEPRECATION")
                    return@setOnApplyWindowInsetsListener insets.replaceSystemWindowInsets(0, insets.systemWindowInsetTop, 0, 0)
                }
            }
            insets
        }
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        updateBack()
        log("start ${Build.VERSION.RELEASE} sdk ${Build.VERSION.SDK_INT}, webview ${WebViewCompat.getCurrentWebViewPackage(this)?.versionName}")
        val ignoring = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)
        val bucket = getSystemService(UsageStatsManager::class.java).appStandbyBucket
        log("battery optimizations ignored=$ignoring, standby bucket=$bucket, debug=${BuildConfig.DEBUG}")
        run(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        run(intent)
    }

    /** Without a callback, Android leaves the app itself, with its own animation. */
    private fun updateBack() {
        if (Build.VERSION.SDK_INT < 33) return
        val wanted = back != "state" || overlay || custom != null || web?.canGoBack() == true
        if (wanted == backRegistered) return
        backRegistered = wanted
        if (wanted) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback)
        } else {
            onBackInvokedDispatcher.unregisterOnBackInvokedCallback(backCallback)
        }
        log("back callback registered=$wanted")
    }

    @Deprecated("Android 12 and older")
    override fun onBackPressed() = goBack()

    private fun goBack() {
        val view = web
        log("back mode=$back custom=${custom != null} canGoBack=${view?.canGoBack()}")
        when {
            custom != null -> customEnd?.onCustomViewHidden()
            (back == "page" || back == "state" && overlay) && page != null -> page?.postMessage("""{"type":"back"}""")
            back == "escape" && view != null -> {
                view.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ESCAPE))
                view.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ESCAPE))
            }
            view != null && view.canGoBack() -> view.goBack()
            else -> finish()
        }
    }

    private fun run(intent: Intent) {
        fun extra(name: String) = intent.getStringExtra(name)
        extra("cert")?.let { all ->
            accepted = all.split(',').filter { '=' in it }.associate { it.substringBefore('=') to it.substringAfter('=') }
        }
        extra("back")?.let { back = it }
        extra("ime")?.let { ime = it }
        extra("turn")?.let { turn = it == "yes" }
        extra("flush")?.let { flushOnStop = it == "stop" }
        updateBack()
        val profile = extra("profile")
        when (extra("cmd")) {
            "open" -> open(extra("url")!!, profile, extra("bridge"))
            "load" -> web?.loadUrl(extra("url")!!)
            "close" -> closeWeb()
            "features" -> features()
            "clearssl" -> { web?.clearSslPreferences(); log("clearSslPreferences") }
            "flush" -> { cookies(profile).flush(); log("flush") }
            "cookies" -> {
                val raw = cookies(profile).getCookie(extra("url")!!)
                val names = raw?.split(';')?.map { it.trim().substringBefore('=') }
                val hash = raw?.let { sha(it.toByteArray()).take(8) }
                log("cookies profile=$profile ${extra("url")}: names $names, value hash $hash")
            }
            "profiles" -> log("profiles ${ProfileStore.getInstance().allProfileNames}")
            "deleteprofile" -> log("delete $profile: ${runCatching { ProfileStore.getInstance().deleteProfile(profile!!) }}")
            "request" -> Requests.start(this, extra("url")!!, extra("sha"))
            "permission" -> if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
            "distributors" -> log("distributors ${UnifiedPush.getDistributors(this)}, saved ${UnifiedPush.getSavedDistributor(this)}, acknowledged ${UnifiedPush.getAckDistributor(this)}")
            "push" -> {
                UnifiedPush.saveDistributor(this, extra("distributor") ?: packageName)
                UnifiedPush.register(this, extra("instance") ?: "default", "Reframe spike", extra("vapid"))
                log("push register sent")
            }
            "unpush" -> { UnifiedPush.unregister(this, extra("instance") ?: "default"); log("push unregister sent") }
            "savedoc" -> saveDocument(ByteArray((extra("size") ?: "1000").toInt()) { 65 }, "spike.json")
            "savemedia" -> saveMedia(ByteArray((extra("size") ?: "1000").toInt()) { 65 }, "spike.json")
        }
    }

    private fun cookies(profile: String?): CookieManager =
        if (profile == null) CookieManager.getInstance()
        else ProfileStore.getInstance().getOrCreateProfile(profile).cookieManager

    private fun features() {
        val names = WebViewFeature::class.java.fields
            .filter { it.type == String::class.java }
            .map { it.get(null) as String }
        val (yes, no) = names.partition { runCatching { WebViewFeature.isFeatureSupported(it) }.getOrDefault(false) }
        log("features yes $yes")
        log("features no $no")
    }

    private fun closeWeb() {
        web?.let { root.removeView(it); it.destroy() }
        web = null
        page = null
        log("webview destroyed")
    }

    private fun origin(url: String): String {
        val uri = Uri.parse(url)
        val scheme = when (uri.scheme) { "wss" -> "https"; "ws" -> "http"; else -> uri.scheme }
        val port = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
        return "$scheme://${uri.host}:$port"
    }

    private fun open(url: String, profile: String?, bridgeOrigin: String?) {
        if (web != null) closeWeb()
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val view = WebView(this)
        web = view
        if (profile != null) WebViewCompat.setProfile(view, profile)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        view.setDownloadListener { link, _, disposition, mime, length ->
            log("download listener: ${link.take(60)} disposition=$disposition mime=$mime length=$length")
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            val rule = bridgeOrigin ?: origin(url)
            runCatching {
                WebViewCompat.addWebMessageListener(view, "reframeSpike", setOf(rule)) { _, message, source, main, reply ->
                    page = reply
                    onMessage(message, source, main, reply)
                }
            }.onFailure { log("bridge rule $rule: $it") }
        } else {
            log("no WEB_MESSAGE_LISTENER")
        }
        root.addView(view, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        view.loadUrl(url)
        log("open $url profile=$profile")
    }

    private fun onMessage(message: WebMessageCompat, source: Uri, main: Boolean, reply: JavaScriptReplyProxy) {
        if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            val bytes = message.arrayBuffer
            log("bridge buffer ${bytes.size} bytes sha ${sha(bytes).take(12)} from $source main=$main")
            reply.postMessage("""{"got":${bytes.size}}""")
            return
        }
        val text = message.data ?: ""
        log("bridge string ${text.length} chars from $source main=$main: ${text.take(80)}")
        val json = runCatching { JSONObject(text) }.getOrNull()
        when (json?.optString("type")) {
            "unhandled-back" -> finish()
            "overlay" -> { overlay = json.getBoolean("open"); updateBack() }
            "save" -> saveDocument(json.getString("text").toByteArray(), json.getString("name"))
            else -> reply.postMessage("""{"got":${text.length}}""")
        }
    }

    private fun saveDocument(bytes: ByteArray, name: String) {
        saving = bytes
        val pick = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name)
        startActivityForResult(pick, SAVE)
    }

    private fun saveMedia(bytes: ByteArray, name: String) {
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, "application/json")
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        uri?.let { contentResolver.openOutputStream(it)!!.use { out -> out.write(bytes) } }
        log("saved ${bytes.size} bytes to $uri")
    }

    @Deprecated("The platform's own way without AndroidX")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request, result, data)
        if (request == SAVE) {
            data?.data?.let { uri -> contentResolver.openOutputStream(uri)!!.use { it.write(saving) } }
            log("save document result=$result ${data?.data} ${saving?.size} bytes")
        } else if (request == PICK) {
            val uris = WebChromeClient.FileChooserParams.parseResult(result, data)
            log("file chooser result=$result ${uris?.size} ${uris?.firstOrNull()}")
            files?.onReceiveValue(uris)
            files = null
        }
    }

    override fun onRequestPermissionsResult(code: Int, names: Array<String>, results: IntArray) =
        log("permission ${results.toList()}")

    override fun onStop() {
        super.onStop()
        if (flushOnStop) {
            val profiles = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
            web?.let { (if (profiles) WebViewCompat.getProfile(it).cookieManager else CookieManager.getInstance()).flush() }
        }
        log("stop, flush=$flushOnStop")
    }

    override fun onDestroy() {
        log("destroy finishing=$isFinishing")
        if (web != null) closeWeb()
        super.onDestroy()
    }

    private inner class Client : WebViewClient() {
        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            val leaf: X509Certificate? = error.certificate.x509Certificate
            val print = leaf?.let { sha(it.encoded) }
            val wanted = accepted[origin(error.url)]
            val yes = wanted == "*" || (print != null && wanted == print)
            log("ssl error ${error.url.take(90)} primary=${error.primaryError} sha=${print?.take(12)} accepted=$yes")
            if (yes) handler.proceed() else handler.cancel()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) =
            log("error ${request.url.toString().take(90)} main=${request.isForMainFrame} ${error.errorCode} ${error.description}")

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) =
            log("http ${response.statusCode} ${request.url.toString().take(90)}")

        override fun onPageFinished(view: WebView, url: String) = log("page finished $url title=${view.title}")

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = updateBack()

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            log("override? ${request.url} gesture=${request.hasGesture()}")
            return false
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            log("renderer gone, crashed=${detail.didCrash()}")
            closeWeb()
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            log("console ${message.messageLevel()} ${message.message().take(200)}")
            return true
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            log("show custom view ${view.javaClass.name} requestedOrientation=$requestedOrientation")
            custom = view
            customEnd = callback
            root.addView(view, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            bars(false)
            if (turn) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            updateBack()
        }

        override fun onHideCustomView() {
            log("hide custom view")
            root.removeView(custom)
            custom = null
            customEnd = null
            bars(true)
            updateBack()
        }

        override fun onShowFileChooser(view: WebView, result: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            val pick = params.createIntent()
            log("file chooser mode=${params.mode} accept=${params.acceptTypes.toList()} intent type=${pick.type} extra=${pick.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.toList()}")
            files = result
            startActivityForResult(pick, PICK)
            return true
        }
    }

    private fun bars(shown: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val controller = window.insetsController ?: return
            controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (shown) controller.show(WindowInsets.Type.systemBars()) else controller.hide(WindowInsets.Type.systemBars())
        } else {
            val layout = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            val hidden = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (shown) layout else layout or hidden
        }
        if (shown) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    companion object {
        private const val PICK = 10
        private const val SAVE = 11

        fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    }
}
