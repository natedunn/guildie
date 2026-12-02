// Presigned URLs for R2's S3 API (AWS Signature Version 4, query-string
// auth). Convex hands these to the Windows app so UI backups go straight
// between the app and the private `guildie-backups` bucket. Plain Web Crypto,
// no Convex imports: `node --test` runs it (r2Sign.test.ts).

export type R2Credentials = { accessKeyId: string; secretAccessKey: string; region?: string };

const encoder = new TextEncoder();

function hex(buffer: ArrayBuffer) {
	return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string) {
	return hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string) {
	const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return await crypto.subtle.sign("HMAC", k, encoder.encode(text));
}

/** RFC 3986 encoding, as SigV4 wants it (encodeURIComponent leaves !'()* alone). */
function uriEncode(s: string) {
	return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * A presigned URL for `method` on `url` (https://<endpoint>/<bucket>/<key>),
 * valid for `expiresSeconds`. `headers`: extra headers the request must send
 * exactly (lowercase names), e.g. content-length to pin an upload's size.
 */
export async function presign(
	creds: R2Credentials,
	method: "GET" | "PUT" | "HEAD" | "DELETE",
	url: string,
	expiresSeconds: number,
	options: { headers?: Record<string, string>; now?: Date } = {},
) {
	const target = new URL(url);
	const region = creds.region ?? "auto";
	const amzDate = (options.now ?? new Date())
		.toISOString()
		.replace(/[-:]/g, "")
		.replace(/\.\d{3}/, "");
	const day = amzDate.slice(0, 8);
	const scope = `${day}/${region}/s3/aws4_request`;
	const headers: Record<string, string> = { host: target.host, ...options.headers };
	const names = Object.keys(headers).sort();
	const params: [string, string][] = [
		["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
		["X-Amz-Credential", `${creds.accessKeyId}/${scope}`],
		["X-Amz-Date", amzDate],
		["X-Amz-Expires", String(expiresSeconds)],
		["X-Amz-SignedHeaders", names.join(";")],
	];
	const query = params
		.map(([k, v]) => [uriEncode(k), uriEncode(v)])
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([k, v]) => `${k}=${v}`)
		.join("&");
	const path = target.pathname
		.split("/")
		.map((segment) => uriEncode(decodeURIComponent(segment)))
		.join("/");
	const canonical = [
		method,
		path,
		query,
		names.map((n) => `${n}:${headers[n].trim()}\n`).join(""),
		names.join(";"),
		"UNSIGNED-PAYLOAD",
	].join("\n");
	const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonical)].join("\n");
	let key: ArrayBuffer = await hmac(encoder.encode(`AWS4${creds.secretAccessKey}`), day);
	for (const part of [region, "s3", "aws4_request"]) key = await hmac(key, part);
	const signature = hex(await hmac(key, toSign));
	return `${target.origin}${path}?${query}&X-Amz-Signature=${signature}`;
}
