import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class AltiusFormsApi implements ICredentialType {
	name = 'altiusFormsApi';

	displayName = 'AltiusForms API';

	icon: Icon = {
		light: 'file:../icons/altiusforms.svg',
		dark: 'file:../icons/altiusforms.dark.svg',
	};

	documentationUrl = 'https://www.npmjs.com/package/n8n-nodes-altiusforms#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Instance URL',
			name: 'instanceUrl',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'https://name.altiusforms.com',
			description: 'The address of your AltiusForms instance',
		},
		{
			displayName: 'Integration Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'afi_…',
			description:
				'Created in AltiusForms under API and integration → Integration keys. To register the trigger on a form, the key needs the « Manage the integration » scope.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Integration {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			// As the nodes read it (shared/transport.ts, instanceOrigin): https:// added
			// when left out, no final slash.
			baseURL:
				'={{ (/^https?:\\/\\//i.test($credentials.instanceUrl.trim()) ? "" : "https://") + $credentials.instanceUrl.trim().replace(/\\/+$/, "") }}',
			url: '/api/v1/integration/',
			method: 'GET',
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'can_read_answers',
					value: false,
					message:
						'The key works, but this instance does not have the « Connecté » plan: answers, PDFs, files and the trigger are not available.',
				},
			},
		],
	};
}
