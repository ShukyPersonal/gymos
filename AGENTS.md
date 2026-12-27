# Android releases

Use the same checks for every change, including changes from Codex and Grok.

- Run `npm test -- --runInBand` before pushing. Open a pull request and wait for CI and Android QA.
- Get the owner's approval before merging or publishing. A passing test does not grant approval.
- After a merge, wait for both GitHub workflows on the new main commit. Check with `npm run qa:check`.
- From a clean main checkout use `npm run deploy:android -- "Release description"` for JavaScript updates or `npm run build:android` for native APKs. Never call EAS directly to bypass the checks.
- After owner approval, a JavaScript update can also be published by running the **OTA publish** workflow on `main`. That job requires the `EXPO_TOKEN` repo secret and the same CI and Android QA checks. Keep `npm run deploy:android` as the local alternative.
- Keep the QA scripts and release rules in sync between editions. See [Android QA](QA.md).
