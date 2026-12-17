import type { IBinaryKeyData, IDataObject, IBinaryData, INodeExecutionData } from 'n8n-workflow';
import { isObject } from './transport';

/**
 * How the files of an answer come out:
 * - `url`: their address only (read later with Answer → Get File);
 * - `base64`: their bytes in `content_base64`, as the webhook v2 sends them;
 * - `binary`: their bytes as n8n binary data (`file_0`, `file_1`…), for an
 *   e-mail attachment or an upload.
 */
export type FileContents = 'url' | 'base64' | 'binary';

/** What the instance is asked for. */
export function filesMode(contents: FileContents): 'url' | 'base64' {
	return contents === 'url' ? 'url' : 'base64';
}

const FILE_METADATA = ['id', 'field', 'name', 'content_type', 'size', 'sha256', 'url'];

function metadataOnly(file: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const key of FILE_METADATA) if (key in file) out[key] = file[key];
	if (file.content_base64 !== undefined) out.content_omitted = 'split';
	else if (file.content_omitted !== undefined) out.content_omitted = file.content_omitted;
	return out;
}

/** Whether a row of a repeatable section holds this file (its question's answer is the file id). */
export function rowHasFile(row: IDataObject, file: IDataObject): boolean {
	const field = file.field;
	if (typeof field !== 'string' || !(field in row)) return false;
	const id = String(file.id);
	const value = row[field];
	const values: unknown[] = Array.isArray(value)
		? value
		: typeof value === 'string'
			? value.split(',')
			: [value];
	return values.some((v) => v !== null && v !== undefined && String(v).trim() === id);
}

/**
 * One answer (webhook v2 body, or an item of Answer → Get Many) made into one
 * item per row of the repeatable section `repeatKey`:
 *
 *     { event, delivery_id, sent_at, form, submission,   ← as in the answer
 *       data:  the answer without that list,
 *       row:   the row, row_index: 0…, row_count: n,
 *       files: the files of that row (with their content),
 *       answer_files: the other files of the answer (address only) }
 *
 * An answer without rows still gives one item (row null): an answer is never
 * dropped.
 */
export function splitAnswer(payload: IDataObject, repeatKey: string): IDataObject[] {
	const data = isObject(payload.data) ? payload.data : {};
	const files = Array.isArray(payload.files) ? payload.files.filter(isObject) : [];
	const list = data[repeatKey];
	const rows = Array.isArray(list) ? list.filter(isObject) : [];

	const rest: IDataObject = {};
	for (const [key, value] of Object.entries(data)) if (key !== repeatKey) rest[key] = value;
	const base: IDataObject = {};
	for (const [key, value] of Object.entries(payload)) {
		if (key !== 'data' && key !== 'files') base[key] = value;
	}
	base.data = rest;

	const rowFiles = rows.map((row) => files.filter((file) => rowHasFile(row, file)));
	const used = new Set<IDataObject>(rowFiles.flat());
	const answerFiles = files.filter((file) => !used.has(file)).map(metadataOnly);

	if (rows.length === 0) {
		return [
			{ ...base, row: null, row_index: null, row_count: 0, files: [], answer_files: answerFiles },
		];
	}
	return rows.map((row, index) => ({
		...base,
		row,
		row_index: index,
		row_count: rows.length,
		files: rowFiles[index],
		answer_files: answerFiles,
	}));
}

/** The items of one answer: split or not. */
export function answerItems(payload: IDataObject, repeatKey: string): IDataObject[] {
	return repeatKey ? splitAnswer(payload, repeatKey) : [payload];
}

export type PrepareBinary = (
	data: Buffer,
	fileName: string,
	mimeType: string,
) => Promise<IBinaryData>;

/**
 * The files of an item that came with their bytes become binary data
 * (`file_0`, `file_1`…); each file then says where its bytes are
 * (`binary_property`) and no longer carries `content_base64`. A file sent by
 * address only (too large) keeps its `url`.
 */
export async function filesToBinary(
	item: IDataObject,
	prepare: PrepareBinary,
): Promise<INodeExecutionData> {
	const json: IDataObject = { ...item };
	const binary: IBinaryKeyData = {};
	if (Array.isArray(item.files)) {
		const files: IDataObject[] = [];
		let index = 0;
		for (const original of item.files) {
			if (!isObject(original)) continue;
			const file: IDataObject = { ...original };
			if (typeof file.content_base64 === 'string') {
				const key = `file_${index}`;
				index += 1;
				binary[key] = await prepare(
					Buffer.from(file.content_base64, 'base64'),
					typeof file.name === 'string' && file.name ? file.name : `file-${String(file.id)}`,
					typeof file.content_type === 'string' && file.content_type
						? file.content_type
						: 'application/octet-stream',
				);
				delete file.content_base64;
				file.binary_property = key;
			}
			files.push(file);
		}
		json.files = files;
	}
	return Object.keys(binary).length > 0 ? { json, binary } : { json };
}
