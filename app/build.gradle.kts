plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val signingStorePath = providers.environmentVariable("MODE_SL_KEYSTORE_PATH").orNull
val signingStorePassword = providers.environmentVariable("MODE_SL_KEYSTORE_PASSWORD").orNull
val signingKeyAlias = providers.environmentVariable("MODE_SL_KEY_ALIAS").orNull
val signingKeyPassword = providers.environmentVariable("MODE_SL_KEY_PASSWORD").orNull
val hasReleaseSigning = !signingStorePath.isNullOrBlank() &&
    !signingStorePassword.isNullOrBlank() &&
    !signingKeyAlias.isNullOrBlank() &&
    !signingKeyPassword.isNullOrBlank()
val workflowVersionCode = providers.environmentVariable("GITHUB_RUN_NUMBER").orNull?.toIntOrNull()
val workflowVersionName = providers.environmentVariable("GITHUB_REF_NAME").orNull
    ?.takeIf { it.matches(Regex("v\\d+(\\.\\d+)*")) }
    ?.removePrefix("v")

android {
    namespace = "com.reka.modesl"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.reka.modesl"
        minSdk = 26
        targetSdk = 35
        versionCode = maxOf(3, workflowVersionCode ?: 3)
        versionName = workflowVersionName ?: "2.1.0"
    }

    signingConfigs {
        create("distribution") {
            if (hasReleaseSigning) {
                storeFile = file(signingStorePath!!)
                storePassword = signingStorePassword
                keyAlias = signingKeyAlias
                keyPassword = signingKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("distribution")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("distribution")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
}
