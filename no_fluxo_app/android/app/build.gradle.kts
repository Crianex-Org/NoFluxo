plugins {
    id("com.android.application")
    id("kotlin-android")
    // TODO(push): descomentar junto com o plugin em settings.gradle.kts,
    // depois de colocar o android/app/google-services.json (flutterfire
    // configure). Ver docs/PUSH_SETUP.md.
    // id("com.google.gms.google-services")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// The Crianex Play upload key is supplied by the local release environment.
val releaseStoreFile = providers.environmentVariable("NOFLUXO_ANDROID_UPLOAD_STORE")
val releaseStorePassword = providers.environmentVariable("NOFLUXO_ANDROID_UPLOAD_PASSWORD")
val releaseKeyAlias = providers.environmentVariable("NOFLUXO_ANDROID_UPLOAD_ALIAS")

android {
    namespace = "br.unb.nofluxo.no_fluxo_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // Exigido pelo flutter_local_notifications (java.time etc. em minSdk baixo).
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        // Existing planner identity. Keep this separate from Project Agave.
        applicationId = "br.unb.nofluxo.no_fluxo_app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            releaseStoreFile.orNull?.let { storeFile = file(it) }
            storePassword = releaseStorePassword.orNull
            keyPassword = releaseStorePassword.orNull
            keyAlias = releaseKeyAlias.orNull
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

dependencies {
    implementation("androidx.work:work-runtime:2.10.1")
    implementation("androidx.concurrent:concurrent-futures:1.2.0")
    // Desugaring exigido pelo flutter_local_notifications (>= 2.1.4).
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}

// Keep debug builds available and fail store builds that lack a release key.
tasks.configureEach {
    if ((name.startsWith("pre") && name.endsWith("ReleaseBuild")) ||
        (name.startsWith("validateSigning") && name.endsWith("Release"))) {
        doFirst {
            check(releaseStoreFile.orNull?.let { file(it).isFile } == true &&
                !releaseStorePassword.orNull.isNullOrBlank() &&
                !releaseKeyAlias.orNull.isNullOrBlank()) {
                "Load the NoFluxo Android upload-key environment before building a release."
            }
            check(!releaseKeyAlias.get().equals("androiddebugkey", ignoreCase = true)) {
                "The Android debug key cannot sign a NoFluxo release."
            }
        }
    }
}
