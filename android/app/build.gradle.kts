import groovy.json.JsonSlurper

plugins {
    id("com.android.application") version "8.11.1"
}

val projectVersion = (JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>)["version"] as String
val versionParts = projectVersion.split('.').map(String::toInt)
val tickTickBridge = providers.environmentVariable("VITE_TICKTICK_BRIDGE_URL").orElse("").get()
require(tickTickBridge.isEmpty() || tickTickBridge.matches(Regex("https://[a-zA-Z0-9.-]+"))) { "Укажите HTTPS-адрес Worker без пути." }
val zenMoneyBridge = providers.environmentVariable("VITE_ZENMONEY_BRIDGE_URL").orElse("").get()
require(zenMoneyBridge.isEmpty() || zenMoneyBridge.matches(Regex("https://[a-zA-Z0-9.-]+"))) { "Укажите HTTPS-адрес подключения Дзен-мани без пути." }
val oneDriveClient = providers.environmentVariable("VITE_ONEDRIVE_CLIENT_ID").orElse("").get()
require(oneDriveClient.isEmpty() || oneDriveClient.matches(Regex("[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"))) { "Проверьте Application (client) ID Microsoft." }
val signingVariableNames = listOf("PYL_RELEASE_KEYSTORE", "PYL_RELEASE_STORE_PASSWORD", "PYL_RELEASE_KEY_ALIAS", "PYL_RELEASE_KEY_PASSWORD")
val releaseSigning = signingVariableNames.associateWith { providers.environmentVariable(it).orNull }
val hasReleaseSigning = releaseSigning.values.all { !it.isNullOrBlank() }
val requestingRelease = gradle.startParameter.taskNames.any { it.substringAfterLast(':') == "assembleRelease" }
require(!requestingRelease || hasReleaseSigning) { "Для сборки релиза укажите ${signingVariableNames.joinToString()}." }

android {
    namespace = "life.playyourlife.android"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "life.playyourlife.android"
        testInstrumentationRunner = "life.playyourlife.android.PopupCheck"
        minSdk = 26
        targetSdk = 35
        versionCode = versionParts[0] * 1_000_000 + versionParts[1] * 1_000 + versionParts[2]
        versionName = projectVersion
        buildConfigField("String", "ONEDRIVE_CLIENT", "\"$oneDriveClient\"")
        buildConfigField("String", "TICKTICK_BRIDGE", "\"$tickTickBridge\"")
        buildConfigField("String", "ZENMONEY_BRIDGE", "\"$zenMoneyBridge\"")
    }

    buildFeatures { buildConfig = true }
    testBuildType = "preview"

    signingConfigs {
        if (hasReleaseSigning) create("distribution") {
            storeFile = file(releaseSigning.getValue("PYL_RELEASE_KEYSTORE")!!)
            storePassword = releaseSigning.getValue("PYL_RELEASE_STORE_PASSWORD")
            keyAlias = releaseSigning.getValue("PYL_RELEASE_KEY_ALIAS")
            keyPassword = releaseSigning.getValue("PYL_RELEASE_KEY_PASSWORD")
        }
    }

    buildTypes {
        create("preview") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
        }
        create("parallel") {
            initWith(getByName("preview"))
            applicationIdSuffix = ".sync"
        }
        getByName("release") {
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("distribution")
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
