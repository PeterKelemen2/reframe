plugins { id("com.android.application") }

/** `-Pparts=none|webkit|connector|all`: what the size of the APK is made of. */
val parts = providers.gradleProperty("parts").getOrElse("all")

android {
    namespace = "hu.petidev.reframe.spike"
    compileSdk = 36
    defaultConfig {
        applicationId = "hu.petidev.reframe.spike"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0"
    }
    signingConfigs {
        create("throwaway") {
            storeFile = file(providers.gradleProperty("spikeKey").getOrElse("/var/tmp/m13/a0/spike.p12"))
            storePassword = "throwaway"
            keyAlias = "spike"
            keyPassword = "throwaway"
        }
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        debug { signingConfig = signingConfigs["throwaway"] }
        release {
            signingConfig = signingConfigs["throwaway"]
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    if (parts != "all") {
        sourceSets["main"].java.directories.clear()
        sourceSets["main"].kotlin.directories.clear()
        sourceSets["main"].kotlin.directories.add("src/size/java")
        sourceSets["main"].manifest.srcFile("src/size/AndroidManifest.xml")
    }
}

dependencies {
    if (parts != "none") implementation("androidx.webkit:webkit:1.18.0")
    if (parts == "all" || parts == "connector") {
        implementation("org.unifiedpush.android:connector:3.3.6")
    }
    if (parts == "all") implementation("org.unifiedpush.android:embedded-fcm-distributor:3.1.0")
}
