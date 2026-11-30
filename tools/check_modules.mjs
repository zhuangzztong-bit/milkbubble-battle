import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';

const dir = 'D:/creator/milkbubble-v2/web/js';
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
for (const f of files) {
  const p = path.join(dir, f);
  try {
    new vm.SourceTextModule(fs.readFileSync(p, 'utf8'), { identifier: p });
    console.log('OK  ', f);
  } catch (e) {
    console.log('ERR ', f, '->', e.message);
  }
}
