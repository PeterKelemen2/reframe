// AGP brings its own Kotlin plugin; this line only picks a newer version of it.
buildscript { dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0") } }

plugins { id("com.android.application") version "9.5.3" apply false }
