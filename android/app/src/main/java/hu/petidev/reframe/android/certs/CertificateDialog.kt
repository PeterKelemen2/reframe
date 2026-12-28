package hu.petidev.reframe.android.certs

import android.app.Activity
import android.app.AlertDialog
import android.net.http.SslCertificate
import android.view.View
import android.widget.TextView
import hu.petidev.reframe.android.R
import java.text.DateFormat
import java.util.Date

/**
 * Asks the user about one certificate. [answer] comes once: yes only from the button that says so,
 * no from everything else that closes the dialog but [close]. Main thread.
 */
class CertificateDialog(
    activity: Activity,
    question: Question,
    acceptAfterMillis: Long = 1_000,
    private val answer: (Boolean) -> Unit,
) {
    private var answered = false
    private val dialog: AlertDialog

    init {
        val changed = question.old != null
        val leaf = question.leaf
        val view = activity.layoutInflater.inflate(R.layout.dialog_certificate, null)
        fun text(id: Int): TextView = view.findViewById(id)

        val intro = if (changed) R.string.certificate_changed else R.string.certificate_ask
        text(R.id.certificate_intro).text = activity.getString(intro, question.origin.authority)
        if (question.old != null) {
            text(R.id.certificate_intro).setTextColor(activity.getColor(R.color.warning))
            view.findViewById<View>(R.id.certificate_old).visibility = View.VISIBLE
            text(R.id.fingerprint_old).showFingerprint(question.old)
            text(R.id.fingerprint_label).setText(R.string.certificate_new_fingerprint)
            text(R.id.certificate_compare).setText(R.string.certificate_changed_compare)
        }
        text(R.id.fingerprint).showFingerprint(question.sha256)
        text(R.id.certificate_name).text =
            certificateName(SslCertificate(leaf).issuedTo.cName, leaf) ?: activity.getString(R.string.certificate_no_name)
        val dates = DateFormat.getDateInstance(DateFormat.LONG)
        fun day(date: Date) = dates.format(date)
        text(R.id.certificate_validity).text =
            activity.getString(R.string.certificate_from_to, day(leaf.notBefore), day(leaf.notAfter))

        dialog = AlertDialog.Builder(activity)
            .setTitle(if (changed) R.string.certificate_changed_title else R.string.certificate_ask_title)
            .setView(view)
            .setPositiveButton(R.string.certificate_accept) { _, _ -> finish(true) }
            .setNegativeButton(R.string.certificate_refuse, null)
            .setOnDismissListener { finish(false) }
            .apply { if (changed) setIconAttribute(android.R.attr.alertDialogIcon) }
            .create()
        dialog.setCanceledOnTouchOutside(true)
        dialog.show()
        // It can come up over a page, under a finger that is about to tap there.
        val accept = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        accept.isEnabled = false
        accept.postDelayed({ accept.isEnabled = true }, acceptAfterMillis)
    }

    /** Takes the question back, without an answer. */
    fun close() {
        answered = true
        dialog.dismiss()
    }

    private fun finish(yes: Boolean) {
        if (answered) return
        answered = true
        answer(yes)
    }

    private fun TextView.showFingerprint(sha256: String) {
        text = fingerprintText(sha256)
        contentDescription = fingerprintSpoken(sha256)
    }
}
