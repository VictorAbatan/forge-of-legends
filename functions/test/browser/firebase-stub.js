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
const deityCharacter = { uid: "test-player", name: "Test Deity", rank: "Wanderer", level: 1,
  charClass: "Veil", deity: "Veil", role: "deity", faction: null, inventory: [], equipment: {} };
const deityTestMembers = Array.from({ length: 53 }, (_, index) => {
  const id = "member-" + String(index + 1).padStart(3, "0");
  return { id, value: { uid: id, name: "Member " + (index + 1), rank: "Follower", level: index + 1,
    deity: "Veil", faction: "Dawn", kingdom: "Solmere", gold: 100, hp: 100, hpMax: 100 } };
});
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
  const data = ref?.path === "characters/test-player" ? (globalThis.__FOL_DEITY_TEST ? deityCharacter : character)
    : ref?.path === "users/test-player" ? { role: globalThis.__FOL_DEITY_TEST ? "deity" : "player" } : null;
  return { id: ref?.path?.split("/").at(-1), exists: () => !!data, data: () => data,
    docs: [], empty: true, size: 0, metadata: { hasPendingWrites: false },
    forEach: () => {}, docChanges: () => [] };
};
export const getDoc = async ref => snapshot(ref), getDocFromServer = getDoc;
const memberQuery = (ref, applyPage = true) => {
  if (!globalThis.__FOL_DEITY_TEST || ref?.path !== "characters") return null;
  const filter = ref.constraints?.find(item => Array.isArray(item) && item.length === 3 && item[1] === "==");
  let rows = filter?.[0] === "deity" ? [...deityTestMembers, { id: "test-player", value: deityCharacter }] : deityTestMembers;
  if (filter) rows = rows.filter(row => row.value[filter[0]] === filter[2]);
  const cursor = applyPage ? ref.constraints?.find(item => item?.cursor)?.cursor : null;
  if (cursor) rows = rows.filter(row => row.id > cursor.id);
  const max = applyPage ? ref.constraints?.find(item => typeof item === "number") : null;
  return rows.slice(0, max || rows.length).map(row => ({ id: row.id, data: () => row.value }));
};
export const getDocs = async ref => {
  if (globalThis.__FOL_DEITY_TEST && String(ref?.path || "").startsWith("activity/")) {
    return { docs: [{ id: "event-1", data: () => ({ icon: "✨", message: "Member activity", timestamp: { toMillis: () => 1000, toDate: () => new Date(1000) } }) }], empty: false, size: 1 };
  }
  const docs = memberQuery(ref);
  return docs ? { docs, empty: !docs.length, size: docs.length } : snapshot(ref);
};
export const getCountFromServer = async ref => ({ data: () => ({ count: memberQuery(ref, false)?.length || 0 }) });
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
