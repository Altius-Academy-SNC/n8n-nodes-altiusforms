import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/** Header set by the instance on every webhook call (formsbuilder/webhooks.py). */
export const SIGNATURE_HEADER = 'x-altiusforms-signature';
export const EVENT_HEADER = 'x-altiusforms-event';
export const DELIVERY_HEADER = 'x-altiusforms-delivery';
export const ATTEMPT_HEADER = 'x-altiusforms-attempt';

/** A call signed more than this many seconds away from now is refused (replay). */
export const DEFAULT_TOLERANCE_S = 300;

export type SignatureCheck =
	| { ok: true; timestamp: number }
	| { ok: false; reason: 'missing' | 'malformed' | 'expired' | 'mismatch' | 'no_secret' };

/** A new webhook secret: 32 random bytes, hex. */
export function newSecret(): string {
	return randomBytes(32).toString('hex');
}

/** `t=<unix>,v1=<hex>` → its parts; null when the header is not in that shape. */
export function parseSignatureHeader(
	header: string | string[] | undefined,
): { timestamp: number; signatures: string[] } | null {
	const value = Array.isArray(header) ? header[0] : header;
	if (typeof value !== 'string' || value.trim() === '') return null;
	let timestamp: number | null = null;
	const signatures: string[] = [];
	for (const part of value.split(',')) {
		const index = part.indexOf('=');
		if (index <= 0) continue;
		const key = part.slice(0, index).trim();
		const content = part.slice(index + 1).trim();
		if (key === 't' && /^\d{1,12}$/.test(content)) timestamp = Number(content);
		else if (key === 'v1' && /^[0-9a-f]{64}$/i.test(content))
			signatures.push(content.toLowerCase());
	}
	if (timestamp === null || signatures.length === 0) return null;
	return { timestamp, signatures };
}

/** HMAC_SHA256(secret, "<t>." + body), hex — as formsbuilder.webhooks.headers_for signs. */
export function computeSignature(secret: string, timestamp: number, rawBody: Buffer): string {
	return createHmac('sha256', Buffer.from(secret, 'utf8'))
		.update(Buffer.from(`${timestamp}.`, 'ascii'))
		.update(rawBody)
		.digest('hex');
}

/** The header the instance would send for this body (tests, examples). */
export function signatureHeader(secret: string, timestamp: number, rawBody: Buffer): string {
	return `t=${timestamp},v1=${computeSignature(secret, timestamp, rawBody)}`;
}

/**
 * Checks `X-AltiusForms-Signature` against the raw body: right secret, and
 * signed at most `toleranceS` seconds away from `nowS` (a call replayed later
 * is refused).
 */
export function verifySignature(
	rawBody: Buffer,
	header: string | string[] | undefined,
	secret: string,
	nowS: number,
	toleranceS: number = DEFAULT_TOLERANCE_S,
): SignatureCheck {
	if (!secret) return { ok: false, reason: 'no_secret' };
	if (header === undefined || header === '') return { ok: false, reason: 'missing' };
	const parsed = parseSignatureHeader(header);
	if (parsed === null) return { ok: false, reason: 'malformed' };
	if (Math.abs(nowS - parsed.timestamp) > toleranceS) return { ok: false, reason: 'expired' };
	const expected = Buffer.from(computeSignature(secret, parsed.timestamp, rawBody), 'hex');
	for (const candidate of parsed.signatures) {
		const given = Buffer.from(candidate, 'hex');
		if (given.length === expected.length && timingSafeEqual(given, expected)) {
			return { ok: true, timestamp: parsed.timestamp };
		}
	}
	return { ok: false, reason: 'mismatch' };
}
