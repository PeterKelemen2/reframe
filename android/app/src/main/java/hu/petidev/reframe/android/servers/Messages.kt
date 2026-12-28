package hu.petidev.reframe.android.servers

import android.content.Context
import androidx.annotation.StringRes
import hu.petidev.reframe.android.R

/** A text of `strings.xml` with what goes into it. */
data class Message(@StringRes val id: Int, val args: List<Any> = emptyList()) {
    fun text(context: Context): String = context.getString(id, *args.toTypedArray())
}

fun CheckResult.Failed.message(): Message {
    val server = origin.authority
    return when (failure) {
        Failure.NoAnswer -> Message(R.string.check_no_answer, listOf(server))
        Failure.NotHttps -> Message(R.string.check_not_https, listOf(server))
        Failure.TlsFailed -> Message(R.string.check_tls_failed, listOf(server))
        is Failure.Untrusted -> Message(R.string.check_untrusted, listOf(server))
        is Failure.NotReframe ->
            if (failure.status < 300) {
                Message(R.string.check_not_reframe, listOf(server))
            } else {
                Message(R.string.check_not_reframe_status, listOf(server, failure.status))
            }
        // The server compares names without brackets.
        Failure.HostRefused -> Message(R.string.check_host_refused, listOf(origin.host.trim('[', ']')))
        Failure.ApiVersion -> Message(R.string.check_api_version, listOf(server))
        is Failure.Redirect -> Message(R.string.check_redirect, listOf(server, failure.target.toString()))
    }
}

fun AddressProblem.message(): Message =
    Message(
        when (this) {
            AddressProblem.EMPTY -> R.string.address_empty
            AddressProblem.SCHEME -> R.string.address_scheme
            AddressProblem.USER -> R.string.address_user
            AddressProblem.PATH -> R.string.address_path
            AddressProblem.QUERY -> R.string.address_query
            AddressProblem.PORT -> R.string.address_port
            AddressProblem.BRACKETS -> R.string.address_brackets
            AddressProblem.HOST -> R.string.address_host
        },
    )
