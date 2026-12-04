pluginManagement {
  repositories {
    // Google-hosted Maven Central mirror avoids repo.maven.apache.org rate limits.
    maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
    gradlePluginPortal()
    google()
  }
}
