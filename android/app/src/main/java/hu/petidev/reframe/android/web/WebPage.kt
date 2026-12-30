package hu.petidev.reframe.android.web

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Handler
import android.os.Message
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import hu.petidev.reframe.android.BuildConfig
import hu.petidev.reframe.android.certs.originOf
import hu.petidev.reframe.android.servers.Failure
import hu.petidev.reframe.android.servers.Origin
import hu.petidev.reframe.android.servers.Server
import kotlin.math.roundToInt

/** What a [WebPage] tells its screen. Main thread. */
interface PageEvents {
    /** The page is another one from here on, not yet drawn. */
    fun pageStarted()

    fun pageFinished()

    /** There is no page: the server gave none. */
    fun pageFailed(failure: Failure)

    /** The page's own process ended. The view can only be closed. */
    fun pageDied()

    /** The history or the address changed. */
    fun pageMoved()

    fun openOutside(url: String)

    fun downloadWithoutBridge()

    fun message(text: String, reply: (String) -> Unit)

    fun certificateAccepted()

    fun certificateRefused()

    fun enterLargeView(view: View, left: WebChromeClient.CustomViewCallback)

    fun leaveLargeView()

    fun chooseFiles(params: WebChromeClient.FileChooserParams, chosen: ValueCallback<Array<Uri>>)
}

/** The WebView of one server, in the server's own profile, with only that server's origin in its window. */
@SuppressLint("SetJavaScriptEnabled")
class WebPage(private val activity: Activity, val server: Server, private val events: PageEvents) {
    /** The login that this page began with: another count means that it was deleted since. */
    private val clearings = Profiles.clearings(server.id)
    val view: WebView = WebView(activity)
    private val certificates: WebCertificates
    private val dialogs = PageDialogs(activity, server.id)

    /** Where a link to a new window goes to say its address. */
    private var newWindow: WebView? = null
    private var isClosed = false

    init {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        // Before anything else: a WebView that was used keeps its profile.
        WebViewCompat.setProfile(view, Profiles.name(server.id))
        certificates = WebCertificates(
            activity,
            view,
            server,
            accepted = events::certificateAccepted,
            refused = events::certificateRefused,
        )
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(false)
            // Else a new window replaces the page.
            setSupportMultipleWindows(true)
        }
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        view.setDownloadListener { _, _, _, _, _ -> events.downloadWithoutBridge() }
        listen()
    }

    private fun listen() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val rules = setOf(server.origin.toString())
        // Behind `onPageStarted`, which WebView posts: a message can overtake it.
        val queue = Handler(activity.mainLooper)
        WebViewCompat.addWebMessageListener(view, "reframeAndroid", rules) { _, message, from, main, reply ->
            val text = message.data
            // A frame of the same origin gets the object too.
            if (main && text != null && originOf(from.toString()) == server.origin) {
                queue.post {
                    // Else a last message of this page would count for the next server.
                    if (!isClosed) events.message(text, reply::postMessage)
                }
            }
        }
    }

    /** Whether this page is still right for [now], the server's present entry. */
    fun fits(now: Server): Boolean =
        now.id == server.id && now.origin == server.origin && Profiles.clearings(now.id) == clearings

    val isAsking: Boolean get() = certificates.isAsking

    /** The path of the page in the window, without what else an address can hold. */
    val path: String?
        get() = view.url?.takeIf { originOf(it) == server.origin }?.let { Uri.parse(it).encodedPath }

    fun load(path: String) {
        certificates.forgetRefusals()
        view.loadUrl(server.origin.toString() + path)
    }

    fun reload() {
        certificates.forgetRefusals()
        view.reload()
    }

    val hasRefused: Boolean get() = certificates.hasRefused

    /** Asks about the certificate that the server has at this moment. The page stays as it is. */
    fun checkCertificate() {
        certificates.forgetRefusals()
        view.evaluateJavascript("fetch('/api/health', { cache: 'no-store' }).catch(() => {}); 1", null)
    }

    /** What WebView only looks at when it is made. */
    fun setFontScale(scale: Float) {
        view.settings.textZoom = (scale * 100).roundToInt()
    }

    /** A login that only memory holds is lost when the process ends. */
    fun keepLogin() = WebViewCompat.getProfile(view).cookieManager.flush()

    fun close() {
        isClosed = true
        certificates.close()
        dialogs.close()
        newWindow?.destroy()
        newWindow = null
        view.destroy()
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            // WebView itself loads nothing but web pages into a frame.
            if (!request.isForMainFrame) return false
            val url = request.url.toString()
            when (wayOf(url, server.origin, request.hasGesture(), request.isRedirect)) {
                Way.PAGE -> return false
                Way.OUTSIDE -> events.openOutside(url)
                Way.REDIRECTED -> events.pageFailed(redirectTo(url))
                Way.NOWHERE -> Unit
            }
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            // A form that is sent elsewhere is not asked about above. An address with a user name has no
            // origin here.
            if (url != "about:blank" && originOf(url) != server.origin) {
                view.stopLoading()
                events.pageFailed(redirectTo(url))
                return
            }
            events.pageStarted()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            certificates.onPageFinished()
            events.pageFinished()
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = events.pageMoved()

        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) =
            certificates.onSslError(handler, error)

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) events.pageFailed(failureOf(error.errorCode))
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) events.pageFailed(Failure.NotReframe(response.statusCode))
        }

        // The default ends the app's process with the page's.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            events.pageDied()
            return true
        }
    }

    private fun redirectTo(url: String): Failure =
        originOf(url.replace(USER, "//"))?.let(Failure::Redirect) ?: Failure.NotReframe(200)

    private fun failureOf(code: Int): Failure =
        when (code) {
            WebViewClient.ERROR_FAILED_SSL_HANDSHAKE -> Failure.TlsFailed
            WebViewClient.ERROR_REDIRECT_LOOP -> Failure.NotReframe(200)
            else -> Failure.NoAnswer
        }

    private inner class Chrome : WebChromeClient() {
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture) return false
            newWindow?.destroy()
            // It never loads anything: its first address is all that is wanted.
            val window = WebView(activity)
            WebViewCompat.setProfile(window, Profiles.name(server.id))
            window.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    newWindow = null
                    view.post(view::destroy)
                    events.openOutside(request.url.toString())
                    return true
                }
            }
            newWindow = window
            (resultMsg.obj as WebView.WebViewTransport).webView = window
            resultMsg.sendToTarget()
            return true
        }

        // WebView writes the page's messages to the log, with addresses in them.
        override fun onConsoleMessage(message: ConsoleMessage): Boolean = !BuildConfig.DEBUG

        override fun onPermissionRequest(request: PermissionRequest) = request.deny()

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) =
            callback.invoke(origin, false, false)

        override fun onShowCustomView(view: View, callback: CustomViewCallback) = events.enterLargeView(view, callback)

        override fun onHideCustomView() = events.leaveLargeView()

        override fun onShowFileChooser(
            view: WebView,
            chosen: ValueCallback<Array<Uri>>,
            params: FileChooserParams,
        ): Boolean {
            events.chooseFiles(params, chosen)
            return true
        }

        override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean =
            dialogs.alert(message, result)

        override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean =
            dialogs.confirm(message, result)

        override fun onJsPrompt(
            view: WebView,
            url: String?,
            message: String?,
            value: String?,
            result: JsPromptResult,
        ): Boolean = dialogs.prompt(message, value, result)

        override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult): Boolean =
            dialogs.leave(result)
    }

    private companion object {
        /** The user name and password in an address. */
        val USER = Regex("//[^/?#]*@")
    }
}
