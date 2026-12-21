# Emulator tests (optional, need Java 25+ and firebase-tools)

    npm i -D firebase-tools @firebase/rules-unit-testing
    npx firebase emulators:exec --only firestore --project demo-peakus "node emulator-tests/rules.test.mjs"
    npx firebase emulators:exec --only firestore --project demo-peakus "npx tsx emulator-tests/session-sync.e2e.ts"

The emulator must listen on 127.0.0.1:8085 (see `emulators.firestore.port` in a local firebase.json,
or set it with `--import`/config). These run against a throwaway demo project, never your real database.
