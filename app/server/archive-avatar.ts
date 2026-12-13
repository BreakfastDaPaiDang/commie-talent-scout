// The list can skip requests only when neither uploaded nor QQ avatars are possible.
export function archiveAvatarQQ(type: string | undefined, contacts: { type: string; value: string }[]) {
  if (type !== 'person') return;
  return contacts.find((c) => c.type.toUpperCase() === 'QQ' && /^\d{5,20}$/.test(c.value))?.value;
}
