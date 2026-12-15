import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDayFolderName, dayLabel } from '../server/dates.js';

const dec15 = new Date(Date.UTC(2026, 11, 15));

test('DD/MM usa el año más cercano', () => {
  assert.equal(parseDayFolderName('14/12', dec15), '2026-12-14');
  assert.equal(parseDayFolderName('02/01', dec15), '2027-01-02');
  assert.equal(parseDayFolderName(' 5/3 ', new Date(Date.UTC(2026, 2, 1))), '2026-03-05');
});

test('otros formatos', () => {
  assert.equal(parseDayFolderName('2026-12-14'), '2026-12-14');
  assert.equal(parseDayFolderName('14-12-2026'), '2026-12-14');
  assert.equal(parseDayFolderName('14.12.26'), '2026-12-14');
});

test('no fechas', () => {
  assert.equal(parseDayFolderName('ALI 1'), null);
  assert.equal(parseDayFolderName('31/02', dec15), null);
  assert.equal(parseDayFolderName('IPHONE 11 (FISICO)'), null);
});

test('etiqueta legible', () => {
  assert.equal(dayLabel('2026-12-15'), 'mar 15 dic 2026');
});
