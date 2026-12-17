import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
	INodePropertyOptions,
} from 'n8n-workflow';
import { apiJson, isObject, segment } from './transport';

function text(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** Published forms the key may read (internal ones too when the key allows it). */
export async function searchForms(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const forms = await apiJson.call(this, 'GET', '/forms/', { qs: { include: 'internal' } });
	const needle = (filter ?? '').trim().toLowerCase();
	const results: INodeListSearchItems[] = [];
	for (const form of Array.isArray(forms) ? forms : []) {
		if (!isObject(form) || !form.public_token) continue;
		const title = text(form.title) || text(form.name) || String(form.public_token);
		if (needle && !`${title} ${text(form.name)}`.toLowerCase().includes(needle)) continue;
		results.push({
			name: title,
			value: String(form.public_token),
			url: text(form.public_url) || undefined,
		});
	}
	results.sort((a, b) => a.name.localeCompare(b.name));
	return { results };
}

async function formSchema(this: ILoadOptionsFunctions): Promise<IDataObject> {
	const token = this.getCurrentNodeParameter('form', { extractValue: true });
	if (typeof token !== 'string' || token.trim() === '') return {};
	const form = await apiJson.call(this, 'GET', `/forms/${segment(token)}/`);
	return isObject(form) ? form : {};
}

/** Repeatable sections of the chosen form: their key is the list in `data`. */
export async function getRepeatableSections(
	this: ILoadOptionsFunctions,
): Promise<INodePropertyOptions[]> {
	const form = await formSchema.call(this);
	const out: INodePropertyOptions[] = [];
	for (const section of Array.isArray(form.sections) ? form.sections : []) {
		if (!isObject(section) || !section.repeatable || !isObject(section.repeat)) continue;
		const key = text(section.repeat.key);
		if (!key) continue;
		out.push({
			name: `${text(section.label) || text(section.name) || key} (${key})`,
			value: key,
		});
	}
	return out;
}

/** Questions of the chosen form that a prefilled link can fill (not in a list, not a file). */
export async function getQuestions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const form = await formSchema.call(this);
	const out: INodePropertyOptions[] = [];
	for (const field of Array.isArray(form.fields) ? form.fields : []) {
		if (!isObject(field) || field.repeatable || field.file) continue;
		const name = text(field.name);
		if (!name) continue;
		out.push({
			name: `${text(field.label) || name} (${name})`,
			value: name,
			description: text(field.type),
		});
	}
	return out;
}
