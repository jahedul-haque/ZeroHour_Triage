import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Activity, Loader2, LockKeyhole } from "lucide-react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type Auth, type User } from "firebase/auth";
import { doc, onSnapshot, type Firestore } from "firebase/firestore";
import { auth, db } from "../lib/firebase";

type WorkspaceContent = (signOut: () => void) => ReactNode;

const signInErrors: Record<string, string> = {
  "auth/invalid-credential": "Check your email and password and try again.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/wrong-password": "Check your email and password and try again.",
  "auth/user-not-found": "Check your email and password and try again.",
  "auth/user-disabled": "This account is disabled. Contact your administrator.",
  "auth/network-request-failed": "Could not reach Firebase. Check your connection and try again.",
  "auth/operation-not-allowed": "Email and password sign-in must be enabled in Firebase Authentication.",
  "auth/too-many-requests": "Too many attempts. Wait a moment before trying again.",
};

function AuthenticationPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-blue-50/60 px-4 py-10 text-slate-900">
      <section aria-labelledby="auth-title" className="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 flex items-center gap-2.5 text-sm font-semibold text-blue-900">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-100 text-blue-700">
            <Activity aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <p>ZeroHour Triage</p>
            <p className="text-xs font-normal text-slate-600">AI medic assistant when every minute counts</p>
          </div>
        </div>
        <h1 id="auth-title" className="mb-2 text-2xl font-semibold tracking-tight text-blue-950">{title}</h1>
        {children}
      </section>
    </main>
  );
}

function ContinueLocally({ onUseLocal }: { onUseLocal: () => void }) {
  return (
    <button type="button" onClick={onUseLocal} className="mt-4 min-h-10 rounded-lg border border-blue-200 px-3 text-sm font-medium text-blue-800 hover:bg-blue-50">
      Continue without signing in
    </button>
  );
}

function SignInForm({ firebaseAuth, onUseLocal }: { firebaseAuth: Auth; onUseLocal: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSigningIn) return;
    setIsSigningIn(true);
    setError("");
    try {
      await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? "";
      setError(signInErrors[code] ?? "Could not sign in. Try again or contact your administrator.");
    } finally {
      setPassword("");
      setIsSigningIn(false);
    }
  }

  return (
    <AuthenticationPanel title="Sign in">
      <p className="text-sm text-slate-600">Use the email and password provided by your workspace administrator.</p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <label className="grid gap-1.5 text-sm font-medium text-slate-800">
          Email
          <input
            type="email"
            name="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </label>
        <label className="grid gap-1.5 text-sm font-medium text-slate-800">
          Password
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </label>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <button
          type="submit"
          disabled={isSigningIn}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
        >
          {isSigningIn
            ? <><Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" /> Signing in...</>
            : <><LockKeyhole aria-hidden="true" className="h-4 w-4" /> Sign in</>}
        </button>
      </form>
      <ContinueLocally onUseLocal={onUseLocal} />
    </AuthenticationPanel>
  );
}

function WorkspaceAccess({ user, firestore, isOnline, onUseLocal, onSignOut, children }: {
  user: User;
  firestore: Firestore;
  isOnline: boolean;
  onUseLocal: () => void;
  onSignOut: () => void;
  children: WorkspaceContent;
}) {
  const [access, setAccess] = useState<"checking" | "allowed" | "denied" | "unavailable">("checking");

  useEffect(() => onSnapshot(
    doc(firestore, "fieldsync_users", user.uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache && navigator.onLine) return;
      const isEnabled = snapshot.data()?.enabled === true;
      setAccess(isEnabled ? "allowed" : snapshot.metadata.fromCache ? "unavailable" : "denied");
    },
    (error) => setAccess(error.code === "permission-denied" ? "denied" : "unavailable"),
  ), [firestore, user.uid]);

  useEffect(() => {
    if (!isOnline && access !== "allowed") onUseLocal();
  }, [access, isOnline, onUseLocal]);

  if (access === "allowed") return children(onSignOut);
  if (!isOnline) return null;

  return (
    <AuthenticationPanel title={access === "denied" ? "Workspace access required" : "Verifying access"}>
      {access === "checking" && <p role="status" className="text-sm text-slate-600">Checking your account...</p>}
      {access === "denied" && (
        <p role="alert" className="text-sm text-slate-600">Your account needs workspace access. Contact your workspace administrator.</p>
      )}
      {access === "unavailable" && (
        <p role="alert" className="text-sm text-slate-600">Could not verify access. Check your connection and reload.</p>
      )}
      <button type="button" onClick={onSignOut} className="mt-5 min-h-10 rounded-lg border border-blue-200 px-3 text-sm font-medium text-blue-800 hover:bg-blue-50">
        Sign out
      </button>
      <div><ContinueLocally onUseLocal={onUseLocal} /></div>
    </AuthenticationPanel>
  );
}

export function FirebaseAccess({ children, isOnline, onUseLocal }: {
  children: WorkspaceContent;
  isOnline: boolean;
  onUseLocal: () => void;
}) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser?.providerData.some(({ providerId }) => providerId === "password") ? currentUser : null);
    });
  }, []);

  useEffect(() => {
    if (!isOnline && !user) onUseLocal();
  }, [isOnline, user, onUseLocal]);

  if (!isOnline && !user) return null;

  if (!auth || !db) {
    return (
      <AuthenticationPanel title="Firebase unavailable">
        <p role="alert" className="text-sm text-slate-600">Check the Firebase configuration and restart ZeroHour Triage.</p>
        <ContinueLocally onUseLocal={onUseLocal} />
      </AuthenticationPanel>
    );
  }

  if (user === undefined) {
    return (
      <AuthenticationPanel title="Opening ZeroHour Triage">
        <p role="status" className="text-sm text-slate-600">Checking your sign-in session...</p>
        <ContinueLocally onUseLocal={onUseLocal} />
      </AuthenticationPanel>
    );
  }

  if (!user) return <SignInForm firebaseAuth={auth} onUseLocal={onUseLocal} />;

  const firebaseAuth = auth;
  function handleSignOut() {
    setSessionError("");
    void signOut(firebaseAuth).catch(() => setSessionError("Could not sign out. Try again."));
  }

  return (
    <>
      {sessionError && <p role="alert" className="bg-rose-50 p-3 text-center text-sm text-rose-800">{sessionError}</p>}
      <WorkspaceAccess key={user.uid} user={user} firestore={db} isOnline={isOnline} onUseLocal={onUseLocal} onSignOut={handleSignOut}>
        {children}
      </WorkspaceAccess>
    </>
  );
}
