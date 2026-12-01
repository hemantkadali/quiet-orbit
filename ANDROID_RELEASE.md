# Android release notes

The included GitHub Actions workflow builds a **debug APK** for testing. A debug APK is not a Play Store release and should not be used as a long-term update channel.

## Before a public release

1. Create a persistent Android upload/release keystore using Android Studio's signing tools.
2. Keep the keystore file and passwords outside the repository. Never commit them.
3. Configure a release signing build in the generated `android/app` Gradle project.
4. Store signing material in GitHub Actions Secrets if you automate release builds.
5. Build a signed release APK or Android App Bundle, install it on a test device, and verify that a later build updates the same installed app without uninstalling it.
6. Test backup/restore, notifications, offline behaviour, timer persistence and cloud sync on real devices before publishing.

The current workflow intentionally produces a debug artifact only. It does not create or rotate signing keys, and it does not claim Play Store readiness.
