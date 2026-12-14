buildscript {
  repositories {
    google()
    maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
    mavenCentral()
  }
  dependencies {
    classpath("com.android.tools.build:gradle:8.13.1")
    classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.21")
  }
}

allprojects {
  repositories {
    google()
    maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
    mavenCentral()
    maven { url = uri("https://github.com/rustls/rustls-platform-verifier/raw/maven-archive/android-release-support/maven/") }
  }
}

tasks.register("clean").configure {
  delete("build")
}