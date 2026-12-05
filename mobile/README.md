# Onespace mobile app (Android & iOS)

React Native app built with **Expo SDK 58** and **Expo Router**. It talks to the same Python API as the web dashboard (`../backend`), so every feature, permission and business rule is shared. The web dashboard in `../frontend` is unchanged.

Approved designs: https://claude.ai/artifact/1yoWvms6xjgJWvNLwnS4Vi

---

## 1. What is included

| Area | Screens |
|---|---|
| Sign-in | Email → 6-digit code (bearer token stored in Keychain / Keystore), server address switcher |
| Agency tabs | Home, My work, Delivery (list + board, search, filters), Approvals, More |
| From More | Monthly delivery, Needs attention, Clients, Performance, Agreements, Client funds, Monthly billing, Reports, People, Time, My profile, Audit trail, Settings |
| Settings | Agency defaults, Approval flows, Agreement templates, Delivery workflows & working calendar / leave, Automations, Integrations hub, Recurring work |
| Record detail | Client, engagement (WPD), deliverable (team delivery plan, steps, evidence, timer), campaign, agreement (print / share PDF), report (print / share PDF), connection, automation |
| Sheets (forms) | Create menu, new / edit any record, plan dates & people (preview → save), release / start / complete / return / block / unblock / log step time, completion evidence with camera or photo upload, workflow submit / approve / request changes / withdraw / share / activate / publish / reopen / revise, funds entry, reversal, log time, person, billing tracking, agreement template, delivery workflow, monthly slots, agreement preview |
| Client portal tabs | Home, Work, Agreements, Reports, Account; plus Performance and Client funds when shared. Clients approve work and accept agreements in the app |

Device features: camera / photo library (profile photo, evidence screenshots), print and “Share as PDF” for agreements and reports, CSV export through the share sheet (funds, billing), pull-to-refresh everywhere, deep links (`onespace://record/12`).

### Roles and HR (0.5)

The bottom tabs follow the signed-in role:

- **Main Admin:** Home, My work, +, Delivery, Approvals, More
- **HR:** Home, Employees, Attendance, Leave, More
- **Team Head:** Home, Team, +, Delivery, Approvals, More
- **Team Member:** Home, My tasks, Attendance, Leave, More

Punching in asks once for location permission (`expo-location`). If the person says no, the punch is still saved without a location. Because `expo-location` is a new native module, make a new development or store build (EAS) after updating; Expo Go already includes it.

### Photo uploads (0.8.2)

Photos from the camera or library are shrunk on the phone to a JPEG of at most 1600 px (with `expo-image-manipulator`) before upload. This keeps them under the server's 2 MB photo limit and turns iPhone HEIC photos into JPEG. Run `npm install`; Expo Go already includes the module, but installed apps need a new build.

### Attendance (0.8)

`src/screens/attendance.js` is the Option B design: punch strip, month calendar with the tap-a-day sheet, totals, request tiles, today's logs. Routes: `/attendance` (tab), `/my-attendance`, `/att-request?kind=&date=`, `/att-requests?kind=`, `/att-detail?id=`, `/att-report?employee_id=`, `/att-team`, `/att-approvals`, and the sheet `sheet/att-reject`. The time and date pickers are built in, so no new native module is needed.

### Leave management (0.7)

`src/screens/leave.js` has the Leave home (tabs, balance table, filters, paged list with a ⋮ menu), Apply leave (calendar pickers built in, no new native module), Request comp-off, Leave detail with the approval timeline, and Approvals. Routes: `/leave` (tab), `/my-leave`, `/leave-apply`, `/compoff-apply`, `/leave-detail?id=`, `/leave-approvals`, and the sheets `sheet/leave-reject` and `sheet/leave-cancel`.

### Quick actions (0.6)

Every home screen shows a 3 × 2 Quick actions grid (Leave, Attendance, Payslip or Payroll for HR, Documents, Opinions, Holidays) with badges, a next-holiday strip and **View all**. New screens: Payslips + payslip detail (opens the printable PDF), Payroll (HR: set salary, generate, publish), Documents (upload by camera or file with `expo-document-picker`, acknowledge policies; HR verifies or returns), Opinions (vote, surveys, ideas with upvotes; HR creates polls), Holidays (pick optional days; HR adds and edits). `expo-document-picker` is a new native module: run `npm install` and make a new development or store build.

## 2. Folder layout

```
mobile/
  app.json            App name, bundle IDs, permissions, plugins
  eas.json            Cloud build profiles (preview APK, production)
  .env.example        EXPO_PUBLIC_API_URL
  assets/             Icon, adaptive icon, splash, Mindstory logo
  src/app/            Routes (Expo Router). (tabs)/ = agency tabs, portal/ = client tabs,
                      record/[id] = record detail, sheet/* = modal forms, other files = screens
  src/screens/        Screen components (home, work, approvals, records, people, settings, record)
  src/forms/          Sheet forms (RecordForm, delivery, sheets)
  src/ui/             Design system: theme tokens, icons, kit, form controls, tab bar, shared parts
  src/lib/            API client, session state, business rules, formatting, device helpers
```

## 3. Requirements

* Node.js 20 LTS or newer, npm
* The backend running (see the main README). For a phone on Wi-Fi, start it on all interfaces:
  `uvicorn app.main:app --host 0.0.0.0 --port 8000` (inside `backend/` with the virtual environment active)
* To try the app quickly: **Expo Go** on your phone (App Store / Play Store). Every module used is included in Expo Go.
* For store builds: a free Expo account (`npx eas-cli@latest login`), an Apple Developer account for iOS, a Google Play Console account for Android.

## 4. Run it

```bash
cd mobile
npm install
npx expo start                # connects to https://onespace.myndpixel.com
# To use a backend on your own computer instead:
#   copy .env.example to .env and set EXPO_PUBLIC_API_URL=http://<your-computer-LAN-IP>:8000
```

* Phone: scan the QR code with the Camera (iOS) or Expo Go (Android). Phone and computer must be on the same Wi-Fi.
* Android emulator: press `a`. iOS simulator (macOS): press `i`.
* By default every build talks to the live server https://onespace.myndpixel.com. For a local backend use `http://10.0.2.2:8000` (Android emulator) or `http://localhost:8000` (iOS simulator) in `.env`.
* Browser: press `w`. For this one also set `ONESPACE_CORS_ORIGINS=http://localhost:8081` in `backend/.env` and restart the backend.

Find your LAN IP: Windows `ipconfig` (IPv4 Address), macOS `ipconfig getifaddr en0`, Linux `hostname -I`.

The server address can also be changed in the app: on the sign-in screen tap **Server · Change**. The app checks `/api/health` before saving it.

Sign in with a registered email. Until SMTP is configured the code is printed in the backend console and in `backend/data/mail.log`. With `python -m app.cli seed-demo` you can sign in as `admin@onespace.local` (agency) or `mira@example.test` (client portal).

## 5. Checks

```bash
npm run lint                       # ESLint (expo lint)
npx expo export --platform android # proves the Android bundle compiles
npx expo export --platform ios     # proves the iOS bundle compiles
npx expo-doctor                    # dependency / config health
```

## 6. Build for Android

Cloud build with EAS (no Android Studio needed):

```bash
npm install -g eas-cli            # or use: npx eas-cli@latest <command>
eas login
eas build:configure               # first time only; links the project to your Expo account
# set EXPO_PUBLIC_API_URL in eas.json to your HTTPS server first
eas build --platform android --profile preview      # installable .apk for testing
eas build --platform android --profile production   # .aab for Google Play
eas submit --platform android                       # upload to Play Console
```

Local build (Android Studio + JDK 17 installed): `npx expo run:android --variant release`.

## 7. Build for iOS

```bash
eas build --platform ios --profile preview      # ad-hoc build for registered devices
eas build --platform ios --profile production   # App Store build
eas submit --platform ios                       # upload to App Store Connect / TestFlight
```

EAS creates and stores the certificates and provisioning profiles for you. Local build (macOS with Xcode): `npx expo run:ios --configuration Release`.

Before publishing, change the identifiers in `app.json` if needed: `ios.bundleIdentifier` and `android.package` (currently `in.mindstory.onespace`), and bump `version`, `ios.buildNumber` and `android.versionCode` for each release.

## 8. Production server notes

* Use **HTTPS** for the API in production. Release builds of iOS (App Transport Security) and Android block plain `http://` addresses except in development. For a short LAN test of a release APK over HTTP, add the `expo-build-properties` plugin with `android.usesCleartextTraffic: true`; do not ship that to users.
* The mobile app does not use cookies or CORS; any reachable HTTPS address works.
* Over-the-air JavaScript updates: `npx expo install expo-updates`, then `eas update --branch production`.

## 9. How it connects

* `src/lib/api.js` — every call goes to `${server}/api/...` with `Authorization: Bearer <token>`. Sign-in posts `client: "mobile"` to `/api/auth/verify` and receives the token. A `401` anywhere signs the person out.
* `src/lib/os.js` — loads `/api/bootstrap` once and after every change, exactly like the web dashboard.
* `src/lib/logic.js` — the same rules the web dashboard uses to decide which buttons to offer (submit, approve, share, plan, release, evidence…). The server enforces them again.

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| “Could not reach Onespace at …” | Wrong address or the backend is not on `0.0.0.0`. Open `http://<ip>:8000/api/health` in the phone's browser; allow port 8000 in the computer's firewall. |
| No sign-in code | Check `backend/data/mail.log` or the SMTP settings; one code per minute per email. |
| Signed out unexpectedly | Sessions last 14 days, and signing out on another device does not affect this one; an administrator changing the secret key signs everyone out. |
| Camera / photos do nothing | Allow the permission in the phone's Settings → Onespace. |
| Client sees “Portal access” | The client's portal access is inactive in Clients → Edit → Client portal. |
