'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
	answerItems,
	filesMode,
	filesToBinary,
	rowHasFile,
	splitAnswer,
} = require('../dist/nodes/shared/answers.js');
const { samplePayload, prepareBinaryData } = require('./helpers');

test('split: one item per row, the answer around it, the files of each row', () => {
	const payload = samplePayload();
	const items = splitAnswer(payload, 'depenses');
	assert.equal(items.length, 2);

	const [first, second] = items;
	assert.equal(first.event, 'submission.created');
	assert.equal(first.delivery_id, payload.delivery_id);
	assert.deepEqual(first.form, payload.form);
	assert.deepEqual(first.submission, payload.submission);
	// The rest of the answer, without the list.
	assert.deepEqual(first.data, { collaborateur: 'Muster', mois: '2026-11', signature: '900' });
	assert.deepEqual(first.row, { date: '2026-11-03', montant: 42.5, justificatif: '812' });
	assert.equal(first.row_index, 0);
	assert.equal(first.row_count, 2);
	assert.deepEqual(first.files.map((f) => f.id), ['812']);
	assert.equal(first.files[0].content_base64, Buffer.from('abc').toString('base64'));

	assert.equal(second.row_index, 1);
	assert.deepEqual(second.files.map((f) => f.id), ['813', '814']);
	// The amount 812 of the second row is not the file 812: files match by question.
	assert.ok(!second.files.some((f) => f.id === '812'));

	// The files outside the rows: address only, never their bytes once per row.
	for (const item of items) {
		assert.deepEqual(item.answer_files, [
			{
				id: '900',
				field: 'signature',
				name: 'signature.png',
				content_type: 'image/png',
				size: 2,
				sha256: 's',
				url: 'https://demo.altiusforms.com/…/900/',
				content_omitted: 'split',
			},
		]);
	}
	// The answer itself is left as it was.
	assert.equal(payload.data.depenses.length, 2);
	assert.equal(payload.files.length, 4);
});

test('split: an answer without rows still gives one item', () => {
	const payload = samplePayload();
	payload.data.depenses = [];
	let items = splitAnswer(payload, 'depenses');
	assert.equal(items.length, 1);
	assert.equal(items[0].row, null);
	assert.equal(items[0].row_index, null);
	assert.equal(items[0].row_count, 0);
	assert.deepEqual(items[0].files, []);
	assert.equal(items[0].answer_files.length, 4);
	assert.ok(items[0].answer_files.every((f) => f.content_base64 === undefined));

	items = splitAnswer(payload, 'not_a_section');
	assert.equal(items.length, 1);
	assert.equal(items[0].data.depenses.length, 0);

	items = splitAnswer({ event: 'submission.created' }, 'depenses');
	assert.equal(items.length, 1);
	assert.deepEqual(items[0].data, {});
});

test('split: the too-large file keeps its reason', () => {
	const payload = samplePayload();
	payload.data.depenses = [{ montant: 1, justificatif: '812' }];
	const [item] = splitAnswer(payload, 'depenses');
	const big = item.answer_files.find((f) => f.id === '814');
	assert.equal(big.content_omitted, 'too_large');
});

test('rowHasFile: one id, a list of ids, ids separated by commas', () => {
	const file = { id: '813', field: 'justificatif' };
	assert.equal(rowHasFile({ justificatif: '813' }, file), true);
	assert.equal(rowHasFile({ justificatif: ['812', '813'] }, file), true);
	assert.equal(rowHasFile({ justificatif: '812, 813' }, file), true);
	assert.equal(rowHasFile({ justificatif: 813 }, file), true);
	assert.equal(rowHasFile({ justificatif: '8130' }, file), false);
	assert.equal(rowHasFile({ autre: '813' }, file), false);
	assert.equal(rowHasFile({ justificatif: null }, file), false);
	assert.equal(rowHasFile({ justificatif: '813' }, { id: '813', field: null }), false);
});

test('answerItems: no section chosen, the answer as it is', () => {
	const payload = samplePayload();
	assert.deepEqual(answerItems(payload, ''), [payload]);
	assert.equal(answerItems(payload, 'depenses').length, 2);
});

test('filesMode: what the instance is asked for', () => {
	assert.equal(filesMode('url'), 'url');
	assert.equal(filesMode('base64'), 'base64');
	assert.equal(filesMode('binary'), 'base64');
});

test('filesToBinary: bytes become binary data, the rest stays', async () => {
	const payload = samplePayload();
	const out = await filesToBinary(payload, prepareBinaryData);
	assert.deepEqual(Object.keys(out.binary), ['file_0', 'file_1', 'file_2']);
	assert.equal(out.binary.file_0.fileName, 'ticket.jpg');
	assert.equal(out.binary.file_0.mimeType, 'image/jpeg');
	assert.equal(Buffer.from(out.binary.file_1.data, 'base64').toString(), '%PDF');
	assert.equal(out.binary.file_2.fileName, 'signature.png');
	const files = out.json.files;
	assert.equal(files.length, 4);
	assert.ok(files.every((f) => f.content_base64 === undefined));
	assert.deepEqual(
		files.map((f) => f.binary_property),
		['file_0', 'file_1', undefined, 'file_2'],
	);
	assert.equal(files[2].content_omitted, 'too_large');
	// The answer given is not changed.
	assert.ok(payload.files[0].content_base64);

	const none = await filesToBinary({ event: 'form.version' }, prepareBinaryData);
	assert.deepEqual(none, { json: { event: 'form.version' } });
});
