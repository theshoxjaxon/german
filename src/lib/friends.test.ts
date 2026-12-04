import { describe, expect, it } from 'vitest';
import { UZ } from './i18n-uz';
import { cleanUsername, decideUserRoute, errorCopy, headingFallback, noDateCopy, restoreTarget, resultUi, usernameFromPath, usernameRowHidden, USERNAME_LATER_MS } from './friends';
import { qrMatrix, qrOrNull, QR_MAX_BYTES } from './qr';

describe('username check', () => {
  it('accepts 3-20 letters, digits, underscore from a letter; tolerates a leading @', () => {
    for (const ok of ['abc', 'Ali_99', '@umar', 'a'.repeat(20), 'admin1']) expect(cleanUsername(ok)).not.toBeNull();
    for (const bad of ['ab', 'a'.repeat(21), '1abc', 'a__b', 'abc_', 'ünal', 'a b', '']) expect(cleanUsername(bad)).toBeNull();
  });
});

describe('search result and error copy', () => {
  it('maps every relation to what the row offers', () => {
    expect(resultUi('none')).toMatchObject({ action: 'add', label: 'Add' });
    expect(resultUi('pending-out')).toMatchObject({ action: 'requested', disabled: true });
    expect(resultUi('pending-in')).toMatchObject({ action: 'accept' });
    expect(resultUi('cooldown')).toMatchObject({ action: 'add', disabled: true });
    expect(resultUi('cooldown').caption).toMatch(/24 hours/);
    expect(resultUi('friend').action).toBe('none');
    expect(resultUi('self').action).toBe('none');
  });
  it('turns API keys into the spec copy, anything else into the generic error', () => {
    expect(errorCopy(409, 'username.taken')).toMatch(/taken/);
    expect(errorCopy(429, 'cheer.limit')).toMatch(/cheered a lot/);
    expect(errorCopy(429, 'whatever')).toMatch(/Too many tries/);
    expect(errorCopy(429, 'username.changeLimit')).toMatch(/change your username again on \{date\}/);
    expect(UZ[errorCopy(429, 'username.changeLimit')]).toContain('{date}');
    expect(errorCopy(500, 'boom')).toMatch(/Something went wrong/);
  });
  it('has an Uzbek entry for every message', () => {
    for (const k of ['username.invalid', 'username.taken', 'invite.bad', 'friends.full']) expect(UZ[errorCopy(400, k)]).toBeTruthy();
  });
});

describe('/u/:username decision (the proxy)', () => {
  const base = { target: 'Ali', own: 'umar', friend: false };
  it('sends guests to login, the owner to /me, friends on, everyone else to the 404', () => {
    expect(decideUserRoute({ ...base, session: false })).toBe('login');
    expect(decideUserRoute({ ...base, session: true, friend: true })).toBe('next');
    expect(decideUserRoute({ ...base, session: true, target: 'UMAR' })).toBe('me');
    expect(decideUserRoute({ ...base, session: true })).toBe('not-found'); // not a friend
    expect(decideUserRoute({ ...base, session: true, own: null })).toBe('not-found'); // /me failed or unknown
    expect(decideUserRoute({ ...base, session: true, friend: false, target: 'nobody' })).toBe('not-found');
  });
  it('reads the name from the path, safely', () => {
    expect(usernameFromPath('/u/Ali_1')).toBe('Ali_1');
    expect(usernameFromPath('/u/a%20b/extra')).toBe('a b');
    expect(usernameFromPath('/u/%E0%A4%A')).toBeNull();
    expect(usernameFromPath('/friends')).toBeNull();
    expect(usernameFromPath('/u')).toBeNull();
    expect(usernameFromPath('/u/')).toBeNull();
  });
});

describe('sheet focus fallback', () => {
  it('prefers the page h1 over <main>', () => {
    const doc = (have: string[]) => ({ querySelector: (s: string) => (have.includes(s) ? s : null) });
    expect(headingFallback(doc(['main h1', 'main']))).toBe('main h1');
    expect(headingFallback(doc(['main']))).toBe('main');
    expect(headingFallback(doc([]))).toBeNull();
  });
  it('never shows "again on ." when the date is unknown', () => {
    const m = errorCopy(429, 'username.changeLimit');
    expect(noDateCopy(m, true)).toBe(m);
    expect(noDateCopy(m, false)).not.toContain('{date}');
    expect(UZ[noDateCopy(m, false)]).toBeTruthy();
    expect(noDateCopy('Other', false)).toBe('Other');
  });
});

describe('sheet focus return', () => {
  it('goes back to the opener while it is on the page, else to the fallback', () => {
    const opener = { isConnected: true }; const heading = { isConnected: true };
    expect(restoreTarget(opener, heading)).toBe(opener);
    expect(restoreTarget({ isConnected: false }, heading)).toBe(heading); // the row (or its menu) is gone
    expect(restoreTarget(null, heading)).toBe(heading);
  });
});

describe('username row on Learn', () => {
  it('stays hidden for 7 days after Later', () => {
    expect(usernameRowHidden(null, 1000)).toBe(false);
    expect(usernameRowHidden(1000, 1000 + USERNAME_LATER_MS - 1)).toBe(true);
    expect(usernameRowHidden(1000, 1000 + USERNAME_LATER_MS)).toBe(false);
  });
});

describe('QR encoder', () => {
  it('builds a square with the three finder patterns, and grows with the text', () => {
    const m = qrMatrix('https://karteikasten.app/invite/AbCdEfGhIjKlMnOpQrStUv');
    expect(m.length).toBe(33);
    for (const [x, y] of [[0, 0], [26, 0], [0, 26]]) expect([m[y][x], m[y + 1][x + 1], m[y + 3][x + 3]]).toEqual([true, false, true]);
    expect(qrMatrix('hi').length).toBe(21);
    expect(() => qrMatrix('x'.repeat(300))).toThrow();
  });
  it('qrOrNull returns null instead of throwing past the byte limit', () => {
    expect(qrOrNull('x'.repeat(QR_MAX_BYTES))).not.toBeNull();
    expect(qrOrNull('x'.repeat(QR_MAX_BYTES + 1))).toBeNull();
    expect(qrOrNull('é'.repeat(110))).toBeNull(); // 220 bytes: counted in bytes, not characters
  });
});

import { NOT_FOUND_HTML, PRIVATE_HEADERS } from './friends';
describe('private headers and the 404 body', () => {
  it('uses the three headers and a fixed body with no per-request data', () => {
    expect(PRIVATE_HEADERS).toEqual({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    expect(NOT_FOUND_HTML).toContain("We couldn't find that page.");
    expect(NOT_FOUND_HTML).toContain('Bu sahifa topilmadi.');
  });
});
