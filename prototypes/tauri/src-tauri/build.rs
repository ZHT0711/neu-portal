fn main() {
    tauri_build::build();
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        // Use the same Tauri Swift API as this Cargo build, rather than an
        // independently versioned checkout in the generated Xcode project.
        let api = std::path::PathBuf::from(
            std::env::var_os("DEP_TAURI_IOS_LIBRARY_PATH").expect("Tauri iOS API path missing"),
        );
        let generated = std::path::Path::new(".tauri");
        std::fs::create_dir_all(generated).expect("create Swift dependency directory");
        let link = generated.join("tauri-api");
        if link.symlink_metadata().is_ok() {
            std::fs::remove_file(&link).expect("replace generated Swift API symlink");
        }
        std::os::unix::fs::symlink(api, link).expect("link Tauri Swift dependency");
        tauri_utils::build::link_apple_library("NeuSessionCookies", "ios");
        println!("cargo:rerun-if-env-changed=DEP_TAURI_IOS_LIBRARY_PATH");
        println!("cargo:rerun-if-changed=ios");
    }
}
