import assert from "node:assert/strict";
import { test } from "node:test";
import { presign } from "./shared/r2Sign.ts";

// AWS's own worked example for a presigned GET (S3 docs, "Authenticating
// Requests: Using Query Parameters").
test("presign matches AWS's documented example", async () => {
	const url = await presign(
		{
			accessKeyId: "AKIAIOSFODNN7EXAMPLE",
			secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
			region: "us-east-1",
		},
		"GET",
		"https://examplebucket.s3.amazonaws.com/test.txt",
		86400,
		{ now: new Date("2013-05-24T00:00:00Z") },
	);
	assert.equal(
		new URL(url).searchParams.get("X-Amz-Signature"),
		"aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
	);
});

test("presign signs extra headers", async () => {
	const url = new URL(
		await presign({ accessKeyId: "a", secretAccessKey: "b" }, "PUT", "https://x.example/bucket/a b.gz", 60, {
			headers: { "content-length": "12" },
		}),
	);
	assert.equal(url.pathname, "/bucket/a%20b.gz");
	assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;host");
});
