import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { formLocator } from '../../shared/descriptions';
import { apiJson, isObject, segment } from '../../shared/transport';

const show = (operation: string[]) => ({ show: { resource: ['form'], operation } });

const languageOption: INodeProperties = {
	displayName: 'Language',
	name: 'language',
	type: 'options',
	default: '',
	description: 'Language of the labels; by default the language of the instance',
	options: [
		{ name: 'Default', value: '' },
		{ name: 'English', value: 'en' },
		{ name: 'French', value: 'fr' },
		{ name: 'German', value: 'de' },
		{ name: 'Italian', value: 'it' },
	],
};

export const formDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['form'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a form with its questions (name, label, type, path in the answer data)',
				action: 'Get a form',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get the published forms the key may read',
				action: 'Get many forms',
			},
			{
				name: 'Get Version',
				value: 'getVersion',
				description: 'Get the questions of one version of a form',
				action: 'Get a form version',
			},
		],
		default: 'getAll',
	},
	{ ...formLocator, displayOptions: show(['get', 'getVersion']) },
	{
		displayName: 'Version',
		name: 'version',
		type: 'number',
		required: true,
		default: 1,
		typeOptions: { minValue: 1, numberPrecision: 0 },
		displayOptions: show(['getVersion']),
		description: 'Number of the version, as in the form.version field of an answer',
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
		displayOptions: { show: { resource: ['form'], operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Include Internal Forms',
				name: 'includeInternal',
				type: 'boolean',
				default: true,
				description:
					'Whether to include the forms for signed-in people or chosen groups (only with a key created with « Internal forms too »)',
			},
			languageOption,
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show(['get', 'getVersion']),
		options: [languageOption],
	},
];

function langQuery(options: IDataObject): IDataObject {
	return typeof options.language === 'string' && options.language ? { lang: options.language } : {};
}

export async function executeForm(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const paired = { item: i };

	if (operation === 'getAll') {
		const qs = langQuery(options);
		if (options.includeInternal !== false) qs.include = 'internal';
		const forms = await apiJson.call(this, 'GET', '/forms/', { qs });
		let list = (Array.isArray(forms) ? forms : []).filter(isObject);
		if (!this.getNodeParameter('returnAll', i, false)) {
			list = list.slice(0, this.getNodeParameter('limit', i, 50) as number);
		}
		return list.map((json) => ({ json, pairedItem: paired }));
	}

	const token = String(this.getNodeParameter('form', i, '', { extractValue: true })).trim();
	if (operation === 'get') {
		const form = await apiJson.call(this, 'GET', `/forms/${segment(token)}/`, {
			qs: langQuery(options),
		});
		return [{ json: isObject(form) ? form : {}, pairedItem: paired }];
	}
	if (operation === 'getVersion') {
		const version = this.getNodeParameter('version', i) as number;
		const form = await apiJson.call(
			this,
			'GET',
			`/forms/${segment(token)}/versions/${segment(Math.trunc(version))}/`,
			{ qs: langQuery(options) },
		);
		return [{ json: isObject(form) ? form : {}, pairedItem: paired }];
	}
	throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}
