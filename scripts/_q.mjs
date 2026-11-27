import { connect, seedDatabase } from 'file:///c:/Users/Raghava Sriman/Downloads/RI-Project/scripts/lib/db.mjs';
const db = await connect('local'); await seedDatabase(db);
for (const s of process.argv.slice(2)) { try { console.log(JSON.stringify((await db.query(s)).rows)); } catch (e) { console.log('ERR', e.message); } }
await db.close();
