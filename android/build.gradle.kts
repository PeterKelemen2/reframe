// AGP compiles Kotlin itself; this only picks a newer compiler than the one it brings.
buildscript {
    dependencies {
        classpath(libs.kotlin.gradle.plugin)
    }
}

plugins {
    alias(libs.plugins.android.application) apply false
}
