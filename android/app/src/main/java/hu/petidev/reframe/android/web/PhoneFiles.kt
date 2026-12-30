package hu.petidev.reframe.android.web

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.webkit.MimeTypeMap
import android.webkit.WebChromeClient
import java.io.FileNotFoundException
import java.io.IOException
import java.io.OutputStream

/** Android's *Save* screen. */
fun saveIntent(name: String, mime: String): Intent =
    Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType(mime)
        .putExtra(Intent.EXTRA_TITLE, name)

/** Android's file picker, for what a file field of the page asks for. */
fun pickIntent(params: WebChromeClient.FileChooserParams): Intent {
    val types = pickTypes(params.acceptTypes.orEmpty().toList(), MimeTypeMap.getSingleton()::getMimeTypeFromExtension)
    return Intent(Intent.ACTION_GET_CONTENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType(types?.singleOrNull() ?: "*/*")
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        .apply { if (types != null && types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray()) }
}

/** The types of a field's `accept`. Null for every file: Android would grey out an ending it does not know. */
fun pickTypes(accept: List<String>, typeOf: (String) -> String?): List<String>? {
    val wanted = accept.flatMap { it.split(',') }.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    val types = wanted.map { if (it.startsWith(".")) typeOf(it.drop(1)) ?: return null else it }
    return types.filter { '/' in it }.distinct().ifEmpty { null }
}

/** What the picker gave, null when it was cancelled. */
fun pickedFiles(result: Int, data: Intent?): Array<Uri>? {
    if (result != Activity.RESULT_OK || data == null) return null
    val several = data.clipData?.let { clip -> (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } }
    val files = several.orEmpty().ifEmpty { listOfNotNull(data.data) }
    // A picker is another app: with a `file:` address it could make this one send its own files.
    return files.filter { it.scheme == ContentResolver.SCHEME_CONTENT }.toTypedArray().ifEmpty { null }
}

class SavedDocument(private val resolver: ContentResolver, private val uri: Uri) : Place {
    // The user can choose a file that is there already: without `t` a longer one keeps its end.
    override fun open(): OutputStream =
        resolver.openOutputStream(uri, "wt") ?: throw FileNotFoundException("the place gives no file")

    override fun isEmpty(): Boolean =
        try {
            resolver.openFileDescriptor(uri, "r")?.use { it.statSize } == 0L
        } catch (_: IOException) {
            false
        } catch (_: RuntimeException) {
            false
        }

    override fun remove() {
        try {
            DocumentsContract.deleteDocument(resolver, uri)
        } catch (_: FileNotFoundException) {
            // Gone already.
        } catch (_: RuntimeException) {
            // The place cannot delete.
        }
    }
}
