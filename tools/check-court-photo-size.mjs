// Court photos live inside the court rows that every visitor downloads, so an
// unshrunk upload can take the whole public booking page down.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const admin = (await readFile(new URL('../admin.html', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const start = admin.indexOf('const COURT_PHOTO_MAX_CHARS');
const end = admin.indexOf('async function toggleBlock(', start);
assert.ok(start >= 0 && end > start, 'Could not find the court photo code.');

// charsPerPixel stands in for how well an image compresses.
function load({ width = 6000, height = 4000, charsPerPixel = 0.2, decodeFails = false } = {}) {
  const elements = {};
  const state = { saved: [], toasts: [], draws: [], closed: 0 };
  const $ = id => (elements[id] ??= { value: '', style: {}, classList: { add() {}, remove() {} } });
  const document = {
    createElement: () => ({
      getContext: () => ({ fillRect() {}, drawImage(_bitmap, _x, _y, w, h) { state.draws.push([w, h]); } }),
      toDataURL(type) {
        assert.equal(type, 'image/jpeg');
        return 'data:image/jpeg;base64,'.padEnd(Math.round(this.width * this.height * charsPerPixel), 'A');
      },
    }),
  };
  const createImageBitmap = async () => {
    if (decodeFails) throw new Error('decode failed');
    return { width, height, close() { state.closed++; } };
  };
  const DB = { getCourts: async () => [{ id: 'c1' }], saveCourt: async court => state.saved.push(court) };
  const api = Function(
    '$', 'document', 'createImageBitmap', 'DB', 'toast', 'console', '_readTiers', 'closeModal', 'renderCourts',
    `${admin.slice(start, end)}\nreturn { shrinkCourtPhoto, handleCourtPhoto, saveCourt, max: COURT_PHOTO_MAX_CHARS };`,
  )($, document, createImageBitmap, DB, (text, type) => state.toasts.push(type), { error() {} }, () => null, () => {}, async () => {});
  Object.assign($('cmId'), { value: 'c1' });
  Object.assign($('cmName'), { value: 'Court 1' });
  Object.assign($('cmRate'), { value: '200' });
  return { ...api, $, state };
}
const pick = () => ({ target: { files: [{}], value: 'court.jpg' } });

{
  const t = load();
  await t.handleCourtPhoto(pick());
  assert.deepEqual(t.state.draws, [[1280, 853]], 'A large photo must be scaled to 1280 px.');
  await t.saveCourt();
  assert.equal(t.state.saved.length, 1);
  assert.ok(t.state.saved[0].photo.startsWith('data:image/jpeg') && t.state.saved[0].photo.length <= t.max);
  assert.equal(t.state.closed, 1, 'The decoded image must be released.');
}
{
  const t = load({ width: 640, height: 480 });
  await t.shrinkCourtPhoto({});
  assert.deepEqual(t.state.draws, [[640, 480]], 'Small photos must not be enlarged.');
}
{
  const t = load({ charsPerPixel: 0.5 });
  assert.ok((await t.shrinkCourtPhoto({})).length <= t.max);
  assert.ok(t.state.draws.length > 1, 'A detailed photo must be reduced further.');
}
{
  const t = load({ charsPerPixel: 5 });
  await assert.rejects(t.shrinkCourtPhoto({}), 'A photo that never fits must be refused.');
}
{
  const t = load({ decodeFails: true });
  t.$('cmPhoto').value = 'https://example.test/existing.jpg';
  await t.handleCourtPhoto(pick());
  assert.deepEqual(t.state.toasts, ['err']);
  assert.equal(t.$('cmPhoto').value, 'https://example.test/existing.jpg', 'A failed upload must keep the current photo.');
}
{
  const t = load();
  const upload = t.handleCourtPhoto(pick());
  await t.saveCourt();
  assert.equal(t.state.saved.length, 0, 'Saving must wait until the photo is ready.');
  await upload;
  await t.saveCourt();
  assert.equal(t.state.saved.length, 1);
}
{
  const t = load();
  t.$('cmPhoto').value = 'data:image/png;base64,'.padEnd(t.max + 1, 'A');
  await t.saveCourt();
  assert.equal(t.state.saved.length, 0, 'An oversized photo must never reach the database.');
}

console.log('Court photo size checks passed.');
