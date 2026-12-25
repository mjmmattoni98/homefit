import { generateKeyPairSync, sign as signBytes } from 'node:crypto';

const TYPE_URL = 'type.googleapis.com/google.crypto.tink.EcdsaPublicKey';

export function toBase64(value: Uint8Array): string {
	return Buffer.from(value).toString('base64');
}

function encodeVarint(value: number): number[] {
	const bytes: number[] = [];
	let remaining = value;
	do {
		const next = remaining & 0x7f;
		remaining = Math.floor(remaining / 128);
		bytes.push(remaining === 0 ? next : next | 0x80);
	} while (remaining !== 0);
	return bytes;
}

export function protobufBytesField(field: number, value: Uint8Array): number[] {
	return [...encodeVarint((field << 3) | 2), ...encodeVarint(value.byteLength), ...value];
}

/** A Tink-format P-256 keyset like Google's, with a matching signer for webhook bodies. */
export function signatureFixture(keyId = 0x0102_0304) {
	const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const jwk = publicKey.export({ format: 'jwk' });
	const coordinate = (value: string) => Uint8Array.from([0, ...Buffer.from(value, 'base64url')]);
	const publicKeyProto = Uint8Array.from([
		...protobufBytesField(3, coordinate(jwk.x!)),
		...protobufBytesField(4, coordinate(jwk.y!))
	]);
	const keyset = {
		primaryKeyId: keyId,
		key: [
			{
				keyData: {
					typeUrl: TYPE_URL,
					value: toBase64(publicKeyProto),
					keyMaterialType: 'ASYMMETRIC_PUBLIC'
				},
				status: 'ENABLED',
				keyId,
				outputPrefixType: 'TINK'
			}
		]
	};

	function sign(rawBody: string): string {
		const prefix = Buffer.alloc(5);
		prefix[0] = 1;
		prefix.writeUInt32BE(keyId, 1);
		const der = signBytes('sha256', Buffer.from(rawBody), { key: privateKey, dsaEncoding: 'der' });
		return toBase64(Buffer.concat([prefix, der]));
	}

	return { keyset, sign };
}
