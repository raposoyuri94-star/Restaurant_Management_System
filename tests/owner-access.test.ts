import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './database.ts';
import { hash, verify } from '../lib/db.ts';
import { isPlatformOwner, platformOwnerEmail } from '../lib/platform-owner.ts';
import { StudioAccess, STUDIO_COOKIE } from '../scripts/studio-access.ts';

test('platform-wide access is denied unless the configured owner matches exactly', () => {
  assert.equal(platformOwnerEmail(''), undefined);
  assert.equal(isPlatformOwner('owner@example.test', ''), false);
  assert.equal(isPlatformOwner(' OWNER@EXAMPLE.TEST ', 'owner@example.test'), true);
  assert.equal(isPlatformOwner('staff@example.test', 'owner@example.test'), false);
  assert.equal(isPlatformOwner('owner@example.test.evil', 'owner@example.test'), false);
});

test('only the owner can set up and authenticate to the database viewer', async () => {
  const db = await testDatabase();
  const owner = 'owner@example.test';
  const access = new StudioAccess(db, owner);
  const now = Date.now();
  const key = (await access.prepareSetup(now))!;
  assert.equal(access.canSetup('wrong', now), false);
  assert.equal(access.canSetup(key, now + 15 * 60_000), false);
  assert.equal(await access.createOwner(key, 'short', now), false);
  assert.equal(await access.createOwner(key, 'a-private-owner-password', now), true);
  assert.equal(await access.createOwner(key, 'replacement-password', now), false);
  const row = (await db.prepare('SELECT password FROM admins WHERE email=?').get(owner))!;
  assert.notEqual(row.password, 'a-private-owner-password');
  assert.ok(verify('a-private-owner-password', String(row.password)));
  await db
    .prepare('INSERT INTO admins(email,password,created_at) VALUES(?,?,?)')
    .run('other@example.test', hash('another-private-password'), now);
  assert.equal(await access.login('other@example.test', 'another-private-password', now), undefined);
  assert.equal(await access.login(owner, 'incorrect-password', now), undefined);
  const token = (await access.login(owner, 'a-private-owner-password', now))!;
  assert.ok(token);
  const cookie = `${STUDIO_COOKIE}=${token}`;
  assert.equal(await access.authenticated(undefined, now), false);
  assert.equal(await access.authenticated(`nexzo_session=${token}`, now), false);
  assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${'f'.repeat(64)}`, now), false);
  assert.equal(await access.authenticated(cookie, now), true);
  access.logout(cookie);
  assert.equal(await access.authenticated(cookie, now), false);
  await db.close();
});

test('viewer sessions expire, rotate and are revoked by password resets', async () => {
  const db = await testDatabase();
  const owner = 'owner@example.test';
  const password = 'a-private-owner-password';
  await db.prepare('INSERT INTO admins(email,password,created_at) VALUES(?,?,?)').run(owner, hash(password), Date.now());
  const access = new StudioAccess(db, owner);
  const now = Date.now();
  const first = await access.login(owner, password, now);
  const second = await access.login(owner, password, now);
  assert.notEqual(first, second);
  assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${first}`, now), false);
  assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${second}`, now + 10 * 60_000), false);
  const third = await access.login(owner, password, now);
  for (let minute = 5; minute < 30; minute += 5)
    assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${third}`, now + minute * 60_000), true);
  assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${third}`, now + 30 * 60_000), false);
  const fourth = await access.login(owner, password, now);
  await db.prepare('UPDATE admins SET password=? WHERE email=?').run(hash('a-new-private-password'), owner);
  assert.equal(await access.authenticated(`${STUDIO_COOKIE}=${fourth}`, now), false);
  await db.close();
});

test('the viewer throttles failed logins and fails closed without an owner', async () => {
  const db = await testDatabase();
  const owner = 'owner@example.test';
  const password = 'a-private-owner-password';
  await db.prepare('INSERT INTO admins(email,password,created_at) VALUES(?,?,?)').run(owner, hash(password), Date.now());
  const access = new StudioAccess(db, owner);
  const now = Date.now();
  for (let i = 0; i < 5; i++) assert.equal(await access.login(owner, 'wrong-password', now), undefined);
  assert.equal(access.isBlocked(now), true);
  assert.equal(await access.login(owner, password, now), undefined);
  assert.ok(await access.login(owner, password, now + 15 * 60_000));
  const unconfigured = new StudioAccess(db, '');
  assert.equal(await unconfigured.prepareSetup(), undefined);
  assert.equal(await unconfigured.login(owner, password), undefined);
  await db.close();
});
