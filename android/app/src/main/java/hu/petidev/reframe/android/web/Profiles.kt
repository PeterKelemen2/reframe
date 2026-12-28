package hu.petidev.reframe.android.web

import android.content.Context
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import hu.petidev.reframe.android.servers.ServerStore

/** The WebView profile of each server: servers at one address would share cookies otherwise. */
object Profiles {
    const val MIN_WEBVIEW = 119

    fun name(id: String): String = "server-$id"

    /** [version] as the WebView package names it, such as `119.0.6045.66`. */
    fun isNewEnough(version: String?): Boolean = majorOf(version) >= MIN_WEBVIEW

    fun majorOf(version: String?): Int = version?.substringBefore('.')?.toIntOrNull() ?: 0

    fun webViewVersion(context: Context): String? =
        WebViewCompat.getCurrentWebViewPackage(context)?.versionName

    fun supported(context: Context): Boolean =
        isNewEnough(webViewVersion(context)) && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    private val cleared = mutableMapOf<String, Int>()

    /** How often the login of a server was deleted while the app ran. Main thread. */
    fun clearings(id: String): Int = cleared[id] ?: 0

    /** Deletes the login and the storage of a server's profile at once. Main thread. */
    fun clear(id: String) {
        cleared[id] = clearings(id) + 1
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
        val profile = ProfileStore.getInstance().getProfile(name(id)) ?: return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(profile.webStorage) { profile.cookieManager.flush() }
        } else {
            profile.webStorage.deleteAllData()
        }
        profile.cookieManager.removeAllCookies { profile.cookieManager.flush() }
        profile.geolocationPermissions.clearAll()
    }

    /** Deletes the profiles of removed servers. Main thread, before a profile is loaded. */
    fun deleteVanished(store: ServerStore) {
        val ids = store.vanished()
        // Asking for the features loads WebView: only when there is work.
        if (ids.isEmpty() || !WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
        val deleted = ids.filter { id ->
            try {
                ProfileStore.getInstance().deleteProfile(name(id))
                true
            } catch (_: IllegalStateException) {
                false
            }
        }
        store.forgetVanished(deleted)
    }
}
