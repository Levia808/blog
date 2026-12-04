const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function box(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(header.length + payload.length);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

const fixture = Buffer.concat([
  box('ftyp', Buffer.from('M4A \0\0\0\0')),
  box('meta', Buffer.concat([Buffer.alloc(4), box('free', Buffer.alloc(4))])),
  box('udta', Buffer.alloc(12)), // A zero-size child used to keep the parser on the same offset.
]);
const source = fs.readFileSync(path.join(__dirname, '../static/js/audio-metadata.js'), 'utf8');
const context = vm.createContext({ window: {}, fixture });
vm.runInContext(source, context);
assert.equal(vm.runInContext('window.AudioMetadata._isM4A(fixture)', context), true);
assert.equal(vm.runInContext('window.AudioMetadata._extractM4A(fixture, {title:"fallback"}).title', context, { timeout: 1000 }), 'fallback');
console.log('Audio metadata: M4A version flags and a zero-size sub-box do not stall the upload.');
