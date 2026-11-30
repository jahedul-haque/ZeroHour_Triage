import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { getAuth, type Auth } from "firebase/auth";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  CustomProvider,
  type AppCheck,
} from "firebase/app-check";
import {
  getRemoteConfig,
  fetchAndActivate,
  getString,
  type RemoteConfig,
} from "firebase/remote-config";
import {
  getAI,
  GoogleAIBackend,
  getGenerativeModel,
  getTemplateGenerativeModel,
  InferenceMode,
  Schema,
  type AI,
  type GenerativeModel,
} from "firebase/ai";
import type { InferenceModeSetting } from "../types/triage";

// Detect if valid Firebase configuration is present
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "",
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let auth: Auth | null = null;
let appCheck: AppCheck | null = null;
let remoteConfig: RemoteConfig | null = null;
let aiService: AI | null = null;

if (typeof window !== "undefined" && isFirebaseConfigured) {
  try {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

    // Initialize App Check with local dev debug token support for hackathon evaluation
    const debugToken =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN ||
      import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN;
    if (debugToken) {
      (window as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        debugToken === "true" ? true : debugToken;
    }

    const recaptchaSiteKey = import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY;
    try {
      if (recaptchaSiteKey) {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      } else if (debugToken) {
        // Dev debug token provider
        appCheck = initializeAppCheck(app, {
          provider: new CustomProvider({
            getToken: async () => ({
              token: typeof debugToken === "string" && debugToken !== "true" ? debugToken : "DEBUG_TOKEN",
              expireTimeMillis: Date.now() + 60 * 60 * 1000,
            }),
          }),
          isTokenAutoRefreshEnabled: true,
        });
      }
    } catch (err) {
      console.warn("[AppCheck] Initialized notice:", err);
    }

    // Initialize Firestore with multi-tab persistent offline cache
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });

    auth = getAuth(app);

    // Initialize Remote Config
    try {
      remoteConfig = getRemoteConfig(app);
      remoteConfig.settings.minimumFetchIntervalMillis = 3600000;
      remoteConfig.defaultConfig = {
        default_inference_mode: "PREFER_ON_DEVICE",
      };
    } catch (rcErr) {
      console.warn("[RemoteConfig] Init warning:", rcErr);
    }

    // Initialize Official Firebase AI SDK with GoogleAIBackend
    try {
      aiService = getAI(app, { backend: new GoogleAIBackend() });
    } catch (aiErr) {
      console.warn("[FirebaseAI] Service init warning:", aiErr);
    }
  } catch (initErr) {
    console.error("[Firebase] Initialization error:", initErr);
  }
}

/**
 * Fetch default inference mode from Remote Config
 */
export async function getRemoteInferenceMode(): Promise<InferenceModeSetting> {
  if (!remoteConfig) {
    return "PREFER_ON_DEVICE";
  }
  try {
    await fetchAndActivate(remoteConfig);
    const mode = getString(remoteConfig, "default_inference_mode");
    if (
      mode === "ONLY_ON_DEVICE" ||
      mode === "PREFER_IN_CLOUD" ||
      mode === "PREFER_ON_DEVICE"
    ) {
      return mode as InferenceModeSetting;
    }
  } catch (err) {
    console.warn("[RemoteConfig] Could not fetch remote mode:", err);
  }
  return "PREFER_ON_DEVICE";
}

export {
  app,
  db,
  auth,
  appCheck,
  remoteConfig,
  aiService,
  InferenceMode,
  Schema,
  getGenerativeModel,
  getTemplateGenerativeModel,
};
