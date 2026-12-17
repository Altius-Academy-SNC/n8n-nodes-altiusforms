'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
	afterFromNext,
	apiError,
	fileNameFromDisposition,
	getAnswers,
	instanceOrigin,
} = require('../dist/nodes/shared/transport.js');
const { NODE, executeContext, fakeApi } = require('./helpers');

const TOKEN = '3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04';

test('instanceOrigin: what a person types or pastes', () => {
	assert.equal(instanceOrigin('https://demo.altiusforms.com'), 'https://demo.altiusforms.com');
	assert.equal(instanceOrigin(' https://demo.altiusforms.com/ '), 'https://demo.altiusforms.com');
	assert.equal(instanceOrigin('demo.altiusforms.com'), 'https://demo.altiusforms.com');
	assert.equal(
		instanceOrigin('https://demo.altiusforms.com/fr/forms/studio/note/?tab=automation'),
		'https://demo.altiusforms.com',
	);
	assert.equal(instanceOrigin('http://localhost:8000/'), 'http://localhost:8000');
	assert.equal(instanceOrigin('ftp://demo.altiusforms.com'), null);
	assert.equal(instanceOrigin(''), null);
	assert.equal(instanceOrigin(undefined), null);
	assert.equal(instanceOrigin('https://'), null);
});

test('afterFromNext: only the position of the next page', () => {
	const next = `https://other.example/api/v1/integration/forms/${TOKEN}/submissions/?after=2026-11-14T08%3A30%3A00%2B01%3A00~42&since=x`;
	assert.equal(afterFromNext(next), '2026-11-14T08:30:00+01:00~42');
	assert.equal(afterFromNext(null), null);
	assert.equal(afterFromNext('not a url'), null);
});

test('fileNameFromDisposition', () => {
	assert.equal(fileNameFromDisposition('attachment; filename="ticket.jpg"'), 'ticket.jpg');
	assert.equal(
		fileNameFromDisposition(`attachment; filename="re?u.pdf"; filename*=UTF-8''re%C3%A7u%20d%C3%A9c.pdf`),
		'reçu déc.pdf',
	);
	assert.equal(fileNameFromDisposition('inline; filename=answer-12.pdf'), 'answer-12.pdf');
	assert.equal(fileNameFromDisposition('inline'), null);
	assert.equal(fileNameFromDisposition(undefined), null);
});

test('apiError: messages a person can act on', () => {
	let e = apiError(NODE, 403, {
		detail: 'Réservé à l’offre Connecté.',
		code: 'licence_connecte_requise',
		offre: 'https://altiusforms.com/fr/tarifs/',
	});
	assert.match(e.message, /Connected plan/);
	assert.match(e.description, /tarifs/);
	assert.equal(e.httpCode, '403');

	e = apiError(NODE, 401, { detail: 'Invalid or revoked integration key.' });
	assert.match(e.message, /integration key was refused/);
	e = apiError(NODE, 403, { detail: 'This key or account may not change the webhooks of this form.' });
	assert.match(e.message, /may not do this/);
	assert.match(e.description, /webhooks/);
	e = apiError(NODE, 404, { detail: 'Not found.' });
	assert.match(e.message, /form is not published/);
	// Not an answer of the API: the address does not exist on this instance.
	e = apiError(NODE, 404, Buffer.from('<html>Not Found</html>'));
	assert.match(e.message, /newer AltiusForms version/);
	e = apiError(NODE, 429, { detail: 'Request was throttled.' });
	assert.match(e.message, /Too many calls/);
	e = apiError(NODE, 400, { detail: 'since is not a date', code: 'invalid_since' });
	assert.equal(e.message, 'since is not a date');
	assert.match(e.description, /invalid_since/);
	e = apiError(NODE, 500, '');
	assert.match(e.message, /500/);
});

function answersApi(total, pages) {
	// `total` answers, ids 1…total; the instance gives `next` on another host
	// on purpose: the node must never call it.
	return fakeApi({
		[`GET /forms/${TOKEN}/submissions/`]: (request) => {
			pages.push({ ...request.qs });
			const limit = request.qs.limit;
			const start = request.qs.after ? Number(String(request.qs.after).split('~')[1]) : 0;
			const results = [];
			for (let id = start + 1; id <= Math.min(total, start + limit); id++) {
				results.push({ id, event: 'x', data: {} });
			}
			const last = results.length ? results[results.length - 1].id : start;
			const next =
				last < total
					? `https://evil.example/api/v1/integration/forms/${TOKEN}/submissions/?after=2026-01-01T00%3A00%3A00%2B00%3A00~${last}`
					: null;
			return { statusCode: 200, body: { count: results.length, next, results } };
		},
	});
}

test('getAnswers: every page, through the credential host only', async () => {
	const pages = [];
	const api = answersApi(450, pages);
	const ctx = executeContext({}, api);
	const answers = await getAnswers.call(ctx, TOKEN, { files: 'url', since: '2026-01-01T00:00:00' });
	assert.equal(answers.length, 450);
	assert.deepEqual(
		answers.slice(0, 3).map((a) => a.id),
		[1, 2, 3],
	);
	assert.equal(pages.length, 3);
	assert.deepEqual(pages[0], { payload: 'v2', files: 'url', since: '2026-01-01T00:00:00', limit: 200 });
	assert.equal(pages[1].after, '2026-01-01T00:00:00+00:00~200');
	assert.equal(pages[2].since, '2026-01-01T00:00:00');
	for (const { request, credentialType } of api.calls) {
		assert.equal(credentialType, 'altiusFormsApi');
		assert.ok(request.url.startsWith('https://demo.altiusforms.com/api/v1/integration/'), request.url);
		assert.equal(request.method, 'GET');
	}
});

test('getAnswers: a limit stops early and asks only for what is missing', async () => {
	const pages = [];
	const ctx = executeContext({}, answersApi(1000, pages));
	const answers = await getAnswers.call(ctx, TOKEN, { files: 'base64', limit: 250 });
	assert.equal(answers.length, 250);
	assert.deepEqual(
		pages.map((p) => p.limit),
		[200, 50],
	);
	assert.equal(pages[0].files, 'base64');
	assert.equal(pages[0].since, undefined);
});

test('an error of the instance becomes a NodeApiError', async () => {
	const api = fakeApi({
		[`GET /forms/${TOKEN}/submissions/`]: () => ({
			statusCode: 403,
			body: { detail: 'x', code: 'licence_connecte_requise', offre: 'https://altiusforms.com/fr/tarifs/' },
		}),
	});
	const ctx = executeContext({}, api);
	await assert.rejects(getAnswers.call(ctx, TOKEN, { files: 'url' }), (error) => {
		assert.equal(error.constructor.name, 'NodeApiError');
		assert.match(error.message, /Connected plan/);
		return true;
	});
});
