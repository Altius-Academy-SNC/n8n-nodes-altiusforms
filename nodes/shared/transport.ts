import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'altiusFormsApi';

/** The integration API of an instance (formsbuilder/api_integration_views.py). */
export const API_PATH = '/api/v1/integration';

/** The largest page `…/submissions/` gives (SUBMISSIONS_PAGE_SIZE). */
export const ANSWERS_PAGE_SIZE = 200;

export type ApiContext = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

export function isObject(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The origin of the instance from what the person typed:
 * `name.altiusforms.com`, `https://name.altiusforms.com/` or the address of
 * any page of it. Null when it is not a web address.
 */
export function instanceOrigin(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	let text = value.trim();
	if (text === '') return null;
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
	let parsed: URL;
	try {
		parsed = new URL(text);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
	return parsed.origin;
}

/** One path segment (a form token, an id), escaped. */
export function segment(value: string | number): string {
	return encodeURIComponent(String(value).trim());
}

/** The body of an answer that is not JSON yet (bytes asked for, or an error page). */
export function decodeBody(body: unknown): unknown {
	let text: string | null = null;
	if (typeof body === 'string') text = body;
	else if (Buffer.isBuffer(body)) text = body.toString('utf8');
	else if (body instanceof ArrayBuffer) text = Buffer.from(body).toString('utf8');
	if (text === null) return body;
	try {
		return JSON.parse(text);
	} catch {
		return { body: text.slice(0, 500) };
	}
}

/** An error the person can act on, from what the instance answered. */
export function apiError(node: INode, statusCode: number, rawBody: unknown): NodeApiError {
	const body = decodeBody(rawBody);
	const detail = isObject(body) && typeof body.detail === 'string' ? body.detail : undefined;
	const code = isObject(body) && typeof body.code === 'string' ? body.code : undefined;
	let message: string;
	let description = detail;
	if (code === 'licence_connecte_requise') {
		message = 'Your AltiusForms instance needs the « Connecté » plan for this';
		const page = isObject(body) && typeof body.offre === 'string' ? body.offre : '';
		description = [detail, page ? `Plans: ${page}` : ''].filter(Boolean).join(' ');
	} else if (statusCode === 401) {
		message = 'The integration key was refused: it is wrong, revoked or expired';
	} else if (statusCode === 403) {
		message = 'This integration key may not do this';
		description =
			detail ??
			'Registering a webhook needs a key with the « Manage the integration » scope, created by a person who manages the form.';
	} else if (statusCode === 404 && detail === undefined) {
		// Not an answer of the API (which always says « detail »): the address
		// itself is unknown, on an instance older than this feature.
		message = 'This instance does not know this address yet: it needs a newer AltiusForms version';
	} else if (statusCode === 404) {
		message =
			'Not found: the form is not published or not managed by this key, or the answer or file does not exist';
	} else if (statusCode === 429) {
		message = 'Too many calls to the instance: wait a minute, or slow the workflow down';
	} else if (statusCode === 400) {
		message = detail ?? 'The instance refused the request';
		description = code ? `Code: ${code}` : undefined;
	} else {
		message = detail ?? `The instance answered with status ${statusCode}`;
	}
	const errorBody: JsonObject = isObject(body)
		? (body as JsonObject)
		: { body: String(body ?? '') };
	return new NodeApiError(node, errorBody, {
		message,
		description,
		httpCode: String(statusCode),
	});
}

export interface ApiRequestOptions {
	qs?: IDataObject;
	body?: IDataObject;
	/** Ask for bytes (a PDF, a file): the body comes back as a Buffer. */
	binary?: boolean;
}

/** One call to the integration API with the credential's key; errors become NodeApiError. */
export async function apiRequest(
	this: ApiContext,
	method: IHttpRequestMethods,
	path: string,
	options: ApiRequestOptions = {},
): Promise<IN8nHttpFullResponse> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const origin = instanceOrigin(credentials.instanceUrl);
	if (origin === null) {
		throw new NodeOperationError(
			this.getNode(),
			'The instance address in the AltiusForms credential is not a web address',
			{ description: 'Use the address of your instance, e.g. https://name.altiusforms.com' },
		);
	}
	const request: IHttpRequestOptions = {
		method,
		url: `${origin}${API_PATH}${path}`,
		qs: options.qs,
		headers: { Accept: options.binary ? '*/*' : 'application/json' },
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		json: !options.binary,
	};
	if (options.body !== undefined) request.body = options.body;
	if (options.binary) request.encoding = 'arraybuffer';

	let response: IN8nHttpFullResponse;
	try {
		response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			CREDENTIAL_NAME,
			request,
		)) as IN8nHttpFullResponse;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: `Could not reach the AltiusForms instance at ${origin}`,
		});
	}
	if (response.statusCode >= 200 && response.statusCode < 300) return response;
	throw apiError(this.getNode(), response.statusCode, response.body);
}

/** The JSON body of a call. */
export async function apiJson(
	this: ApiContext,
	method: IHttpRequestMethods,
	path: string,
	options: ApiRequestOptions = {},
): Promise<IDataObject | IDataObject[]> {
	const response = await apiRequest.call(this, method, path, options);
	const body = decodeBody(response.body);
	return (Array.isArray(body) || isObject(body) ? body : {}) as IDataObject | IDataObject[];
}

/** The `after` position of a `next` address of `…/submissions/` (never the address itself). */
export function afterFromNext(next: unknown): string | null {
	if (typeof next !== 'string' || next === '') return null;
	try {
		return new URL(next).searchParams.get('after');
	} catch {
		return null;
	}
}

export interface AnswersQuery {
	since?: string;
	files: 'url' | 'base64';
	/** At most this many answers; undefined = all of them. */
	limit?: number;
}

/**
 * The answers of a form, oldest first, page after page. The `next` address
 * is not followed as is: only its position (`after`) is sent again to the
 * instance of the credential, so the key never goes to another host.
 */
export async function getAnswers(
	this: ApiContext,
	token: string,
	query: AnswersQuery,
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	const qs: IDataObject = { payload: 'v2', files: query.files };
	if (query.since) qs.since = query.since;
	const seen = new Set<string>();
	for (;;) {
		const left = query.limit === undefined ? ANSWERS_PAGE_SIZE : query.limit - results.length;
		if (left <= 0) break;
		qs.limit = Math.min(ANSWERS_PAGE_SIZE, left);
		const page = await apiJson.call(this, 'GET', `/forms/${segment(token)}/submissions/`, { qs });
		const items = isObject(page) && Array.isArray(page.results) ? page.results : [];
		for (const item of items) if (isObject(item)) results.push(item);
		const after = isObject(page) ? afterFromNext(page.next) : null;
		if (after === null || seen.has(after) || items.length === 0) break;
		seen.add(after);
		qs.after = after;
	}
	return query.limit === undefined ? results : results.slice(0, query.limit);
}

/** File name from a Content-Disposition header (RFC 5987 `filename*` first). */
export function fileNameFromDisposition(header: unknown): string | null {
	const value = Array.isArray(header) ? header[0] : header;
	if (typeof value !== 'string') return null;
	const extended = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(value);
	if (extended) {
		try {
			return decodeURIComponent(extended[2].trim().replace(/^"|"$/g, ''));
		} catch {
			// Not percent-encoded as it should be: fall back to the plain name below.
		}
	}
	const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/i.exec(value);
	if (plain) return (plain[1] ?? plain[2] ?? '').trim() || null;
	return null;
}
