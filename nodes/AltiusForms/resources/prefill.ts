import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { jsonParse, NodeOperationError } from 'n8n-workflow';
import { formLocator } from '../../shared/descriptions';
import { apiJson, isObject, segment } from '../../shared/transport';

const show = (extra: IDataObject = {}) => ({
	show: { resource: ['prefill'], operation: ['create'], ...extra },
});

export const prefillDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['prefill'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description:
					'Create a link to the form with some answers already filled in, e.g. to send to a customer',
				action: 'Create a prefilled link',
			},
		],
		default: 'create',
	},
	{
		displayName:
			'Needs an AltiusForms instance recent enough to have prefilled links (the address …/prefill/ of the integration API)',
		name: 'prefillNotice',
		type: 'notice',
		default: '',
		displayOptions: show(),
	},
	{ ...formLocator, displayOptions: show() },
	{
		displayName: 'Answers Input',
		name: 'answersInput',
		type: 'options',
		default: 'fields',
		displayOptions: show(),
		options: [
			{
				name: 'Pick Questions',
				value: 'fields',
				description: 'Choose questions of the form and give their values',
			},
			{
				name: 'JSON',
				value: 'json',
				description:
					'Give the answers as JSON, keyed by question name (needed for repeatable sections: a list of rows)',
			},
		],
	},
	{
		displayName: 'Answers',
		name: 'answers',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Answer',
		default: {},
		displayOptions: show({ answersInput: ['fields'] }),
		options: [
			{
				displayName: 'Answer',
				name: 'answer',
				values: [
					{
						displayName: 'Question Name or ID',
						name: 'question',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getQuestions',
							loadOptionsDependsOn: ['form.value'],
						},
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
					},
				],
			},
		],
	},
	{
		displayName: 'Answers (JSON)',
		name: 'answersJson',
		type: 'json',
		required: true,
		default: '{\n  "nom": "Muster"\n}',
		displayOptions: show({ answersInput: ['json'] }),
		description: 'Answers keyed by question name, as in the data of an answer',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(),
		options: [
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
				description: 'The person the link is for',
			},
			{
				displayName: 'Expires At',
				name: 'expiresAt',
				type: 'dateTime',
				default: '',
				description: 'After this moment the link no longer opens the prefilled form',
			},
			{
				displayName: 'Lock Prefilled Answers',
				name: 'locked',
				type: 'boolean',
				default: false,
				description: 'Whether the person may not change the answers filled in by the link',
			},
			{
				displayName: 'Single Use',
				name: 'singleUse',
				type: 'boolean',
				default: false,
				description: 'Whether the link works for one answer only',
			},
		],
	},
];

function answersData(this: IExecuteFunctions, i: number): IDataObject {
	if (this.getNodeParameter('answersInput', i, 'fields') === 'json') {
		const raw = this.getNodeParameter('answersJson', i, {});
		const value =
			typeof raw === 'string'
				? jsonParse<unknown>(raw, { errorMessage: 'Answers (JSON) is not valid JSON' })
				: raw;
		if (!isObject(value)) {
			throw new NodeOperationError(this.getNode(), 'Answers (JSON) must be an object', {
				description: 'For example {"nom": "Muster", "depenses": [{"montant": 42.5}]}',
				itemIndex: i,
			});
		}
		return value;
	}
	const answers = this.getNodeParameter('answers.answer', i, []) as Array<{
		question?: string;
		value?: unknown;
	}>;
	const data: IDataObject = {};
	for (const { question, value } of answers) {
		if (typeof question === 'string' && question.trim()) {
			data[question.trim()] = value as IDataObject[keyof IDataObject];
		}
	}
	return data;
}

export async function executePrefill(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<INodeExecutionData[]> {
	if (operation !== 'create') {
		throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
			itemIndex: i,
		});
	}
	const token = String(this.getNodeParameter('form', i, '', { extractValue: true })).trim();
	const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const body: IDataObject = { data: answersData.call(this, i) };
	if (typeof extra.email === 'string' && extra.email.trim()) body.email = extra.email.trim();
	if (typeof extra.expiresAt === 'string' && extra.expiresAt) body.expires_at = extra.expiresAt;
	if (extra.singleUse !== undefined) body.single_use = extra.singleUse === true;
	if (extra.locked !== undefined) body.locked = extra.locked === true;
	const link = await apiJson.call(this, 'POST', `/forms/${segment(token)}/prefill/`, { body });
	return [{ json: isObject(link) ? link : { result: link }, pairedItem: { item: i } }];
}
