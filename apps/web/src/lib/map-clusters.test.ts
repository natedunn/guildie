import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterSpots, fanOffsets } from "./map-clusters.ts";

type P = { slug: string; x: number; y: number };
const at = (p: P) => p;
const slug = (p: P) => p.slug;

test("dots that would overlap share a marker; apart ones don't", () => {
	const size = { width: 1000, height: 500 };
	const people: P[] = [
		{ slug: "a", x: 0.5, y: 0.5 },
		{ slug: "b", x: 0.51, y: 0.5 }, // 10px away
		{ slug: "c", x: 0.5, y: 0.53 }, // 15px away
		{ slug: "d", x: 0.6, y: 0.5 }, // 100px away
	];
	const clusters = clusterSpots(people, at, slug, size);
	assert.deepEqual(
		clusters.map((c) => c.members.map(slug)),
		[["a", "b", "c"], ["d"]],
	);
	assert.equal(clusters[0]?.x, 0.5, "anchored on the first member");
	assert.equal(clusters[0]?.id, "a b c");
	assert.equal(clusterSpots([...people].reverse(), at, slug, size).find((c) => c.members.length === 3)?.id, "a b c");
});

test("closer on a smaller map; nothing groups before the map is measured", () => {
	const people: P[] = [
		{ slug: "a", x: 0.5, y: 0.5 },
		{ slug: "b", x: 0.53, y: 0.5 },
	];
	assert.equal(clusterSpots(people, at, slug, { width: 1000, height: 500 }).length, 2, "30px apart");
	assert.equal(clusterSpots(people, at, slug, { width: 400, height: 200 }).length, 1, "12px apart");
	assert.equal(clusterSpots(people, at, slug, null).length, 2);
});

test("a fanned-out crowd: one spot each, around the center, starting at the top", () => {
	const two = fanOffsets(2);
	assert.equal(two.length, 2);
	assert.ok(two[0] && two[0].x === 0 && two[0].y < 0, "first at the top");
	assert.ok(two[1] && two[1].y > 0, "second at the bottom");
	const many = fanOffsets(12);
	const gaps = many.map((p, i) => {
		const next = many[(i + 1) % many.length] ?? p;
		return Math.hypot(p.x - next.x, p.y - next.y);
	});
	assert.ok(Math.min(...gaps) >= 26, "neighbours don't overlap");
});
