import groovy.json.JsonSlurper

plugins {
    id("com.android.application") version "8.11.1"
}

val projectVersion = (JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>)["version"] as String
val versionParts = projectVersion.split('.').map(String::toInt)
val tickTickBridge = providers.environmentVariable("VITE_TICKTICK_BRIDGE_URL").orElse("").get()
require(tickTickBridge.isEmpty() || tickTickBridge.matches(Regex("https://[a-zA-Z0-9.-]+"))) { "Укажите HTTPS-адрес Worker без пути." }

android {
    namespace = "life.playyourlife.android"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "life.playyourlife.android"
        minSdk = 26
        targetSdk = 35
        versionCode = versionParts[0] * 1_000_000 + versionParts[1] * 1_000 + versionParts[2]
        versionName = projectVersion
        buildConfigField("String", "TICKTICK_BRIDGE", "\"$tickTickBridge\"")
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        create("preview") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets.named("main") {
        assets.srcDir(rootProject.file("../work/android-web"))
        res.srcDir(rootProject.file("../work/android-res"))
    }
}
