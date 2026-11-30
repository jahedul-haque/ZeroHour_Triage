# ZeroHour Triage

**AI medic assistant when every minute counts**

ZeroHour Triage helps disaster responders turn field observations into structured triage drafts. It uses Chrome AI offline when the local model is ready and Firebase AI in the cloud when connected.

## Set up Firebase

1. Create a Firebase project and register a **Web app**. Copy `.env.example` to `.env.local` if it doesn't already exist. Fill in the matching `VITE_FIREBASE_*` values from **Project settings → General → Your apps**. The measurement ID is optional.
2. In **Authentication**, enable **Email/Password** and **Anonymous**. Add a user and copy their **UID**.
3. Create the default **Firestore Database**. Publish the rules from [firestore.rules](firestore.rules), merging them with existing rules if the project is shared. In **Data**, create a document in `fieldsync_users` with the user's UID as the document ID. Add `enabled` as a Boolean set to `true`.
4. To use cloud extraction, set up **Firebase AI Logic** with the **Gemini Developer API**. If App Check is enforced, use the [Firebase debug provider instructions](https://firebase.google.com/docs/app-check/web/debug-provider) for localhost. ZeroHour Triage enables debug mode when `VITE_APPCHECK_DEBUG_TOKEN=true` in `.env.local`.

## Start the app

Install a current Node.js LTS release, then run these commands in PowerShell from the project folder.

```powershell
npm.cmd install
npm.cmd run dev
npm ci
npm run dev -- --host localhost --port 5174 --strictPort
```

Open [http://localhost:5173](http://localhost:5173) or the URL printed in PowerShell. Sign in with the Firebase user you created, or choose **Local workspace**. Restart the dev server after editing `.env.local`.

Local records sync when the app is open and reconnects. You can also select **Sync to Firebase** to retry. Without an account, Firebase stores a private backup for that browser's anonymous session. After you sign in with an approved account, records still in that browser sync to the shared Firebase workspace.
