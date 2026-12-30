package hu.petidev.reframe.android.servers

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AddressTest {
    private fun parsed(text: String): Address = (parseAddress(text) as Parsed.Ok).address

    private fun problem(text: String): AddressProblem? = (parseAddress(text) as? Parsed.Bad)?.problem

    @Test
    fun theAddressesOfThePlanAreRead() {
        assertEquals(Address(null, "10.0.0.2", 8765), parsed("10.0.0.2:8765"))
        assertEquals(Address(null, "[::1]", 8765), parsed("[::1]:8765"))
        assertEquals(Address(Scheme.HTTP, "reframe.example.home", null), parsed("http://reframe.example.home"))
        assertEquals(Address(Scheme.HTTPS, "reframe.example.home", null), parsed("https://reframe.example.home/"))
    }

    @Test
    fun aNameIsSpelledAsWebViewSpellsIt() {
        assertEquals(Address(Scheme.HTTPS, "nas.example.home", null), parsed("  HTTPS://NAS.Example.Home.  "))
        assertEquals("xn--bcher-kva.example", parsed("bücher.example").host)
        assertEquals("[::1]", parsed("[0:0:0:0:0:0:0:1]").host)
        assertEquals("[fd00::2:0:1]", parsed("[FD00:0:0:0:0:2:0:1]:80").host)
        assertEquals("[2001:db8:0:1:1:1:1:1]", parsed("[2001:db8:0:1:1:1:1:1]").host)
        assertEquals("[2001:0:0:1::1]", parsed("[2001:0:0:1:0:0:0:1]").host)
        assertEquals("[::ffff:c0a8:1]", parsed("[::ffff:192.168.0.1]").host)
        assertEquals("[::]", parsed("[::]").host)
        assertEquals("my_nas", parsed("my_nas:8765").host)
    }

    @Test
    fun anOriginLeavesTheDefaultPortOut() {
        assertEquals("https://nas", parsed("nas:443").origin(Scheme.HTTPS).toString())
        assertEquals("http://nas", parsed("nas:80").origin(Scheme.HTTP).toString())
        assertEquals("http://nas:443", parsed("nas:443").origin(Scheme.HTTP).toString())
        assertEquals("http://[::1]:8765", parsed("http://[::1]:8765/").origin(Scheme.HTTP).toString())
        assertEquals("https://nas:8765", parsed("nas:08765").origin(Scheme.HTTPS).toString())
    }

    @Test
    fun whatIsWrongIsNamed() {
        val wrong = mapOf(
            "   " to AddressProblem.EMPTY,
            "ftp://nas" to AddressProblem.SCHEME,
            "ws://nas" to AddressProblem.SCHEME,
            "http:/nas" to AddressProblem.SCHEME,
            "http://me@nas" to AddressProblem.USER,
            "https://me:pa/ss@nas:8765" to AddressProblem.USER,
            "nas/reframe" to AddressProblem.PATH,
            "http://nas:8765/queue" to AddressProblem.PATH,
            "//nas" to AddressProblem.PATH,
            "http://nas:8765/?token=x" to AddressProblem.QUERY,
            "http://nas:8765/#token=x" to AddressProblem.QUERY,
            "nas?x=1" to AddressProblem.QUERY,
            "nas:" to AddressProblem.PORT,
            "nas:0" to AddressProblem.PORT,
            "nas:65536" to AddressProblem.PORT,
            "nas:99999999999" to AddressProblem.PORT,
            "nas:-1" to AddressProblem.PORT,
            "nas:http" to AddressProblem.PORT,
            "[::1]:x" to AddressProblem.PORT,
            "::1" to AddressProblem.BRACKETS,
            "fd00::2:8765" to AddressProblem.BRACKETS,
            "[::1" to AddressProblem.HOST,
            "[::1]8765" to AddressProblem.HOST,
            "[1::2::3]" to AddressProblem.HOST,
            "[1:2:3:4:5:6:7:8:9]" to AddressProblem.HOST,
            "[fe80::1%wlan0]" to AddressProblem.HOST,
            "my nas" to AddressProblem.HOST,
            "nas..home" to AddressProblem.HOST,
            ":8765" to AddressProblem.HOST,
            "http://" to AddressProblem.HOST,
            "300.0.0.1" to AddressProblem.HOST,
            "10.0.0" to AddressProblem.HOST,
            "10.0.0.02" to AddressProblem.HOST,
            "nas%20" to AddressProblem.HOST,
        )
        assertEquals(wrong, wrong.keys.associateWith(::problem))
    }

    @Test
    fun aSavedValueNeedsItsScheme() {
        assertEquals(Origin(Scheme.HTTP, "10.0.0.2", 8765), Origin.parse("http://10.0.0.2:8765"))
        assertNull(Origin.parse("10.0.0.2:8765"))
        assertNull(Origin.parse("http://me:secret@10.0.0.2"))
    }
}
