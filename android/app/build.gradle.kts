import com.android.build.api.artifact.SingleArtifact
import groovy.json.JsonOutput
import javax.inject.Inject
import javax.xml.parsers.DocumentBuilderFactory
import org.gradle.internal.os.OperatingSystem
import org.w3c.dom.Element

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

    // AGP would add the list of the libraries, encrypted for Google, to the signing block.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    // Sources of protobuf and a file for a debugger: nothing reads them in the app.
    packaging {
        resources.excludes += listOf("**/*.proto", "DebugProbesKt.bin")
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
    implementation(libs.unifiedpush.connector)
    runtimeOnly(libs.unifiedpush.fcm)
    testImplementation(libs.junit)
    testImplementation(libs.json)
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.runner)
}

// The notices of the libraries in the APK, assets/THIRD_PARTY_NOTICES. scripts/third-party-notices.py
// writes them and fails on a library without a known licence; Gradle only says what is there.
abstract class ThirdPartyNoticesTask @Inject constructor(private val processes: ExecOperations) : DefaultTask() {
    /** The script's --libraries file. */
    @get:Input
    abstract val libraries: Property<String>

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val libraryFiles: ConfigurableFileCollection

    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val script: RegularFileProperty

    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val versionFile: RegularFileProperty

    /** The script finds it itself. */
    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val fontLicence: RegularFileProperty

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun write() {
        val list = temporaryDir.resolve("libraries.json")
        list.writeText(libraries.get())
        processes.exec {
            commandLine(
                if (OperatingSystem.current().isWindows) "python" else "python3",
                script.get().asFile,
                "--platform",
                "android",
                "--libraries",
                list,
                "--out",
                outputDirectory.get().file("THIRD_PARTY_NOTICES").asFile,
            )
        }
    }
}

/** The POM of [coordinates] and of each parent: a library's licence can be declared by a parent. */
fun pomsOf(coordinates: String): List<File> {
    val pom =
        configurations
            .detachedConfiguration(dependencies.create("$coordinates@pom"))
            .apply { isTransitive = false }
            .singleFile
    val project = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(pom).documentElement
    val nodes = project.childNodes
    val parent =
        (0 until nodes.length).map(nodes::item).filterIsInstance<Element>().find { it.tagName == "parent" }
            ?: return listOf(pom)
    fun part(tag: String) = parent.getElementsByTagName(tag).item(0).textContent.trim()
    return listOf(pom) + pomsOf("${part("groupId")}:${part("artifactId")}:${part("version")}")
}

androidComponents {
    onVariants { variant ->
        val classpath = variant.runtimeConfiguration.incoming
        val notices =
            tasks.register<ThirdPartyNoticesTask>("${variant.name}ThirdPartyNotices") {
                libraryFiles.from(classpath.artifacts.artifactFiles)
                libraries.set(
                    classpath.artifacts.resolvedArtifacts.map { artifacts ->
                        val found =
                            artifacts.groupBy { it.id.componentIdentifier }.mapNotNull { (id, files) ->
                                // A module of this build is Reframe's own.
                                if (id is ProjectComponentIdentifier) return@mapNotNull null
                                require(id is ModuleComponentIdentifier) {
                                    "${id.displayName} is not a Maven library: its licence is unknown"
                                }
                                mapOf(
                                    "group" to id.group,
                                    "name" to id.module,
                                    "version" to id.version,
                                    "files" to files.map { it.file.path },
                                    "poms" to pomsOf("${id.group}:${id.module}:${id.version}").map { it.path },
                                )
                            }
                        JsonOutput.toJson(found)
                    },
                )
                script.set(rootProject.layout.projectDirectory.file("../scripts/third-party-notices.py"))
                versionFile.set(rootProject.layout.projectDirectory.file("version.toml"))
                fontLicence.set(layout.projectDirectory.file("src/main/licences/red-hat-text.txt"))
            }
        variant.sources.assets!!.addGeneratedSourceDirectory(notices, ThirdPartyNoticesTask::outputDirectory)
    }
}
