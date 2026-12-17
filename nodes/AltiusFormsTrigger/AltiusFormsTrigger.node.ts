import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IHookFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { answerItems, filesMode, filesToBinary, type FileContents } from '../shared/answers';
import { fileContentsOption, formLocator, splitOption } from '../shared/descriptions';
import { getRepeatableSections, searchForms } from '../shared/methods';
import { EVENT_HEADER, newSecret, SIGNATURE_HEADER, verifySignature } from '../shared/signature';
import { apiJson, isObject, segment } from '../shared/transport';

export const EVENT_ANSWER = 'submission.created';
export const EVENT_VERSION = 'form.version';

/**
 * Files carried in the call, all of one answer together (MB). n8n refuses a
 * body above N8N_PAYLOAD_SIZE_MAX (16 MB by default) and base64 adds a third:
 * 10 MB of files stay under it. The instance's own default (20) would not.
 */
export const DEFAULT_INLINE_MAX_MB = 10;

/** What the instance is told at activation (PUT …/webhook/). */
export function webhookSettings(url: string, secret: string, options: IDataObject): IDataObject {
	const contents = (options.fileContents as FileContents | undefined) ?? 'binary';
	const body: IDataObject = { url, secret, format: 'v2', files: filesMode(contents) };
	if (contents !== 'url') {
		const mb =
			typeof options.inlineMaxMb === 'number' ? options.inlineMaxMb : DEFAULT_INLINE_MAX_MB;
		body.inline_max_mb = Math.min(50, Math.max(1, Math.trunc(mb)));
	}
	return body;
}

function formToken(context: IHookFunctions): string {
	return String(context.getNodeParameter('form', '', { extractValue: true }) ?? '').trim();
}

async function removeWebhook(context: IHookFunctions, token: string, url: string): Promise<void> {
	await apiJson.call(context, 'DELETE', `/forms/${segment(token)}/webhook/`, {
		body: { url },
		qs: { url },
	});
}

export class AltiusFormsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AltiusForms Trigger',
		name: 'altiusFormsTrigger',
		icon: {
			light: 'file:../../icons/altiusforms.svg',
			dark: 'file:../../icons/altiusforms.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a form of AltiusForms receives an answer',
		defaults: {
			name: 'AltiusForms Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'altiusFormsApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'Needs the « Connecté » plan, a key with the « Manage the integration » scope, and an n8n the instance can reach on the internet',
				name: 'requirementsNotice',
				type: 'notice',
				default: '',
			},
			formLocator,
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: [EVENT_ANSWER],
				options: [
					{
						name: 'New Answer',
						value: EVENT_ANSWER,
						description: 'A person finished an answer to the form',
					},
					{
						name: 'Form Version Published',
						value: EVENT_VERSION,
						description:
							'A new version of the form was published: the questions added, removed or changed',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					fileContentsOption('binary'),
					{
						displayName: 'Max Size of Inline Files (MB)',
						name: 'inlineMaxMb',
						type: 'number',
						default: DEFAULT_INLINE_MAX_MB,
						typeOptions: { minValue: 1, maxValue: 50, numberPrecision: 0 },
						description:
							'All files of one answer together; above it, a file comes with its address only (AltiusForms → Answer → Get File). Above 10, raise N8N_PAYLOAD_SIZE_MAX on n8n (16 MB by default).',
					},
					splitOption,
				],
			},
		],
	};

	methods = {
		listSearch: {
			searchForms,
		},
		loadOptions: {
			getRepeatableSections,
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				// The integration API has no address to read one webhook back, and
				// PUT …/webhook/ is idempotent (one webhook per address, its settings
				// replaced): it is simply set again at every activation, with the
				// same secret (create).
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default');
				const token = formToken(this);
				if (!url || !token) {
					throw new NodeOperationError(this.getNode(), 'Choose the form to listen to');
				}
				const staticData = this.getWorkflowStaticData('node');
				const sameHook = staticData.webhookUrl === url && staticData.formToken === token;

				// A webhook left on another form (or at another address) by an
				// activation that could not clean up: removed first.
				if (
					!sameHook &&
					typeof staticData.formToken === 'string' &&
					typeof staticData.webhookUrl === 'string'
				) {
					try {
						await removeWebhook(this, staticData.formToken, staticData.webhookUrl);
					} catch (error) {
						this.logger.warn(
							`AltiusForms Trigger: the previous webhook (form ${staticData.formToken}) could not be removed: ${(error as Error).message}`,
						);
					}
				}

				// The same secret while the address and the form stay the same: a call
				// already on its way when n8n restarts is still accepted.
				const secret =
					sameHook && typeof staticData.secret === 'string' && staticData.secret
						? staticData.secret
						: newSecret();
				const options = this.getNodeParameter('options', {}) as IDataObject;
				const answer = await apiJson.call(this, 'PUT', `/forms/${segment(token)}/webhook/`, {
					body: webhookSettings(url, secret, options),
				});
				if (isObject(answer) && typeof answer.format === 'string' && answer.format !== 'v2') {
					// Not left behind: it would send answers this trigger cannot read.
					try {
						await removeWebhook(this, token, url);
					} catch (error) {
						this.logger.warn(
							`AltiusForms Trigger: the v1 webhook of form ${token} could not be removed: ${(error as Error).message}`,
						);
					}
					throw new NodeOperationError(
						this.getNode(),
						'The instance set the webhook in its old format (v1): the « Connecté » plan is needed',
					);
				}
				staticData.webhookUrl = url;
				staticData.formToken = token;
				staticData.secret = secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const url =
					typeof staticData.webhookUrl === 'string'
						? staticData.webhookUrl
						: this.getNodeWebhookUrl('default');
				const token =
					typeof staticData.formToken === 'string' ? staticData.formToken : formToken(this);
				if (url && token) {
					try {
						await removeWebhook(this, token, url);
					} catch (error) {
						// Form deleted or unpublished on the instance: its webhooks are gone with it.
						if (!(error instanceof NodeApiError && error.httpCode === '404')) {
							this.logger.warn(
								`AltiusForms Trigger: the webhook of form ${token} could not be removed: ${(error as Error).message}`,
							);
							return false;
						}
					}
				}
				delete staticData.webhookUrl;
				delete staticData.formToken;
				delete staticData.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const refuse = (status: number, message: string): IWebhookResponseData => {
			res.status(status).json({ message });
			return { noWebhookResponse: true };
		};

		if (!Buffer.isBuffer(req.rawBody) && typeof req.readRawBody === 'function') {
			await req.readRawBody();
		}
		const raw = req.rawBody;
		if (!Buffer.isBuffer(raw) || raw.length === 0) return refuse(400, 'Empty body');

		// Signed by the instance with the secret given at activation, at most 5 minutes ago.
		const staticData = this.getWorkflowStaticData('node');
		const secret = typeof staticData.secret === 'string' ? staticData.secret : '';
		const check = verifySignature(
			raw,
			req.headers[SIGNATURE_HEADER],
			secret,
			Math.floor(Date.now() / 1000),
		);
		if (!check.ok) return refuse(401, `Signature refused: ${check.reason}`);

		let payload: unknown;
		try {
			payload = JSON.parse(raw.toString('utf8'));
		} catch {
			return refuse(400, 'The body is not JSON');
		}
		if (!isObject(payload)) return refuse(400, 'The body is not a JSON object');

		const header = req.headers[EVENT_HEADER];
		const event =
			(Array.isArray(header) ? header[0] : header) ||
			(typeof payload.event === 'string' ? payload.event : '');
		const events = this.getNodeParameter('events', []) as string[];
		if (!events.includes(event)) {
			// Every event comes to the same address: the ones not chosen are acknowledged only.
			return { webhookResponse: { received: true, ignored: event } };
		}

		const options = this.getNodeParameter('options', {}) as IDataObject;
		const contents = (options.fileContents as FileContents | undefined) ?? 'binary';
		const splitBy = typeof options.splitBy === 'string' ? options.splitBy.trim() : '';
		const items = event === EVENT_ANSWER ? answerItems(payload, splitBy) : [payload];

		const output: INodeExecutionData[] = [];
		for (const item of items) {
			if (contents === 'binary' && event === EVENT_ANSWER) {
				output.push(
					await filesToBinary(
						item,
						async (buffer, name, type) => await this.helpers.prepareBinaryData(buffer, name, type),
					),
				);
			} else {
				output.push({ json: item });
			}
		}
		return { workflowData: [output] };
	}
}
