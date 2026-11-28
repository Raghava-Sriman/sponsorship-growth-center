// Verifies that server-only secrets never reach the browser: scans every file Next.js serves to clients
// (.next/static) for the secret VALUES and for the secret variable NAMES. Run after `npm run build`.
// Usage: npm run check:bundle
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', quiet: true });
const ROOT = path.resolve('.next', 'static');
if (!fs.existsSync(ROOT)) { console.error('No .next/static: run `npm run build` first.'); process.exit(2); }

const secrets = {
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  SUPABASE_DB_URL: process.env.SUPABASE_DB_URL,
};
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
walk(ROOT);

let bad = 0;
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  for (const [name, value] of Object.entries(secrets)) {
    if (text.includes(name)) { console.log(`FAIL  ${name} (name) appears in ${path.relative('.', f)}`); bad++; }
    if (value && value.length > 8 && text.includes(value)) { console.log(`FAIL  ${name} (value) appears in ${path.relative('.', f)}`); bad++; }
  }
}
console.log(`Scanned ${files.length} client files in .next/static for ${Object.keys(secrets).length} secrets (names and values).`);
console.log(bad ? `${bad} leak(s) found.` : 'PASS  No server secret (name or value) is present in any client bundle.');
process.exit(bad ? 1 : 0);
