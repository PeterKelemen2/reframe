package hu.petidev.reframe.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VersionTest {
    @Test
    fun theVersionIsTheStampedOne() {
        // Gradle runs unit tests in the module's folder.
        val stamped = File("../version.toml").readText()
        assertTrue(stamped.contains("\nversion = \"${BuildConfig.VERSION_NAME}\""))
    }

    @Test
    fun theVersionCodeOrdersByMajorThenMinorThenPatch() {
        val (major, minor, patch) = BuildConfig.VERSION_NAME.substringBefore('-').split('.').map(String::toInt)
        assertEquals(major * 1_000_000 + minor * 1000 + patch, BuildConfig.VERSION_CODE)
    }
}
