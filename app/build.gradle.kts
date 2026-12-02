plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "br.com.cifrasdamissa"
    compileSdk = 34

    defaultConfig {
        applicationId = "br.com.cifrasdamissa"
        minSdk = 26
        targetSdk = 34
        // o GitHub incrementa a versão a cada build
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    // Chave fixa: assim cada nova versão instala por cima da anterior sem perder as cifras.
    signingConfigs {
        create("cifras") {
            storeFile = file("cifras.keystore")
            storePassword = "cifras123"
            keyAlias = "cifras"
            keyPassword = "cifras123"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("cifras")
        }
        debug {
            signingConfig = signingConfigs.getByName("cifras")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.1")
    implementation("androidx.webkit:webkit:1.11.0")
}
