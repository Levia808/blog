const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const messages = [];
const listeners = {};
const window = {
  PwaSync: { enabled: true, on: (name, callback) => { listeners[name] = callback; } },
  showMobileToast: (message) => messages.push(message)
};
vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/upload-status.js'), 'utf8'), { window });
assert.deepEqual(Object.keys(listeners), ['synced']);
listeners.synced({ task: { type: 'moment.like' } });
listeners.synced({ task: { type: 'repository.media' } });
listeners.synced({ task: { type: 'moment.update' } });
assert.deepEqual(messages, ['媒体已发布，可在其他设备查看。', '动态修改已同步']);
