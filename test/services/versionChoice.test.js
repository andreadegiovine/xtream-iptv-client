import { openAppDb } from '../../src/db/appDb.js';
import { createVersionStore, versionKey } from '../../src/services/versionChoice.js';
import { collectLocal, applyChanges } from '../../src/services/sync/items.js';

const entry = { key: 'movie:t1', members: [{ id: 1 }, { id: 2 }] };

test('the version chosen per provider and title; one the provider no longer lists is ignored', async () => {
  const store = createVersionStore(await openAppDb(`versions-${Math.random()}`));
  expect(await store.memberOf('p', entry)).toBeNull();
  await store.save('p', 'movie:t1', 2);
  expect(await store.memberOf('p', entry)).toBe(entry.members[1]);
  expect(await store.memberOf('other', entry)).toBeNull();
  expect(await store.memberOf('p', { ...entry, members: [{ id: 1 }, { id: 9 }] })).toBeNull();
});

test('the choice goes to the other TVs of the sync account', async () => {
  const db = await openAppDb(`versions-${Math.random()}`);
  await createVersionStore(db).save('p', 'movie:t1', 2);
  const kind = `main|kv:${versionKey('p', 'movie:t1')}`;
  const value = (await collectLocal({ db, openProfileDb: null, device: 'tv' })).get(kind);
  expect(value.id).toBe(2);
  const other = await openAppDb(`versions-${Math.random()}`);
  await applyChanges({ db: other, openProfileDb: null, device: 'tv2', changes: [{ kind, value }] });
  expect(await createVersionStore(other).memberOf('p', entry)).toBe(entry.members[1]);
});
