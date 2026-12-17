'use strict';
// Fake n8n contexts for the unit tests (node:test, run on the compiled dist/).

const NODE = {
	id: 'node-1',
	name: 'AltiusForms',
	type: 'n8n-nodes-altiusforms.altiusForms',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

const CREDENTIALS = { instanceUrl: 'https://demo.altiusforms.com/', apiKey: 'afi_test' };

/**
 * A fake API: `routes` maps "METHOD path" (path after /api/v1/integration,
 * without the query) to a function (request) => {statusCode, body, headers}.
 * Every request is kept in `calls`.
 */
function fakeApi(routes) {
	const calls = [];
	async function httpRequestWithAuthentication(credentialType, request) {
		calls.push({ credentialType, request });
		const url = new URL(request.url);
		const prefix = '/api/v1/integration';
		const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
		const handler = routes[`${request.method} ${path}`];
		if (!handler) return { statusCode: 404, body: '<html>Not Found</html>', headers: {} };
		const answer = await handler(request);
		return { headers: {}, ...answer };
	}
	return { calls, httpRequestWithAuthentication };
}

async function prepareBinaryData(buffer, fileName, mimeType) {
	return {
		data: buffer.toString('base64'),
		fileName,
		mimeType,
		fileSize: String(buffer.length),
	};
}

/** IExecuteFunctions with the given parameters (same for every item). */
function executeContext(parameters, api, items = [{ json: {} }]) {
	return {
		getInputData: () => items,
		getNode: () => NODE,
		getCredentials: async () => CREDENTIALS,
		continueOnFail: () => false,
		getNodeParameter(name, _i, fallback) {
			const value = name.split('.').reduce((o, k) => (o == null ? undefined : o[k]), parameters);
			return value === undefined ? fallback : value;
		},
		helpers: {
			httpRequestWithAuthentication: api.httpRequestWithAuthentication,
			prepareBinaryData,
		},
	};
}

/** IHookFunctions for the trigger's webhook methods. */
function hookContext(parameters, api, staticData, webhookUrl = 'https://n8n.example.ch/webhook/abc/webhook') {
	const warnings = [];
	return {
		warnings,
		getNode: () => ({ ...NODE, name: 'AltiusForms Trigger' }),
		getCredentials: async () => CREDENTIALS,
		getNodeWebhookUrl: () => webhookUrl,
		getWorkflowStaticData: () => staticData,
		getNodeParameter(name, fallback) {
			return parameters[name] === undefined ? fallback : parameters[name];
		},
		logger: { warn: (m) => warnings.push(m), debug() {}, info() {}, error() {} },
		helpers: { httpRequestWithAuthentication: api.httpRequestWithAuthentication },
	};
}

/** IWebhookFunctions for one incoming call. */
function webhookContext(parameters, staticData, rawBody, headers) {
	const response = { statusCode: null, body: null };
	const res = {
		status(code) {
			response.statusCode = code;
			return res;
		},
		json(body) {
			response.body = body;
			return res;
		},
	};
	return {
		response,
		getNode: () => ({ ...NODE, name: 'AltiusForms Trigger' }),
		getRequestObject: () => ({ rawBody, headers }),
		getResponseObject: () => res,
		getWorkflowStaticData: () => staticData,
		getNodeParameter(name, fallback) {
			return parameters[name] === undefined ? fallback : parameters[name];
		},
		helpers: { prepareBinaryData },
	};
}

/** The documented webhook v2 body (users/integration_page.py), two expense rows. */
function samplePayload() {
	return {
		event: 'submission.created',
		delivery_id: '6d0f2b8e-3c1a-4f57-9b2e-8a4c7d1e5f90',
		sent_at: '2026-11-11T09:30:13.101112+00:00',
		form: {
			token: '3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04',
			slug: 'note-de-frais',
			name: 'Note de frais',
			title: 'Note de frais',
			version: 4,
		},
		submission: { id: 1234, date_submitted: '2026-11-11T09:30:12.345678+00:00', form_version: 4 },
		data: {
			collaborateur: 'Muster',
			mois: '2026-11',
			signature: '900',
			depenses: [
				{ date: '2026-11-03', montant: 42.5, justificatif: '812' },
				{ date: '2026-11-04', montant: 812, justificatif: ['813', '814'] },
			],
		},
		files: [
			{
				id: '812',
				field: 'justificatif',
				name: 'ticket.jpg',
				content_type: 'image/jpeg',
				size: 3,
				sha256: 'x',
				url: 'https://demo.altiusforms.com/api/v1/integration/forms/t/submissions/1234/files/812/',
				content_base64: Buffer.from('abc').toString('base64'),
			},
			{
				id: '813',
				field: 'justificatif',
				name: 'taxi.pdf',
				content_type: 'application/pdf',
				size: 4,
				sha256: 'y',
				url: 'https://demo.altiusforms.com/…/813/',
				content_base64: Buffer.from('%PDF').toString('base64'),
			},
			{
				id: '814',
				field: 'justificatif',
				name: 'big.tif',
				content_type: 'image/tiff',
				size: 99999999,
				sha256: 'z',
				url: 'https://demo.altiusforms.com/…/814/',
				content_omitted: 'too_large',
			},
			{
				id: '900',
				field: 'signature',
				name: 'signature.png',
				content_type: 'image/png',
				size: 2,
				sha256: 's',
				url: 'https://demo.altiusforms.com/…/900/',
				content_base64: Buffer.from('ok').toString('base64'),
			},
		],
	};
}

module.exports = {
	NODE,
	CREDENTIALS,
	fakeApi,
	executeContext,
	hookContext,
	webhookContext,
	samplePayload,
	prepareBinaryData,
};
