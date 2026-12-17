import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { answerItems, filesMode, filesToBinary, type FileContents } from '../../shared/answers';
import { fileContentsOption, formLocator, splitOption } from '../../shared/descriptions';
import {
	apiJson,
	apiRequest,
	fileNameFromDisposition,
	getAnswers,
	isObject,
	segment,
} from '../../shared/transport';

const show = (operation: string[]) => ({ show: { resource: ['answer'], operation } });

export const answerDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['answer'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get one answer, as the webhook sends it',
				action: 'Get an answer',
			},
			{
				name: 'Get File',
				value: 'getFile',
				description: 'Download a file attached to an answer',
				action: 'Get a file of an answer',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get the answers of a form, oldest first',
				action: 'Get many answers',
			},
			{
				name: 'Get PDF',
				value: 'getPdf',
				description:
					'Download the PDF of an answer (the official PDF filled in when the form has one)',
				action: 'Get the PDF of an answer',
			},
		],
		default: 'getAll',
	},
	{ ...formLocator, displayOptions: { show: { resource: ['answer'] } } },
	{
		displayName: 'Answer ID',
		name: 'answerId',
		type: 'string',
		required: true,
		default: '',
		placeholder: '1234',
		displayOptions: show(['get', 'getFile', 'getPdf']),
		description: 'The ID of the answer, given under submission in the trigger output',
	},
	{
		displayName: 'File ID',
		name: 'fileId',
		type: 'string',
		required: true,
		default: '',
		placeholder: '812',
		displayOptions: show(['getFile']),
		description:
			'The ID of the file (an item of files[] in the answer, or the answer to a file question)',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show(['getFile', 'getPdf']),
		hint: 'The name of the output binary field to put the file in',
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: show(['getAll']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		default: 50,
		typeOptions: { minValue: 1 },
		displayOptions: { show: { resource: ['answer'], operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Submitted After',
				name: 'since',
				type: 'dateTime',
				default: '',
				description:
					'Only the answers submitted strictly after this moment (without a time zone, the time zone of the instance applies)',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['get', 'getAll']),
		options: [fileContentsOption('url'), splitOption],
	},
];

function toBuffer(body: unknown): Buffer {
	if (Buffer.isBuffer(body)) return body;
	if (body instanceof ArrayBuffer) return Buffer.from(body);
	if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
	if (typeof body === 'string') return Buffer.from(body, 'binary');
	return Buffer.alloc(0);
}

function idParameter(this: IExecuteFunctions, name: string, label: string, i: number): string {
	const value = String(this.getNodeParameter(name, i, '')).trim();
	if (!/^\d+$/.test(value)) {
		throw new NodeOperationError(this.getNode(), `${label} must be a number, not “${value}”`, {
			itemIndex: i,
		});
	}
	return value;
}

async function outputItems(
	this: IExecuteFunctions,
	answers: IDataObject[],
	options: IDataObject,
	i: number,
): Promise<INodeExecutionData[]> {
	const contents = (options.fileContents as FileContents | undefined) ?? 'url';
	const splitBy = typeof options.splitBy === 'string' ? options.splitBy.trim() : '';
	const out: INodeExecutionData[] = [];
	for (const answer of answers) {
		for (const item of answerItems(answer, splitBy)) {
			if (contents === 'binary') {
				const data = await filesToBinary(
					item,
					async (buffer, name, type) => await this.helpers.prepareBinaryData(buffer, name, type),
				);
				out.push({ ...data, pairedItem: { item: i } });
			} else {
				out.push({ json: item, pairedItem: { item: i } });
			}
		}
	}
	return out;
}

async function download(
	this: IExecuteFunctions,
	path: string,
	fallbackName: string,
	fallbackType: string,
	json: IDataObject,
	i: number,
): Promise<INodeExecutionData[]> {
	const response = await apiRequest.call(this, 'GET', path, { binary: true });
	const buffer = toBuffer(response.body);
	const headers = response.headers ?? {};
	const name = fileNameFromDisposition(headers['content-disposition']) ?? fallbackName;
	const type =
		String(headers['content-type'] ?? fallbackType)
			.split(';')[0]
			.trim() || fallbackType;
	const property = this.getNodeParameter('binaryPropertyName', i, 'data') as string;
	const binary = await this.helpers.prepareBinaryData(buffer, name, type);
	return [
		{
			json: { ...json, file_name: name, content_type: type, size: buffer.length },
			binary: { [property]: binary },
			pairedItem: { item: i },
		},
	];
}

export async function executeAnswer(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	const token = String(this.getNodeParameter('form', i, '', { extractValue: true })).trim();
	const form = segment(token);

	if (operation === 'getAll') {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const answers = await getAnswers.call(this, token, {
			since: typeof filters.since === 'string' && filters.since ? filters.since : undefined,
			files: filesMode((options.fileContents as FileContents | undefined) ?? 'url'),
			limit: returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number),
		});
		return await outputItems.call(this, answers, options, i);
	}

	const answerId = idParameter.call(this, 'answerId', 'Answer ID', i);
	if (operation === 'get') {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const answer = await apiJson.call(this, 'GET', `/forms/${form}/submissions/${answerId}/`, {
			qs: { files: filesMode((options.fileContents as FileContents | undefined) ?? 'url') },
		});
		return await outputItems.call(this, [isObject(answer) ? answer : {}], options, i);
	}
	if (operation === 'getPdf') {
		return await download.call(
			this,
			`/forms/${form}/submissions/${answerId}/pdf/`,
			`answer-${answerId}.pdf`,
			'application/pdf',
			{ form: token, answer_id: Number(answerId) },
			i,
		);
	}
	if (operation === 'getFile') {
		const fileId = idParameter.call(this, 'fileId', 'File ID', i);
		return await download.call(
			this,
			`/forms/${form}/submissions/${answerId}/files/${fileId}/`,
			`file-${fileId}`,
			'application/octet-stream',
			{ form: token, answer_id: Number(answerId), file_id: fileId },
			i,
		);
	}
	throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}
