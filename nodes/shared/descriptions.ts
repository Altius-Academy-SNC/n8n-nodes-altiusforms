import type { INodeProperties } from 'n8n-workflow';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** The form, from the list of published forms, by its address or by its token. */
export const formLocator: INodeProperties = {
	displayName: 'Form',
	name: 'form',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'A published form managed by the person who created the integration key',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			placeholder: 'Select a form...',
			typeOptions: {
				searchListMethod: 'searchForms',
				searchable: true,
			},
		},
		{
			displayName: 'By URL',
			name: 'url',
			type: 'string',
			placeholder: 'https://name.altiusforms.com/public/3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04/',
			extractValue: {
				type: 'regex',
				regex: `(${UUID})`,
			},
			validation: [
				{
					type: 'regex',
					properties: {
						regex: `.*${UUID}.*`,
						errorMessage: 'Not the public address of a form: it must contain the form token',
					},
				},
			],
		},
		{
			displayName: 'By Token',
			name: 'id',
			type: 'string',
			placeholder: '3f1c9a52-7d4e-4b0a-9c61-2e8f5d7a1b04',
			validation: [
				{
					type: 'regex',
					properties: {
						regex: `^\\s*${UUID}\\s*$`,
						errorMessage: 'Not a form token',
					},
				},
			],
		},
	],
};

/** How the files of an answer come out (shared/answers.ts, FileContents). */
export function fileContentsOption(defaultValue: 'url' | 'base64' | 'binary'): INodeProperties {
	return {
		displayName: 'File Contents',
		name: 'fileContents',
		type: 'options',
		default: defaultValue,
		description: 'How the files attached to an answer come out',
		options: [
			{
				name: 'Address Only',
				value: 'url',
				description: 'Each file with its address only: read it later with Answer → Get File',
			},
			{
				name: 'Base64 in JSON',
				value: 'base64',
				description: 'The bytes of each file in content_base64, as the webhook sends them',
			},
			{
				name: 'Binary Data',
				value: 'binary',
				description:
					'The bytes as n8n binary data (file_0, file_1…), ready to attach to an e-mail or to upload',
			},
		],
	};
}

/** One item per row of a repeatable section (shared/answers.ts, splitAnswer). */
export const splitOption: INodeProperties = {
	displayName: 'Split Into Items By Section Name or ID',
	name: 'splitBy',
	type: 'options',
	default: '',
	typeOptions: {
		loadOptionsMethod: 'getRepeatableSections',
		loadOptionsDependsOn: ['form.value'],
	},
	description:
		'One item per row of this repeatable section, e.g. one item per expense line. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
};
