'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
	computeSignature,
	newSecret,
	parseSignatureHeader,
	signatureHeader,
	verifySignature,
} = require('../dist/nodes/shared/signature.js');

// Made by the instance itself: formsbuilder.webhooks.headers_for (Python),
// run in the test image on the documented v2 body with non-ASCII text and a
// non-ASCII secret. If the instance changes how it signs, these break.
const VECTORS = require('./fixtures/signature-vectors.json');

test('accepts what the instance signs (vectors from formsbuilder.webhooks.headers_for)', () => {
	assert.ok(VECTORS.length >= 2);
	for (const v of VECTORS) {
		const body = Buffer.from(v.body_base64, 'base64');
		const header = v.headers['X-AltiusForms-Signature'];
		const result = verifySignature(body, header, v.secret, v.now);
		assert.deepEqual(result, { ok: true, timestamp: v.now }, v.secret);
		assert.equal(signatureHeader(v.secret, v.now, body), header);
	}
});

test('refuses a wrong secret, a changed body, another timestamp', () => {
	const v = VECTORS[0];
	const body = Buffer.from(v.body_base64, 'base64');
	const header = v.headers['X-AltiusForms-Signature'];
	assert.deepEqual(verifySignature(body, header, `${v.secret}x`, v.now), { ok: false, reason: 'mismatch' });
	const changed = Buffer.from(body);
	changed[changed.length - 2] ^= 1;
	assert.deepEqual(verifySignature(changed, header, v.secret, v.now), { ok: false, reason: 'mismatch' });
	// The signature covers "<t>.": the same v1 with another t is refused.
	const moved = header.replace(`t=${v.now}`, `t=${v.now + 1}`);
	assert.deepEqual(verifySignature(body, moved, v.secret, v.now), { ok: false, reason: 'mismatch' });
	// The legacy header (sha256=<HMAC of the body>) is not the one checked.
	assert.deepEqual(verifySignature(body, v.headers['X-Formsbuilder-Signature'], v.secret, v.now), {
		ok: false,
		reason: 'malformed',
	});
});

test('refuses a call signed more than 5 minutes away, both ways', () => {
	const v = VECTORS[1];
	const body = Buffer.from(v.body_base64, 'base64');
	const header = v.headers['X-AltiusForms-Signature'];
	assert.equal(verifySignature(body, header, v.secret, v.now + 300).ok, true);
	assert.equal(verifySignature(body, header, v.secret, v.now - 300).ok, true);
	assert.deepEqual(verifySignature(body, header, v.secret, v.now + 301), { ok: false, reason: 'expired' });
	assert.deepEqual(verifySignature(body, header, v.secret, v.now - 301), { ok: false, reason: 'expired' });
	assert.equal(verifySignature(body, header, v.secret, v.now + 3600, 7200).ok, true);
});

test('missing, malformed header or no secret', () => {
	const body = Buffer.from('{}');
	assert.deepEqual(verifySignature(body, undefined, 's', 1), { ok: false, reason: 'missing' });
	assert.deepEqual(verifySignature(body, '', 's', 1), { ok: false, reason: 'missing' });
	assert.deepEqual(verifySignature(body, 't=1', 's', 1), { ok: false, reason: 'malformed' });
	assert.deepEqual(verifySignature(body, 'v1=' + 'a'.repeat(64), 's', 1), { ok: false, reason: 'malformed' });
	assert.deepEqual(verifySignature(body, 't=abc,v1=' + 'a'.repeat(64), 's', 1), { ok: false, reason: 'malformed' });
	assert.deepEqual(verifySignature(body, 't=1,v1=zz', 's', 1), { ok: false, reason: 'malformed' });
	// Without a secret nothing is accepted, not even a call signed with an empty one.
	const unsigned = signatureHeader('', 1, body);
	assert.deepEqual(verifySignature(body, unsigned, '', 1), { ok: false, reason: 'no_secret' });
});

test('several v1 signatures (secret rotation): one right one is enough; array header', () => {
	const body = Buffer.from('{"a":1}');
	const good = computeSignature('new', 100, body);
	const header = `t=100,v1=${'0'.repeat(64)},v1=${good}`;
	assert.equal(verifySignature(body, header, 'new', 100).ok, true);
	assert.equal(verifySignature(body, [header], 'new', 100).ok, true);
	assert.deepEqual(parseSignatureHeader(` t=100 , v1=${good.toUpperCase()} `), {
		timestamp: 100,
		signatures: [good],
	});
});

test('newSecret: 32 random bytes in hex', () => {
	const a = newSecret();
	const b = newSecret();
	assert.match(a, /^[0-9a-f]{64}$/);
	assert.notEqual(a, b);
});
