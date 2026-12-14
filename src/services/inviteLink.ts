export interface InviteLink {
  server: string;
  room: string;
  token?: string;
}

const ROOM_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

export function buildInviteLink(invite: InviteLink): string {
  const params = new URLSearchParams({ server: invite.server, room: invite.room });
  if (invite.token) params.set('token', invite.token);
  return `hotaru://join?${params.toString()}`;
}

/** Returns null for anything that is not a well-formed `hotaru://join?...` link. */
export function parseInviteLink(text: string): InviteLink | null {
  const trimmed = text.trim();
  if (!/^hotaru:\/\/join\?/i.test(trimmed)) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(trimmed.slice(trimmed.indexOf('?') + 1));
  } catch {
    return null;
  }
  const server = (params.get('server') || '').trim();
  const room = (params.get('room') || '').trim();
  const token = (params.get('token') || '').trim();
  if (!server || !ROOM_PATTERN.test(room)) return null;
  if (!/^(wss?|https?):\/\/[^\s]+$/i.test(server)) return null;
  return { server, room, ...(token ? { token } : {}) };
}
