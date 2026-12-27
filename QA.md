# Android QA

GitHub runs **CI** and **Android QA** on pull requests and on pushes to main, regardless of the editor or bot. A branch without a pull request can use the Android QA workflow's **Run workflow** button. GitHub can skip runs for events created with its own workflow token. Integrations should open normal pull requests using their own GitHub identity.

CI checks the sanitized export, runs Jest and checks the Expo dependencies. Android QA builds the native debug APK, starts an Android 17 emulator and loads the commit's JavaScript. The test runner replaces all three webhook addresses in a disposable copy and sends test data to a local HTTP server. A normal developer build can still reach live services.

The suite checks startup, the rating reminder, double taps, the order and ratings of all 29 sets on each day, app restart, rest expiry, logging during rest, notification actions, undo, deferral, swap and skip. Notification checkpoints reopen the shade, require the posted title, and re-read the action button immediately before tapping because the rest widget updates every second. It reads the app's saved history and compares it with the requests received after a failed sync and retry. It also checks bounds of the rating and log controls. Download **android-qa** from the workflow run within three days for screenshots and failure details.

After checking the original program, the disposable emulator clears its app data, selects Partner and checks the first superset and restart with backup disconnected. Jest walks both Partner workouts, including ab timers, manual treadmill results and returning to a swapped exercise. It tests backup and restore with a local mock Sheet.

### Galaxy S25 layout checks

Every Android QA run keeps the 1080 × 1920 checks and then runs Partner’s workouts at 1080 × 2340 with three-button navigation at 480 and 420 dpi. The tests check for dark status icons, motion in the exercise video and a fully visible Log set button above the navigation bar on set two. They verify that the Rest label appears between sets and stays off the active ab timer. They also restart the app, switch to day B, resume and reset the ab timer and log a treadmill result. Some sets are skipped to reach these screens.

Look for `s25-480-*` and `s25-420-*` in the **android-qa** screenshots. These checks use Android’s emulator. Samsung One UI, the camera cutout, lock-screen behavior and power management still require a physical phone.

## Before release

1. Wait for both workflows on the new main commit. A green pull request can have a different commit.
2. On a clean main checkout with the GitHub CLI signed in, run `npm run qa:check` to check without publishing. Fix failed checks or rerun the failed main push jobs in GitHub.
3. After release approval, use `npm run deploy:android -- "Release description"` for an update or `npm run build:android` for a preview APK. Both commands check the exact commit again. Configure a real Expo project before publishing from a fork.
4. An update can also be published from the **OTA publish** workflow (`workflow_dispatch` on `main`). A human must approve before triggering it. The job needs the `EXPO_TOKEN` repo secret, checks that CI and Android QA succeeded on that commit (including a later successful rerun of the same run), and confirms `expo.version` matches `expected_runtime` (default `1.6.1`). Set `dry_run` to run those checks without publishing. `npm run deploy:android` remains the local alternative.

Passing checks never publish an Expo release. The scripts cannot stop an authorized Expo account from publishing directly outside this repository. For exclusive enforcement, restrict publishing credentials to a protected release environment.

## Physical phone checks

For notification, timer or audio changes, use a test build with test data on a physical phone. Play music, lock the screen, let a rest expire and confirm one audible bell and recovery of music volume. Check the lock-screen controls, Bluetooth audio, and a full rest with the app in the background. The emulator checks the app's bell event and notification buttons. It cannot establish what a person hears or how a specific phone manages power.
