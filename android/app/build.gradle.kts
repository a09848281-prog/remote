plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "jp.remote.control"
    compileSdk = 35
    defaultConfig {
        applicationId = "jp.remote.control"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "0.2.0-dev"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("io.github.webrtc-sdk:android:150.7871.10")
    implementation("io.ably.pubsub:device:2.2.0")
    implementation("com.google.zxing:core:3.5.3")
}
