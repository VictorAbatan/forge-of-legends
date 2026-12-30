// In-memory Firebase stand-in used only by the local browser smoke test.
const character = {
  uid: "test-player", name: "Test Hero", rank: "Wanderer", level: 1, xp: 0, xpMax: 100,
  hp: 110, hpMax: 110, mana: 55, manaMax: 55, statPoints: 20, gold: 2000,
  race: "Human", charClass: "Warrior", deity: "Veil", inventory: [],
  equipment: {}, kingdom: "Solmere", stats: { str: 10, int: 10, def: 10, dex: 10 },
};
const user = { uid: "test-player", email: "test@example.invalid" };
const app = {};
const auth = { currentUser: user };
export const initializeApp = () => app, getApp = () => app, getAuth = () => auth;
export const getFirestore = () => ({}), getStorage = () => ({}), getFunctions = () => ({});
export const onAuthStateChanged = (_, next) => { queueMicrotask(() => next(user)); return () => {}; };
export const signOut = async () => {}, signInWithEmailAndPassword = async () => ({ user });
export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
export const doc = (_, ...path) => ({ path: path.join("/") });
export const collection = doc;
export const query = (ref, ...constraints) => ({ ...ref, constraints });
export const where = (...args) => args, orderBy = (...args) => args;
export const limit = n => n, limitToLast = n => n;
export const startAfter = cursor => ({ cursor });
const snapshot = ref => {
  const data = ref?.path === "characters/test-player" ? character
    : ref?.path === "users/test-player" ? { role: "player" } : null;
  return { id: ref?.path?.split("/").at(-1), exists: () => !!data, data: () => data,
    docs: [], empty: true, size: 0, metadata: { hasPendingWrites: false },
    forEach: () => {}, docChanges: () => [] };
};
export const getDoc = async ref => snapshot(ref), getDocFromServer = getDoc;
export const getDocs = async ref => snapshot(ref);
export const onSnapshot = (ref, optionsOrNext, callback) => {
  const next = typeof optionsOrNext === "function" ? optionsOrNext : callback;
  let active = true;
  queueMicrotask(() => { if (active) next(snapshot(ref)); });
  return () => { active = false; };
};
export const setDoc = async () => {}, updateDoc = async () => {}, deleteDoc = async () => {};
export const addDoc = async () => ({ id: "local" });
export const serverTimestamp = () => new Date(), increment = n => n;
export const arrayUnion = (...args) => args, arrayRemove = (...args) => args;
export const runTransaction = async (_, fn) => fn({ get: getDoc, update: () => {}, set: () => {} });
export const writeBatch = () => ({ set: () => {}, update: () => {}, delete: () => {}, commit: async () => {} });
export const httpsCallable = () => async () => ({ data: {} });
export const ref = () => ({}), uploadBytes = async () => ({}), getDownloadURL = async () => "";
