package hu.petidev.reframe.android.certs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CertificateTextTest {
    private val sha256 = (0..31).joinToString("") { "%02x".format(it * 8) }

    @Test
    fun aFingerprintHasTheSpellingOfOpensslInGroups() {
        val expected = """
            00:08:10:18 20:28:30:38
            40:48:50:58 60:68:70:78
            80:88:90:98 A0:A8:B0:B8
            C0:C8:D0:D8 E0:E8:F0:F8
        """.trimIndent()
        assertEquals(expected, fingerprintText(sha256))
        assertEquals("A D, 1 E", fingerprintSpoken("ad1e"))
    }

    @Test
    fun aNameOfAStrangerIsOneShortVisibleLine() {
        assertEquals("nas.example.home", harmless("nas.example.home"))
        assertEquals("a b c", harmless("  a\n\n\tb\u0000\u2028c\r"))
        // Turned text, invisible characters, half of a pair, a private character.
        assertEquals("moc knab", harmless("\u202Emoc\u2069\u200B\uFEFF knab\uD800\uE000"))
        assertEquals("שרת", harmless("שרת"))
        for (empty in listOf(null, "", "  ", "\u202E\u0007\n")) assertNull(harmless(empty))
        assertEquals("x".repeat(64), harmless("x".repeat(64)))
        assertEquals("x".repeat(64) + "…", harmless("x".repeat(100_000)))
        assertEquals("😀".repeat(64) + "…", harmless("😀".repeat(65)))
    }

    @Test
    fun aCertificateWithoutANameIsNamedByWhatItIsFor() {
        val leaf = TestCertificate(null, listOf("nas.example.home", "pc"), "127.0.0.1").leaf
        assertEquals("NAS", certificateName("NAS", leaf))
        assertEquals("nas.example.home", certificateName("\u202E", leaf))
        assertEquals("127.0.0.1", certificateName(null, TestCertificate(null).leaf))
        assertNull(certificateName("", TestCertificate("", ip = null).leaf))
    }
}
