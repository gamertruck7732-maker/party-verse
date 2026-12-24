// Creates the Appwrite database + profiles table used by PARTYVERSE. Safe to run more than once.
// Usage: fill in .env (see .env.example), then: npm run setup:appwrite
import 'dotenv/config';
import { Client, TablesDB, TablesDBIndexType, OrderBy } from 'node-appwrite';

const { APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_API_KEY } = process.env;
const DB = process.env.APPWRITE_DATABASE_ID || 'partyverse';
const TABLE = process.env.APPWRITE_PROFILES_TABLE || 'profiles';
if (!APPWRITE_ENDPOINT || !APPWRITE_PROJECT_ID || !APPWRITE_API_KEY) {
  console.error('Missing APPWRITE_ENDPOINT / APPWRITE_PROJECT_ID / APPWRITE_API_KEY in .env'); process.exit(1);
}
const t = new TablesDB(new Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT_ID).setKey(APPWRITE_API_KEY));
const ok409 = async (label, fn) => {
  try { await fn(); console.log('✓ created', label); }
  catch (e) { if (e.code === 409) console.log('• exists ', label); else { console.error('✗', label, e.message); throw e; } }
};

await ok409(`database ${DB}`, () => t.create({ databaseId: DB, name: 'PARTYVERSE' }));
await ok409(`table ${TABLE}`, () => t.createTable({ databaseId: DB, tableId: TABLE, name: 'Player profiles', permissions: [], rowSecurity: true }));
const base = { databaseId: DB, tableId: TABLE };
await ok409('column username', () => t.createVarcharColumn({ ...base, key: 'username', size: 32, required: true }));
await ok409('column avatar', () => t.createVarcharColumn({ ...base, key: 'avatar', size: 2000, required: false, xdefault: '{}' }));
await ok409('column owned', () => t.createVarcharColumn({ ...base, key: 'owned', size: 6000, required: false, xdefault: '[]' }));
await ok409('column quests', () => t.createVarcharColumn({ ...base, key: 'quests', size: 800, required: false, xdefault: 'null' }));
await ok409('column parental', () => t.createVarcharColumn({ ...base, key: 'parental', size: 2000, required: false }));
await ok409('column social', () => t.createTextColumn({ ...base, key: 'social', required: false }));
await ok409('column lastDaily', () => t.createVarcharColumn({ ...base, key: 'lastDaily', size: 10, required: false, xdefault: '' }));
for (const key of ['coins', 'xp', 'wins', 'shows', 'rounds', 'qualified']) {
  await ok409(`column ${key}`, () => t.createIntegerColumn({ ...base, key, required: false, min: 0, xdefault: 0 }));
}
// columns are created asynchronously; wait until they're available before indexing
for (let i = 0; i < 60; i++) {
  const { columns } = await t.listColumns(base);
  const pending = columns.filter(c => c.status !== 'available');
  if (!pending.length) break;
  process.stdout.write(`  waiting for ${pending.length} column(s)…\r`);
  await new Promise(r => setTimeout(r, 1000));
}
await ok409('index wins/xp (leaderboard)', () => t.createIndex({ ...base, key: 'leaderboard', type: TablesDBIndexType.Key, columns: ['wins', 'xp'], orders: [OrderBy.Desc, OrderBy.Desc] }));
console.log('\nAppwrite is ready. Start the game with: npm start');
