import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
};

export function isFirebaseClientConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey.trim() &&
      firebaseConfig.authDomain.trim() &&
      firebaseConfig.projectId.trim()
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

function getFirebaseAuthInstance(): Auth {
  if (!isFirebaseClientConfigured()) {
    throw new Error(
      'Firebase client configuration (VITE_FIREBASE_*) is not set. Configure environment variables before signing in.'
    );
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  return cachedAuth;
}

export async function signInWithGoogleFirebase(): Promise<{
  user: User;
  idToken: string;
}> {
  const auth = getFirebaseAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  const idToken = await credential.user.getIdToken(true);
  return { user: credential.user, idToken };
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseClientConfigured()) return;
  const auth = getFirebaseAuthInstance();
  await signOut(auth);
}

export function subscribeToFirebaseTokenChanges(
  onToken: (token: string | null) => void
): () => void {
  if (!isFirebaseClientConfigured()) return () => {};
  const auth = getFirebaseAuthInstance();
  return onIdTokenChanged(auth, async (user) => {
    if (!user) {
      onToken(null);
      return;
    }
    try {
      const token = await user.getIdToken();
      onToken(token);
    } catch {
      onToken(null);
    }
  });
}
