// swift-tools-version:5.3
import PackageDescription

let package = Package(
  name: "NeuSessionCookies",
  platforms: [.iOS(.v13)],
  products: [.library(name: "NeuSessionCookies", type: .static, targets: ["NeuSessionCookies"])],
  dependencies: [.package(name: "Tauri", path: "../.tauri/tauri-api")],
  targets: [.target(name: "NeuSessionCookies", dependencies: [.byName(name: "Tauri")], path: "Sources")]
)
