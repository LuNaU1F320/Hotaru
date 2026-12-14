import { describe, expect, it } from 'vitest';
import { buildInviteLink, parseInviteLink } from '../inviteLink';
import { projectIdFromRoom, roomForProject, serverKey } from '../serverBookmarks';

describe('invite link', () => {
  it('round-trips with and without token', () => {
    const withToken = buildInviteLink({ server: 'https://abc.trycloudflare.com', room: 'hotaru-p-proj-1', token: 'a b&c' });
    expect(parseInviteLink(withToken)).toEqual({ server: 'https://abc.trycloudflare.com', room: 'hotaru-p-proj-1', token: 'a b&c' });
    const without = buildInviteLink({ server: 'ws://100.64.0.1:38124', room: 'hotaru-p-x' });
    expect(parseInviteLink(without)).toEqual({ server: 'ws://100.64.0.1:38124', room: 'hotaru-p-x' });
  });

  it('rejects malformed links', () => {
    expect(parseInviteLink('https://example.com')).toBeNull();
    expect(parseInviteLink('hotaru://join?server=javascript:alert(1)&room=a')).toBeNull();
    expect(parseInviteLink('hotaru://join?server=ws://h:1&room=../x')).toBeNull();
  });
});

describe('room helpers', () => {
  it('maps project ids to rooms and back', () => {
    expect(roomForProject('proj-123')).toBe('hotaru-p-proj-123');
    expect(roomForProject('a b/c')).toBe('hotaru-p-a_b_c');
    expect(projectIdFromRoom('hotaru-p-proj-123')).toBe('proj-123');
    expect(projectIdFromRoom('hotaru-v3')).toBe('srv-hotaru-v3');
  });

  it('recognises the same server', () => {
    expect(serverKey('WS://Host:1/')).toBe(serverKey('http://host:1'));
  });
});
