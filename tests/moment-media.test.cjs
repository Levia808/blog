const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/js/moments.js'), 'utf8');
const localStart = source.indexOf('  function localTaskMediaUrl(');
const localEnd = source.indexOf('  async function projectPwaTasks(', localStart);
const helpersStart = source.indexOf('  function isVideoUrl(');
const helpersEnd = source.indexOf('  function loadGlightboxLib(', helpersStart);
assert.ok(localStart > 0 && localEnd > localStart && helpersStart > 0 && helpersEnd > helpersStart);

const editRendererStart = source.indexOf('  function renderEditMedia(');
const editRendererEnd = source.indexOf('  function renderEditLoc(', editRendererStart);
assert.ok(editRendererStart > 0 && editRendererEnd > editRendererStart);
const renderContext = (privateOnly, visibility = 'public') => {
  const context = vm.createContext({
    window: { BLOG_PRIVATE_MEDIA_ONLY: privateOnly, BLOG_MEDIA_INBOX_URL: 'https://media.example.test/' },
    publicMediaAccept: 'image/jpeg,image/png,video/mp4',
    escapeHtml: (value) => String(value).replace(/[&<>"']/g, (character) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]))
  });
  vm.runInContext(source.slice(editRendererStart, editRendererEnd), context);
  return context.renderEditMedia({ visibility });
};
const privateEditMarkup = renderContext(true);
assert.match(privateEditMarkup, /class="mem-add" data-server-media="https:\/\/media\.example\.test\/"/,
  'private-only editing reuses the existing add-media control and opens the configured media inbox');
assert.match(privateEditMarkup, /data-server-media-purpose="moment"[^>]*data-server-media-action="library"/);
assert.match(privateEditMarkup, /data-server-media-slot/,
  'the existing server-media publisher mounts its preview inside the edit panel');
assert.doesNotMatch(renderContext(true, 'private'), /data-server-media=/,
  'private moments cannot attach media through the public publishing flow');
assert.match(renderContext(false), /data-edit-media-add/,
  'the existing direct file-picker flow remains available when private-only mode is off');

let id = 0;
const context = vm.createContext({ window: { BLOG_MEDIA_BACKEND: 'github-pages' }, pendingMediaObjectUrls: {}, pendingMediaMimeByUrl: {}, URL: { createObjectURL: () => 'blob:synthetic/' + (++id) } });
vm.runInContext(source.slice(helpersStart, helpersEnd) + source.slice(localStart, localEnd), context);
const file = new File(['synthetic media'], 'clip.mp4', { type: 'video/mp4' });
const urls = context.taskMediaForView({ id: 'task' }, [{ file, fileType: 'video/mp4', operationId: 'op1', url: 'https://pages.test/not-deployed.mp4' }]);
assert.match(urls[0], /^blob:/, 'the local preview stays usable while Pages deploys');
assert.equal(context.isVideoUrl(urls[0]), true, 'blob videos retain their media type');
assert.equal(context.mediaPreviewUrl(urls[0]), urls[0], 'local files never request nonexistent preview blobs');
assert.equal(context.isVideoUrl('https://pages.test/clip.mp4#t=2'), true);
const changed = context.taskMediaForView({ id: 'task' }, [{ file, fileType: 'video/mp4', operationId: 'op2' }]);
assert.notEqual(changed[0], urls[0], 'a coalesced edit gets the new file preview');
console.log('Moment media: local video types, preview URLs, changed files and deployment previews passed.');

const project = 'https://iyquixzprfwkglaqptxj.supabase.co';
const root = 'https://site.test/blog/';
const publishedKey = 'media/owner/a b.jpg';
const old = project + '/storage/v1/object/public/media/owner/a%20b.jpg';
const full = root + 'media/media/owner/a%20b.jpg.webp';
const preview = root + 'media/feed-v1/hash.webp';
const viewer = vm.createContext({
  URL, window: {}, document: {currentScript:{src:root+'js/moment-content.js'}}, pendingMediaMimeByUrl: {},
  reviewedMedia: { [publishedKey]: [full.slice(root.length), preview.slice(root.length), 760, 520] }
});
viewer.window.BLOG_REVIEWED_MEDIA = viewer.reviewedMedia;
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../static/js/moment-content.js'), 'utf8'), viewer);
Object.assign(viewer, viewer.window.MomentContent);
vm.runInContext(source.slice(helpersStart, helpersEnd) + source.slice(source.indexOf('  async function waitForServerMedia('), source.indexOf('  function attachmentEditor(')), viewer);
const reviewed = viewer.mediaForDisplay(old, true);
assert.equal(reviewed.full, full);
assert.equal(reviewed.preview, preview);
const migrated = 'https://blog-go3.pages.dev/' + full.slice(root.length);
assert.equal(viewer.mediaForDisplay(migrated, true).preview, preview);
assert.equal(viewer.mediaForDisplay(migrated, false).full, migrated);
assert.equal(viewer.mediaForDisplay(migrated + '?unreviewed=1', true).full, migrated + '?unreviewed=1');
assert.equal(viewer.mediaForDisplay(old + '#sample', true).full, full + '#sample');
for (const [url, visible] of [
  [old, false], [old.replace('a%20b', 'private'), true], [old + '?token=kept', true],
  [old.replace('object/public', 'object/sign'), true], [old.replace('object/public', 'render/image/public'), true],
  [old.replace(project, 'https://other.test'), true], ['blob:synthetic/file', true]
]) assert.equal(viewer.mediaForDisplay(url, visible).full, url);
assert.match(viewer.momentAttachmentHtml(reviewed, 'test', false), /src="https:\/\/site.test\/blog\/media\/feed-v1\/hash.webp".*data-orig=.*width="760".*loading="lazy"/);
assert.match(viewer.momentAttachmentHtml({ full: root + 'clip.mp4' }, 'test', false), /controls playsinline preload="none"/);
console.log('Moment media: reviewed paths, private and signed URL isolation, lazy images and deferred video passed.');

const copy = 'https://blog-go3.pages.dev/media/media/ecs/' + 'a'.repeat(64) + '.mp4';
const cover = 'b'.repeat(64) + '.webp';
const video = viewer.mediaForDisplay(copy + '#poster=' + cover, true);
assert.equal(video.full, copy);
assert.equal(video.poster, 'https://blog-go3.pages.dev/media/media/ecs/' + cover);
assert.ok(viewer.momentAttachmentHtml(video, 'test', false).includes('poster="' + video.poster + '"'));
assert.equal(viewer.mediaForDisplay(copy + '#poster=https://other.test/a.jpg', true).poster, '');
assert.equal(viewer.serverAttachment(copy.replace('blog-go3.pages.dev', 'other.test')), null);
assert.equal(viewer.serverAttachment(copy + '?private=1'), null);
const checked = [];
viewer.window.GitHubMedia = {published: async url => { checked.push(url); throw Object.assign(new Error('not ready'), {status:425}); }};
(async () => {
  await assert.rejects(viewer.waitForServerMedia([old, copy]), e => e.status === 425);
  assert.deepEqual(checked, [copy]);
  console.log('Server attachments: trusted path and poster, with deployment readiness required.');
})().catch(e => {console.error(e); process.exitCode = 1;});
