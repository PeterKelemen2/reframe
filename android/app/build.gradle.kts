import com.android.build.api.artifact.SingleArtifact

plugins {
    alias(libs.plugins.android.application)
}

val reframeVersion: String =
    providers
        .fileContents(rootProject.layout.projectDirectory.file("version.toml"))
        .asText
        .map { Regex("(?m)^version = \"([^\"]+)\"").find(it)!!.groupValues[1] }
        .get()

/** A pre-release has the code of its release: Android orders installs by this number alone. */
fun versionCodeOf(version: String): Int {
    val (major, minor, patch) = Regex("""^(\d+)\.(\d+)\.(\d+)""").find(version)!!.destructured
    require(minor.toInt() < 1000 && patch.toInt() < 1000) { "$version does not fit a versionCode" }
    return major.toInt() * 1_000_000 + minor.toInt() * 1000 + patch.toInt()
}

android {
    namespace = "hu.petidev.reframe.android"
    compileSdk = 36

    defaultConfig {
        applicationId = "hu.petidev.reframe.android"
        minSdk = 29
        targetSdk = 36
        versionCode = versionCodeOf(reframeVersion)
        versionName = reframeVersion
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    // The test server of the unit tests and of the instrumented ones.
    sourceSets {
        getByName("test").kotlin.directories.add("src/sharedTest/java")
        getByName("androidTest").kotlin.directories.add("src/sharedTest/java")
    }
}

// A test reads the merged manifest: a library can add to the app's own.
androidComponents {
    onVariants { variant ->
        val manifest = variant.artifacts.get(SingleArtifact.MERGED_MANIFEST)
        val unitTest = "test${variant.name.replaceFirstChar(Char::uppercase)}UnitTest"
        tasks.withType<Test>().matching { it.name == unitTest }.configureEach {
            inputs.file(manifest).withPropertyName("mergedManifest")
            inputs.dir("src/main/res").withPropertyName("resources")
            jvmArgumentProviders.add(
                CommandLineArgumentProvider { listOf("-Dreframe.manifest=${manifest.get().asFile}") },
            )
        }
    }
}

dependencies {
    implementation(libs.androidx.webkit)
    testImplementation(libs.junit)
    testImplementation(libs.json)
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.runner)
}
