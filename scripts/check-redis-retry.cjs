const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const path = process.argv[2] || 'src/app.module.ts';
const source = ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
let retry;
function visit(node) {
  if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'retryStrategy') {
    retry = vm.runInNewContext(`(${node.initializer.getText(source)})`);
  }
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(typeof retry, 'function');
for (const attempt of [1, 3, 4, 10, 1000]) {
  const delay = retry(attempt);
  assert.ok(Number.isFinite(delay) && delay > 0 && delay <= 2000,
    `Redis must keep reconnecting after attempt ${attempt}`);
}
console.log('Redis retry check passed: reconnects beyond three failures, delay capped at 2s.');
