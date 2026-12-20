// A returning guest needs BOTH the original link and this browser's storage.
// Only the guest access key is wrapped. Media stays in the browser's IndexedDB.
// No room keys, audio or invitation fragments are sent to a discovery service.
const encoder = new TextEncoder();
function protection(room, member, iv) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify([location.origin, room, member])) };
}
async function keyFromInvitation(invitation) {
  const bytes = atob(invitation.replace(/-/g, '+').replace(/_/g, '/') + '=');
  if (bytes.length !== 32) throw Error('Ungültiger Einladungslink.');
  return crypto.subtle.importKey(
    'raw',
    Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function keepForUpload(room, member, invitation, token) {
  const key = await keyFromInvitation(invitation);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(protection(room, member, iv), key, encoder.encode(token));
  return { room, iv, data };
}
export async function recoverSeat(take, room, invitation) {
  if (take.complete || take.recovery?.room !== room) return null;
  const { iv, data } = take.recovery;
  try {
    const key = await keyFromInvitation(invitation);
    const raw = await crypto.subtle.decrypt(protection(room, take.member, iv), key, data);
    return new TextDecoder().decode(raw);
  } catch {
    return null;
  }
}
// A second tab may never mark a still running recorder as crashed.
export async function holdSeat(member) {
  if (!navigator.locks)
    throw Error(
      'Dieser Browser kann keine zweite Aufnahme im selben Profil ausschließen. Bitte verwende einen aktuellen Browser.',
    );
  let unlock;
  const released = new Promise((resolve) => (unlock = resolve));
  await new Promise((ok, no) => {
    navigator.locks
      .request('aufnahmestudio-' + member, { ifAvailable: true }, (lock) => {
        if (!lock) {
          no(Error('Das Gespräch ist noch in einem anderen Tab geöffnet. Schließe ihn erst nach der Aufnahme.'));
          return;
        }
        ok();
        return released;
      })
      .catch(no);
  });
  return unlock;
}
