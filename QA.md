# Android QA

GitHub runs **CI** and **Android QA** on pull requests and on pushes to main, regardless of the editor or bot. A branch without a pull request can use the Android QA workflow's **Run workflow** button. GitHub can skip runs for events created with its own workflow token. Integrations should open normal pull requests using their own GitHub identity.

CI checks the sanitized export, runs Jest and checks the Expo dependencies. Android QA builds the native debug APK, starts an Android 17 emulator and loads the commit's JavaScript. The test runner replaces both webhook addresses in a disposable copy and sends test data to a local HTTP server. A normal developer build can still reach live services.

The suite checks startup, the rating reminder, double taps, the order and ratings of all 29 sets on each day, app restart, rest expiry, logging during rest, notification actions, undo, deferral, swap and skip. It reads the app's saved history and compares it with the requests received after a failed sync and retry. It also checks bounds of the rating and log controls. Download **android-qa** from the workflow run within three days for screenshots and failure details.

## Before release

1. Wait for both workflows on the new main commit. A green pull request can have a different commit.
2. On a clean main checkout with the GitHub CLI signed in, run `npm run qa:check` to check without publishing. Fix failed checks or rerun the failed main push jobs in GitHub.
3. After release approval, use `npm run deploy:android -- "Release description"` for an update or `npm run build:android` for a preview APK. Both commands check the exact commit again. Configure a real Expo project before publishing from a fork.

Passing checks never publish an Expo release. The scripts cannot stop an authorized Expo account from publishing directly outside this repository. For exclusive enforcement, restrict publishing credentials to a protected release environment.

## Physical phone checks

For notification, timer or audio changes, use a test build with test data on a physical phone. Play music, lock the screen, let a rest expire and confirm one audible bell and recovery of music volume. Check the lock-screen controls, Bluetooth audio, and a full rest with the app in the background. The emulator checks the app's bell event and notification buttons. It cannot establish what a person hears or how a specific phone manages power.
