import java.util.Properties
import java.security.KeyStore
import java.security.MessageDigest

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val keys = Properties().apply {
    val props = rootProject.file("key.properties")
    if (props.isFile) props.inputStream().use { load(it) }
    getProperty("signingFile")?.let { rootProject.file(it).inputStream().use { input -> load(input) } }
}
fun signingValue(key: String, env: String) =
    System.getenv("ANDROID_" + env)?.takeIf { it.isNotBlank() } ?: keys.getProperty(key)
val storePath = signingValue("storeFile", "STORE_FILE")
val storeSecret = signingValue("storePassword", "STORE_PASSWORD")
val aliasName = signingValue("keyAlias", "KEY_ALIAS")
val aliasSecret = signingValue("keyPassword", "KEY_PASSWORD")
val credentials = listOf(storePath, storeSecret, aliasName, aliasSecret)
val configured = credentials.all { !it.isNullOrBlank() }
require(configured || credentials.all { it.isNullOrBlank() }) { "Incomplete Android signing configuration" }

val testSigning = System.getenv("CDUT_TEST_APK") == "true"
if (configured) {
    val store = KeyStore.getInstance(rootProject.file(requireNotNull(storePath)), requireNotNull(storeSecret).toCharArray())
    val cert = requireNotNull(store.getCertificate(aliasName)) { "Missing signing certificate" }
    val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString("") { "%02x".format(it) }
    check(digest == "a2383c251756f610efae465c5f40a066eb1965741242c6306e7fffd3ef1f985e") { "Signing certificate differs from v0.3.3" }
}
tasks.configureEach {
    if (name == "preReleaseBuild") doFirst {
        check(configured || testSigning) { "Release signing required. See android/SIGNING.md" }
    }
}

android {
    namespace = "com.cdutforum.cdut_forum"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.cdutforum.cdut_forum"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (configured) create("release") {
            storeFile = rootProject.file(requireNotNull(storePath))
            storePassword = storeSecret
            keyAlias = aliasName
            keyPassword = aliasSecret
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (configured) "release" else "debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
