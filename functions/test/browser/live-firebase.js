import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

// This module is substituted only in the local browser test bundle.
export const app = initializeApp({ projectId: 'demo-fol-local', apiKey: 'local-test', authDomain: 'localhost' });
export const auth = getAuth(app);
export const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8080);
connectFunctionsEmulator(getFunctions(app, 'europe-west1'), '127.0.0.1', 5001);
