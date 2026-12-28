package hu.petidev.reframe.android.web

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import hu.petidev.reframe.android.MainActivity
import hu.petidev.reframe.android.R
import hu.petidev.reframe.android.app
import hu.petidev.reframe.android.keepClearOfBars
import hu.petidev.reframe.android.servers.Server
import java.io.IOException

/** One server's web UI, in the server's own profile. */
class WebActivity : Activity() {
    private lateinit var server: Server
    private var web: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val found = app.book.store.find(intent.getStringExtra(EXTRA_SERVER))
        if (found == null) {
            startActivity(MainActivity.listIntent(this))
            finish()
            return
        }
        server = found
        try {
            app.book.store.setLast(server.id)
        } catch (_: IOException) {
            // The next start opens another server: not worth a message.
        }
        if (Profiles.supported(this)) showServer() else showOldWebView()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showServer() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
        val view = WebView(this)
        // Before anything else: a WebView that was used keeps its profile.
        WebViewCompat.setProfile(view, Profiles.name(server.id))
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.webViewClient = object : WebViewClient() {
            // The default ends the app's process when the page's process dies.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                finish()
                return true
            }
        }
        web = view
        val frame = FrameLayout(this)
        frame.addView(view)
        setContentView(frame)
        frame.keepClearOfBars()
        view.loadUrl(server.origin.toString())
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

    // The list lies over this screen: the server under it can change or go.
    override fun onRestart() {
        super.onRestart()
        val now = app.book.store.find(server.id)
        if (now == null) finish() else if (now.origin != server.origin) recreate()
    }

    override fun onStop() {
        // A login that only memory holds is lost when the process ends.
        val view = web
        if (view != null && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.getProfile(view).cookieManager.flush()
        }
        super.onStop()
    }

    override fun onDestroy() {
        web?.destroy()
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_SERVER = "server"

        fun intent(context: Context, id: String): Intent =
            Intent(context, WebActivity::class.java).putExtra(EXTRA_SERVER, id)
    }
}
