import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { getQuestions, getRepeatableSections, searchForms } from '../shared/methods';
import { answerDescription, executeAnswer } from './resources/answer';
import { executeForm, formDescription } from './resources/form';
import { executePrefill, prefillDescription } from './resources/prefill';

/**
 * Programmatic rather than declarative: answers are read page after page
 * (the position of the next page is taken from the answer, never its
 * address), PDFs and files come back as binary data, and one answer can be
 * split into one item per row of a repeatable section.
 */
export class AltiusForms implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AltiusForms',
		name: 'altiusForms',
		icon: {
			light: 'file:../../icons/altiusforms.svg',
			dark: 'file:../../icons/altiusforms.dark.svg',
		},
		group: ['input'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read the forms and answers of an AltiusForms instance, get their PDFs and files',
		defaults: {
			name: 'AltiusForms',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'altiusFormsApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Answer',
						value: 'answer',
					},
					{
						name: 'Form',
						value: 'form',
					},
					{
						name: 'Prefilled Link',
						value: 'prefill',
					},
				],
				default: 'answer',
			},
			...answerDescription,
			...formDescription,
			...prefillDescription,
		],
	};

	methods = {
		listSearch: {
			searchForms,
		},
		loadOptions: {
			getQuestions,
			getRepeatableSections,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let output: INodeExecutionData[];
				if (resource === 'answer') output = await executeAnswer.call(this, operation, i);
				else if (resource === 'form') output = await executeForm.call(this, operation, i);
				else if (resource === 'prefill') output = await executePrefill.call(this, operation, i);
				else {
					throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`, {
						itemIndex: i,
					});
				}
				returnData.push(...output);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError || error instanceof NodeOperationError) {
					if (error.context.itemIndex === undefined) error.context.itemIndex = i;
				}
				// Both hand back an error of their own class unchanged.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
