//! Initialize the Android system trust verifier before exposing application IPC.
use jni::{errors::ThrowRuntimeExAndDefault, objects::JObject, EnvUnowned};

#[jni::jni_mangle("cn.neu.portal.desktop.SessionCookiesPlugin")]
pub fn initializeTls<'caller>(
    mut env: EnvUnowned<'caller>,
    _receiver: JObject<'caller>,
    context: JObject<'caller>,
) {
    env.with_env(|env| rustls_platform_verifier::android::init_with_env(env, context))
        .resolve::<ThrowRuntimeExAndDefault>();
}
