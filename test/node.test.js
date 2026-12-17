'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AltiusForms } = require('../dist/nodes/AltiusForms/AltiusForms.node.js');
const { AltiusFormsApi } = require('../dist/credentials/AltiusFormsApi.credentials.js');
const { executeContext, fakeApi, samplePayload } = require('./helpers');

const TOKEN = '3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04';
const node = new AltiusForms();

function run(parameters, api) {
	const ctx = executeContext(parameters, api);
	return node.execute.call(ctx).then((out) => out[0]);
}

test('credential: the integration key header, tested on the API root', () => {
	const cred = new AltiusFormsApi();
	assert.equal(cred.name, 'altiusFormsApi');
	assert.equal(cred.authenticate.properties.headers.Authorization, '=Integration {{$credentials.apiKey}}');
	assert.equal(cred.test.request.url, '/api/v1/integration/');
	assert.equal(cred.test.rules[0].properties.key, 'can_read_answers');
	const key = cred.properties.find((p) => p.name === 'apiKey');
	assert.equal(key.typeOptions.password, true);
});

test('Form → Get Many: internal forms asked for, limit applied', async () => {
	const api = fakeApi({
		'GET /forms/': () => ({
			statusCode: 200,
			body: [
				{ public_token: 'a', title: 'A' },
				{ public_token: 'b', title: 'B' },
				{ public_token: 'c', title: 'C' },
			],
		}),
	});
	const items = await run({ resource: 'form', operation: 'getAll', returnAll: false, limit: 2, options: {} }, api);
	assert.deepEqual(
		items.map((i) => i.json.public_token),
		['a', 'b'],
	);
	assert.deepEqual(items[0].pairedItem, { item: 0 });
	assert.deepEqual(api.calls[0].request.qs, { include: 'internal' });
});

test('Form → Get Version, in a language', async () => {
	const api = fakeApi({
		[`GET /forms/${TOKEN}/versions/3/`]: () => ({ statusCode: 200, body: { version: 3, fields: [] } }),
	});
	const items = await run(
		{ resource: 'form', operation: 'getVersion', form: TOKEN, version: 3, options: { language: 'de' } },
		api,
	);
	assert.equal(items[0].json.version, 3);
	assert.deepEqual(api.calls[0].request.qs, { lang: 'de' });
});

test('Answer → Get: v2 body, split by section, files as binary', async () => {
	const api = fakeApi({
		[`GET /forms/${TOKEN}/submissions/1234/`]: (r) => {
			assert.deepEqual(r.qs, { files: 'base64' });
			return { statusCode: 200, body: samplePayload() };
		},
	});
	const items = await run(
		{
			resource: 'answer',
			operation: 'get',
			form: TOKEN,
			answerId: '1234',
			options: { fileContents: 'binary', splitBy: 'depenses' },
		},
		api,
	);
	assert.equal(items.length, 2);
	assert.equal(items[0].binary.file_0.fileName, 'ticket.jpg');
	assert.equal(items[1].binary.file_0.fileName, 'taxi.pdf');
	assert.equal(items[1].json.files[1].content_omitted, 'too_large');
});

test('Answer → Get Many: every page', async () => {
	let page = 0;
	const api = fakeApi({
		[`GET /forms/${TOKEN}/submissions/`]: () => {
			page += 1;
			return page === 1
				? {
						statusCode: 200,
						body: { results: [{ id: 1 }], next: 'https://demo.altiusforms.com/x/?after=2026-01-01T00%3A00%3A00~1' },
					}
				: { statusCode: 200, body: { results: [{ id: 2 }], next: null } };
		},
	});
	const items = await run(
		{ resource: 'answer', operation: 'getAll', form: TOKEN, returnAll: true, filters: {}, options: {} },
		api,
	);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[1, 2],
	);
	assert.equal(api.calls[0].request.qs.payload, 'v2');
});

test('Answer → Get PDF: binary data with the name the instance gives', async () => {
	const api = fakeApi({
		[`GET /forms/${TOKEN}/submissions/1234/pdf/`]: (r) => {
			assert.equal(r.encoding, 'arraybuffer');
			assert.equal(r.headers.Accept, '*/*');
			return {
				statusCode: 200,
				body: Buffer.from('%PDF-1.7'),
				headers: {
					'content-type': 'application/pdf',
					'content-disposition': 'attachment; filename="note-de-frais-1234.pdf"',
				},
			};
		},
	});
	const items = await run(
		{ resource: 'answer', operation: 'getPdf', form: TOKEN, answerId: '1234', binaryPropertyName: 'pdf' },
		api,
	);
	assert.equal(items[0].binary.pdf.fileName, 'note-de-frais-1234.pdf');
	assert.equal(items[0].binary.pdf.mimeType, 'application/pdf');
	assert.equal(items[0].json.size, 8);
});

test('Answer → Get File: a missing file is a clear error; a bad id is refused before any call', async () => {
	const api = fakeApi({
		[`GET /forms/${TOKEN}/submissions/1234/files/9/`]: () => ({
			statusCode: 404,
			body: Buffer.from('{"detail":"Not found."}'),
		}),
	});
	await assert.rejects(
		run({ resource: 'answer', operation: 'getFile', form: TOKEN, answerId: '1234', fileId: '9' }, api),
		/answer or file does not exist/,
	);
	await assert.rejects(
		run({ resource: 'answer', operation: 'getFile', form: TOKEN, answerId: '12a', fileId: '9' }, api),
		/Answer ID must be a number/,
	);
	assert.equal(api.calls.length, 1);
});

test('Prefilled Link → Create: the body the route expects', async () => {
	const api = fakeApi({
		[`POST /forms/${TOKEN}/prefill/`]: (r) => ({ statusCode: 201, body: { url: 'https://x/p/abc', sent: r.body } }),
	});
	let items = await run(
		{
			resource: 'prefill',
			operation: 'create',
			form: TOKEN,
			answersInput: 'fields',
			answers: { answer: [{ question: 'nom', value: 'Muster' }, { question: '', value: 'x' }] },
			additionalFields: { email: ' a@b.ch ', expiresAt: '2026-12-31T23:59:00', singleUse: true, locked: false },
		},
		api,
	);
	assert.deepEqual(api.calls[0].request.body, {
		data: { nom: 'Muster' },
		email: 'a@b.ch',
		expires_at: '2026-12-31T23:59:00',
		single_use: true,
		locked: false,
	});
	assert.equal(items[0].json.url, 'https://x/p/abc');

	items = await run(
		{
			resource: 'prefill',
			operation: 'create',
			form: TOKEN,
			answersInput: 'json',
			answersJson: '{"depenses": [{"montant": 1}]}',
			additionalFields: {},
		},
		api,
	);
	assert.deepEqual(api.calls[1].request.body, { data: { depenses: [{ montant: 1 }] } });
});

test('Prefilled Link → Create on an instance without the route: says to update it', async () => {
	await assert.rejects(
		run(
			{ resource: 'prefill', operation: 'create', form: TOKEN, answersInput: 'fields', answers: {}, additionalFields: {} },
			fakeApi({}),
		),
		/newer AltiusForms version/,
	);
});
