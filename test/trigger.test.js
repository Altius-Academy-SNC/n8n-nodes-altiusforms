'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AltiusFormsTrigger } = require('../dist/nodes/AltiusFormsTrigger/AltiusFormsTrigger.node.js');
const { signatureHeader } = require('../dist/nodes/shared/signature.js');
const { fakeApi, hookContext, webhookContext, samplePayload } = require('./helpers');

const TOKEN = '3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04';
const OTHER = '11111111-2222-4333-8444-555555555555';
const HOOK = 'https://n8n.example.ch/webhook/abc/webhook';

function webhookApi() {
	return fakeApi({
		[`PUT /forms/${TOKEN}/webhook/`]: (r) => ({
			statusCode: 201,
			body: { created: true, format: r.body.format, files: r.body.files, config: { has_secret: true } },
		}),
		[`DELETE /forms/${TOKEN}/webhook/`]: (r) => ({ statusCode: 200, body: { url: r.body.url, deleted: 1 } }),
		[`PUT /forms/${OTHER}/webhook/`]: (r) => ({ statusCode: 201, body: { format: r.body.format } }),
		[`DELETE /forms/${OTHER}/webhook/`]: (r) => ({ statusCode: 200, body: { url: r.body.url, deleted: 1 } }),
	});
}

const methods = new AltiusFormsTrigger().webhookMethods.default;

test('description: a trigger with one POST webhook and the form list', () => {
	const { description, methods: m } = new AltiusFormsTrigger();
	assert.deepEqual(description.inputs, []);
	assert.equal(description.webhooks[0].httpMethod, 'POST');
	assert.equal(typeof m.listSearch.searchForms, 'function');
	assert.equal(typeof m.loadOptions.getRepeatableSections, 'function');
	const events = description.properties.find((p) => p.name === 'events');
	assert.deepEqual(
		events.options.map((o) => o.value),
		['submission.created', 'form.version'],
	);
});

test('activation registers the n8n address on the form (v2, signed), with a stable secret', async () => {
	const api = webhookApi();
	const staticData = {};
	const ctx = hookContext({ form: TOKEN, options: { inlineMaxMb: 5 } }, api, staticData, HOOK);

	assert.equal(await methods.checkExists.call(ctx), false);
	assert.equal(await methods.create.call(ctx), true);
	assert.equal(api.calls.length, 1);
	const { request } = api.calls[0];
	assert.equal(request.method, 'PUT');
	assert.equal(request.url, `https://demo.altiusforms.com/api/v1/integration/forms/${TOKEN}/webhook/`);
	assert.equal(request.body.url, HOOK);
	assert.equal(request.body.format, 'v2');
	assert.equal(request.body.files, 'base64');
	assert.equal(request.body.inline_max_mb, 5);
	assert.match(request.body.secret, /^[0-9a-f]{64}$/);
	assert.deepEqual(staticData, { webhookUrl: HOOK, formToken: TOKEN, secret: request.body.secret });

	// n8n restarts: the same address and form keep the same secret.
	assert.equal(await methods.create.call(ctx), true);
	assert.equal(api.calls[1].request.body.secret, request.body.secret);
});

test('files in the call: 10 MB at most by default (n8n refuses bodies above 16 MB)', async () => {
	const api = webhookApi();
	await methods.create.call(hookContext({ form: TOKEN, options: {} }, api, {}, HOOK));
	assert.equal(api.calls[0].request.body.inline_max_mb, 10);
	await methods.create.call(hookContext({ form: TOKEN, options: { fileContents: 'base64', inlineMaxMb: 99 } }, api, {}, HOOK));
	assert.equal(api.calls[1].request.body.inline_max_mb, 50);
});

test('files by address: the instance is told url, no inline size', async () => {
	const api = webhookApi();
	const ctx = hookContext({ form: TOKEN, options: { fileContents: 'url', inlineMaxMb: 5 } }, api, {}, HOOK);
	await methods.create.call(ctx);
	assert.equal(api.calls[0].request.body.files, 'url');
	assert.equal(api.calls[0].request.body.inline_max_mb, undefined);
});

test('another form chosen: the old webhook is removed, a new secret is made', async () => {
	const api = webhookApi();
	const staticData = { webhookUrl: HOOK, formToken: TOKEN, secret: 'old' };
	const ctx = hookContext({ form: OTHER, options: {} }, api, staticData, HOOK);
	assert.equal(await methods.create.call(ctx), true);
	assert.deepEqual(
		api.calls.map((c) => `${c.request.method} ${new URL(c.request.url).pathname}`),
		[
			`DELETE /api/v1/integration/forms/${TOKEN}/webhook/`,
			`PUT /api/v1/integration/forms/${OTHER}/webhook/`,
		],
	);
	assert.notEqual(staticData.secret, 'old');
	assert.equal(staticData.formToken, OTHER);
});

test('deactivation removes the webhook (address in the body and the query)', async () => {
	const api = webhookApi();
	const staticData = { webhookUrl: HOOK, formToken: TOKEN, secret: 's' };
	const ctx = hookContext({ form: TOKEN, options: {} }, api, staticData, HOOK);
	assert.equal(await methods.delete.call(ctx), true);
	const { request } = api.calls[0];
	assert.equal(request.method, 'DELETE');
	assert.deepEqual(request.body, { url: HOOK });
	assert.deepEqual(request.qs, { url: HOOK });
	assert.deepEqual(staticData, {});
});

test('deactivation: a form already gone is fine, another error is reported', async () => {
	const gone = fakeApi({
		[`DELETE /forms/${TOKEN}/webhook/`]: () => ({ statusCode: 404, body: { detail: 'Not found.' } }),
	});
	let staticData = { webhookUrl: HOOK, formToken: TOKEN, secret: 's' };
	assert.equal(await methods.delete.call(hookContext({ form: TOKEN }, gone, staticData, HOOK)), true);
	assert.deepEqual(staticData, {});

	const down = fakeApi({
		[`DELETE /forms/${TOKEN}/webhook/`]: () => ({ statusCode: 503, body: { detail: 'Down' } }),
	});
	staticData = { webhookUrl: HOOK, formToken: TOKEN, secret: 's' };
	const ctx = hookContext({ form: TOKEN }, down, staticData, HOOK);
	assert.equal(await methods.delete.call(ctx), false);
	assert.equal(ctx.warnings.length, 1);
	assert.equal(staticData.secret, 's');
});

test('activation without the Connected plan or the right key: a clear error', async () => {
	const api = fakeApi({
		[`PUT /forms/${TOKEN}/webhook/`]: () => ({
			statusCode: 403,
			body: { detail: 'x', code: 'licence_connecte_requise', offre: 'https://altiusforms.com/fr/tarifs/' },
		}),
	});
	const staticData = {};
	await assert.rejects(methods.create.call(hookContext({ form: TOKEN, options: {} }, api, staticData, HOOK)), /Connected plan/);
	assert.deepEqual(staticData, {});

	const v1 = fakeApi({ [`PUT /forms/${TOKEN}/webhook/`]: () => ({ statusCode: 200, body: { format: 'v1' } }) });
	await assert.rejects(methods.create.call(hookContext({ form: TOKEN, options: {} }, v1, {}, HOOK)), /v1/);
});

function call(payload, { secret = 'k', signWith = secret, at = Math.floor(Date.now() / 1000), parameters, event } = {}) {
	const raw = Buffer.from(JSON.stringify(payload));
	const headers = {
		'x-altiusforms-signature': signatureHeader(signWith, at, raw),
		'x-altiusforms-event': event ?? payload.event,
	};
	const ctx = webhookContext(
		parameters ?? { events: ['submission.created'], options: {} },
		{ secret, webhookUrl: HOOK, formToken: TOKEN },
		raw,
		headers,
	);
	return { ctx, run: () => new AltiusFormsTrigger().webhook.call(ctx) };
}

test('a signed answer starts the workflow; files as binary by default', async () => {
	const { run } = call(samplePayload());
	const result = await run();
	const items = result.workflowData[0];
	assert.equal(items.length, 1);
	assert.equal(items[0].json.submission.id, 1234);
	assert.deepEqual(Object.keys(items[0].binary), ['file_0', 'file_1', 'file_2']);
	assert.ok(items[0].json.files.every((f) => f.content_base64 === undefined));
});

test('split by a repeatable section: one item per row', async () => {
	const { run } = call(samplePayload(), {
		parameters: { events: ['submission.created'], options: { splitBy: 'depenses', fileContents: 'base64' } },
	});
	const items = (await run()).workflowData[0];
	assert.equal(items.length, 2);
	assert.equal(items[0].json.row.montant, 42.5);
	assert.equal(items[1].json.row_index, 1);
	assert.equal(items[0].binary, undefined);
	assert.ok(items[0].json.files[0].content_base64);
});

test('a wrong signature, an old call or no secret: 401, no workflow', async () => {
	for (const options of [
		{ signWith: 'other' },
		{ at: Math.floor(Date.now() / 1000) - 301 },
		{ secret: '', signWith: '' },
	]) {
		const { ctx, run } = call(samplePayload(), options);
		const result = await run();
		assert.deepEqual(result, { noWebhookResponse: true });
		assert.equal(ctx.response.statusCode, 401);
		assert.match(ctx.response.body.message, /Signature refused/);
	}
});

test('an event not chosen is acknowledged only; a chosen form.version comes as one item', async () => {
	const version = {
		event: 'form.version',
		delivery_id: 'd',
		form: { token: TOKEN, version: 5 },
		previous_version: 4,
		changes: { added: ['iban'], removed: [], changed: [] },
	};
	let result = await call(version).run();
	assert.deepEqual(result, { webhookResponse: { received: true, ignored: 'form.version' } });

	result = await call(version, {
		parameters: { events: ['submission.created', 'form.version'], options: { splitBy: 'depenses' } },
	}).run();
	assert.deepEqual(result.workflowData[0], [{ json: version }]);
});

test('a v1 body (plan gone) still comes through, its event read from the header', async () => {
	const v1 = { submission_id: 1, form_token: TOKEN, form_slug: 'x', data: { a: 1 }, date_submitted: 'd' };
	const result = await call(v1, { event: 'submission.created' }).run();
	assert.deepEqual(result.workflowData[0][0].json, v1);
});

test('an empty or non-JSON body is refused', async () => {
	const raw = Buffer.from('not json');
	const at = Math.floor(Date.now() / 1000);
	const ctx = webhookContext(
		{ events: ['submission.created'], options: {} },
		{ secret: 'k' },
		raw,
		{ 'x-altiusforms-signature': signatureHeader('k', at, raw) },
	);
	const result = await new AltiusFormsTrigger().webhook.call(ctx);
	assert.deepEqual(result, { noWebhookResponse: true });
	assert.equal(ctx.response.statusCode, 400);

	const empty = webhookContext({ events: [] }, { secret: 'k' }, Buffer.alloc(0), {});
	await new AltiusFormsTrigger().webhook.call(empty);
	assert.equal(empty.response.statusCode, 400);
});
