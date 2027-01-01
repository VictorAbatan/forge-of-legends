// Send faction mission notifications in Firestore-safe cursor pages.
export async function notifyFactionMembers(api, faction, notification, pageSize = 300) {
  let cursor = null;
  let notified = 0;

  while (true) {
    const constraints = [api.where("faction", "==", faction)];
    if (cursor) constraints.push(api.startAfter(cursor));
    constraints.push(api.limit(pageSize));

    const page = await api.getDocs(api.query(api.collection(api.db, "characters"), ...constraints));
    if (page.empty || page.docs.length === 0) break;

    const batch = api.writeBatch(api.db);
    for (const member of page.docs) {
      batch.set(api.doc(api.collection(api.db, "notifications")), {
        ...notification,
        uid: member.id,
        timestamp: api.serverTimestamp(),
      });
    }
    await batch.commit();
    notified += page.docs.length;
    cursor = page.docs[page.docs.length - 1];
    if (page.docs.length < pageSize) break;
  }

  return notified;
}
