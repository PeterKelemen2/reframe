package hu.petidev.reframe.android

import org.json.JSONException
import org.json.JSONObject

/** What the app reads is almost flat. */
private const val MOST_BRACKETS = 500

/** The JSON object in a [text] that comes from outside the app, or null. Never throws. */
fun parseObject(text: String): JSONObject? {
    // Android's parser calls itself for each level, without a limit: deep enough, that ends the app.
    // Brackets inside strings count too, since only a parser could tell them apart.
    if (text.count { it == '[' || it == '{' } > MOST_BRACKETS) return null
    return try {
        JSONObject(text)
    } catch (_: JSONException) {
        null
    }
}
