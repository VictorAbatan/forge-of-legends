// Shared chat destination for duel and trade cards.
export function chatMessagesPath(tab, locationId) {
  if (tab === 'general') return ['general-chat', 'global', 'messages'];
  if (locationId) return ['chats', locationId, 'messages'];
  return null;
}
