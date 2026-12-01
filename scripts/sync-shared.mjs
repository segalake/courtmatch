// Copies the pure matching logic from src/lib into supabase/functions/weekly-schedule/lib
// (Deno needs explicit .ts extensions), so the server schedules matches with
// exactly the same rules as the app. Run after changing src/lib: npm run sync:shared
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const files = ['types', 'time', 'weather', 'rating', 'matching', 'rowmap'];
mkdirSync('supabase/functions/weekly-schedule/lib', { recursive: true });
for (const f of files) {
  const src = readFileSync(`src/lib/${f}.ts`, 'utf8').replace(/from '\.\/([a-zA-Z]+)'/g, "from './$1.ts'");
  writeFileSync(`supabase/functions/weekly-schedule/lib/${f}.ts`, `// GENERATED from src/lib/${f}.ts by scripts/sync-shared.mjs — do not edit.\n${src}`);
}
console.log(`synced ${files.length} files`);
