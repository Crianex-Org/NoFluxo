import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing comes from android/key.properties (never committed):
// storeFile, storePassword, keyAlias, keyPassword. Release never uses the debug key.
// Debug builds remain available without production signing material.
val keyProperties = Properties().apply {
    val file = rootProject.file("key.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    namespace = "com.crianex.nofluxo_estudos"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        // Existing Google Play app confirmed by the maintainer on 2026-10-20.
        applicationId = "com.crianex.nofluxo_estudos"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            if (keyProperties.isNotEmpty()) {
                storeFile = file(keyProperties.getProperty("storeFile"))
                storePassword = keyProperties.getProperty("storePassword")
                keyAlias = keyProperties.getProperty("keyAlias")
                keyPassword = keyProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

flutter {
    source = "../.."
}

// Validate at task execution so developers can still run ordinary debug builds.
tasks.configureEach {
    if ((name.startsWith("pre") && name.endsWith("ReleaseBuild")) ||
        (name.startsWith("validateSigning") && name.endsWith("Release"))) {
        doFirst {
            val required = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
            check(required.all { !keyProperties.getProperty(it).isNullOrBlank() }) {
                "Release requires complete android/key.properties; debug signing is forbidden."
            }
            check(!keyProperties.getProperty("keyAlias").equals("androiddebugkey", ignoreCase = true)) {
                "The Android debug key cannot sign a store release."
            }
        }
    }
}
