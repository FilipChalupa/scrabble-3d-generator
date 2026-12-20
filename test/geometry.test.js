import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { opentype } from '../src/deps.js'
import { layoutTile, buildTile, fillContours, multiPolygonArea, thinLength } from '../src/geometry.js'
import { placeTris, toSTL, to3MF } from '../src/export.js'
import { PRESETS, FONTS, parseTiles } from '../src/presets.js'

const fonts = Object.fromEntries(FONTS.map((f) => [f.id, opentype.parse(readFileSync(new URL(`../${f.url}`, import.meta.url)).buffer)]))

const PARAMS = {
	size: 19,
	thickness: 4,
	radius: 1.5,
	chamfer: 0.4,
	depth: 0.6,
	height: 0.6,
	letterSize: 0.45,
	letterMaxWidth: 0.58,
	letterOffsetX: 0,
	letterOffsetY: 0.03,
	valueSize: 0.19,
	valueMargin: 1.4,
	showValue: true,
	showZero: true,
	curveSegments: 4,
	edgeMargin: 0.5,
	markText: '',
	markSize: 0.3,
	markDepth: 0.4,
}

// Každá hrana musí být sdílena právě dvěma trojúhelníky v opačném směru
// a objem musí vyjít kladný (normály ven).
function analyze(tris) {
	const key = (i) => `${tris[i].toFixed(4)},${tris[i + 1].toFixed(4)},${tris[i + 2].toFixed(4)}`
	const edges = new Map()
	let volume = 0
	for (let i = 0; i < tris.length; i += 9) {
		const k = [key(i), key(i + 3), key(i + 6)]
		for (let e = 0; e < 3; e++) {
			const ek = `${k[e]}|${k[(e + 1) % 3]}`
			edges.set(ek, (edges.get(ek) || 0) + 1)
		}
		const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(i, i + 9)
		volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
	}
	let bad = 0
	for (const [ek, c] of edges) {
		const [a, b] = ek.split('|')
		if (c !== 1 || edges.get(`${b}|${a}`) !== 1) bad++
	}
	return { bad, volume }
}

function assertSolid(tris, label) {
	const { bad, volume } = analyze(Float32Array.from(tris))
	assert.equal(bad, 0, `${label}: ${bad} otevřených hran`)
	assert.ok(volume > 0, `${label}: objem ${volume}`)
	return volume
}

test('předvolby mají očekávaný počet kamenů', () => {
	const expected = { cs: 100, sk: 100, de: 102, pl: 100, en: 100 }
	for (const [id, n] of Object.entries(expected)) {
		const total = parseTiles(PRESETS[id].tiles).reduce((s, t) => s + t.count, 0)
		assert.equal(total, n, id)
	}
})

test('přibalené fonty obsahují všechna písmena předvoleb', () => {
	const chars = new Set(
		Object.values(PRESETS)
			.flatMap((p) => parseTiles(p.tiles))
			.flatMap((t) => [...t.letter])
			.filter((c) => c !== '_'),
	)
	for (const [id, font] of Object.entries(fonts)) {
		const missing = [...chars].filter((c) => !(font.charToGlyphIndex(c) > 0))
		assert.deepEqual(missing, [], id)
	}
})

test('všechny kameny všech předvoleb jsou uzavřená tělesa', () => {
	const letters = new Map()
	for (const p of Object.values(PRESETS)) for (const t of parseTiles(p.tiles)) letters.set(`${t.letter}|${t.value}`, t)
	for (const style of ['engraved', 'raised', 'inlay']) {
		const p = { ...PARAMS, style }
		for (const t of letters.values()) {
			const built = buildTile(layoutTile(fonts['dejavu-sans'], t.letter, t.value, p), p)
			const label = `${style} ${t.letter}`
			assertSolid(built.body.concat(built.accent), label)
			if (built.parts) {
				assertSolid(built.parts.body, `${label} (kámen)`)
				if (built.parts.letters.length) assertSolid(built.parts.letters, `${label} (písmena)`)
			}
		}
	}
})

test('ostatní fonty, značka na spodku a nula na žolíku', () => {
	for (const id of Object.keys(fonts)) {
		for (const style of ['engraved', 'raised', 'inlay']) {
			for (const markRotate of [false, true]) {
				const p = { ...PARAMS, style, markText: 'FC', markRotate }
				for (const [letter, value] of [
					['Ř', 4],
					['Q', 10],
					['_', 0],
					['W', 4],
					['Ů', 4],
				]) {
					const built = buildTile(layoutTile(fonts[id], letter, value, p), p)
					assertSolid(built.body.concat(built.accent), `${id} ${style}${markRotate ? ' 45°' : ''} ${letter}`)
				}
			}
		}
	}
})

test('zkosení horní hrany funguje i s ostrými a velkými rohy', () => {
	for (const style of ['engraved', 'raised', 'inlay']) {
		for (const [radius, chamfer] of [
			[0, 0.5],
			[0.3, 0.8],
			[1.5, 0],
			[4, 1.2],
		]) {
			const p = { ...PARAMS, style, radius, chamfer, markText: 'X' }
			const b = buildTile(layoutTile(fonts['dejavu-sans'], 'Ř', 4, p), p)
			assertSolid(b.body.concat(b.accent), `${style} r=${radius} c=${chamfer}`)
			if (b.parts) assertSolid(b.parts.body, `${style} r=${radius} c=${chamfer} (kámen)`)
		}
	}
})

test('zkosení spodní hrany: uzavřené těleso, menší spodní plocha a menší objem', () => {
	for (const style of ['engraved', 'raised', 'inlay']) {
		for (const [radius, bottomChamfer, markText] of [
			[1.5, 0.4, ''],
			[0, 0.3, 'FC'],
			[4, 1, '★'],
		]) {
			const p = { ...PARAMS, style, radius, bottomChamfer, markText }
			const b = buildTile(layoutTile(fonts['dejavu-sans'], 'Ř', 4, p), p)
			const label = `${style} r=${radius} cb=${bottomChamfer} ${markText}`
			assertSolid(b.body.concat(b.accent), label)
			if (b.parts) assertSolid(b.parts.body, `${label} (kámen)`)
			// Body na spodní ploše leží uvnitř o zkosení menšího čtverce.
			const tris = b.body
			for (let i = 0; i < tris.length; i += 3) {
				if (Math.abs(tris[i + 2]) < 1e-9) {
					assert.ok(Math.max(Math.abs(tris[i]), Math.abs(tris[i + 1])) <= PARAMS.size / 2 - bottomChamfer + 1e-6, label)
				}
			}
		}
	}
	const vol = (bottomChamfer) => {
		const p = { ...PARAMS, style: 'engraved', bottomChamfer }
		const b = buildTile(layoutTile(fonts['dejavu-sans'], 'A', 1, p), p)
		return analyze(Float32Array.from(b.body.concat(b.accent))).volume
	}
	// Zkosení 0,4 mm po obvodu ubere zhruba 4 · 19 · 0,4² / 2 ≈ 6 mm³.
	const diff = vol(0) - vol(0.4)
	assert.ok(diff > 4 && diff < 8, `rozdíl objemu ${diff}`)
})

test('vyrytý kámen má menší objem než plný a vystouplý větší', () => {
	const solid = 19 * 19 * 4
	const vol = (style) => {
		const p = { ...PARAMS, style, chamfer: 0 }
		const b = buildTile(layoutTile(fonts['dejavu-sans'], 'M', 3, p), p)
		return analyze(Float32Array.from(b.body.concat(b.accent))).volume
	}
	assert.ok(vol('engraved') < solid)
	assert.ok(vol('raised') > solid - 4) // zaoblené rohy ubírají ~2 mm³
})

test('překrývající se obrysy se sjednotí (nonzero)', () => {
	const sq = (x, y, s, ccw = true) => {
		const c = [
			[x, y],
			[x + s, y],
			[x + s, y + s],
			[x, y + s],
		]
		return ccw ? c : c.reverse()
	}
	// Dva překrývající se čtverce ve stejném směru = sjednocení.
	assert.equal(Math.round(multiPolygonArea(fillContours([sq(0, 0, 10), sq(5, 0, 10)]))), 150)
	// Čtverec s dírou opačného směru.
	assert.equal(Math.round(multiPolygonArea(fillContours([sq(0, 0, 10), sq(2, 2, 6, false)]))), 64)
	// Ostrůvek uvnitř díry se zachová.
	assert.equal(Math.round(multiPolygonArea(fillContours([sq(0, 0, 10), sq(2, 2, 6, false), sq(4, 4, 2)]))), 68)
})

test('otočení lícem dolů zachová uzavřenost i objem', () => {
	const p = { ...PARAMS, style: 'inlay' }
	const b = buildTile(layoutTile(fonts['dejavu-sans'], 'Ž', 4, p), p)
	const tris = Float32Array.from(b.body.concat(b.accent))
	const before = analyze(tris).volume
	const flipped = placeTris(tris, 10, 20, p.thickness)
	const after = assertSolid(flipped, 'flip')
	assert.ok(Math.abs(before - after) < 1e-3)
})

test('STL a 3MF mají správnou strukturu', async () => {
	const { unzipSync, strFromU8 } = await import('fflate')
	const p = { ...PARAMS, style: 'raised' }
	const b = buildTile(layoutTile(fonts['dejavu-sans'], 'A', 1, p), p)
	const body = Float32Array.from(b.parts.body)
	const stl = toSTL(body)
	assert.equal(stl.length, 84 + (body.length / 9) * 50)
	assert.equal(new DataView(stl.buffer).getUint32(80, true), body.length / 9)

	const letters = Float32Array.from(b.parts.letters)
	const zip = unzipSync(
		to3MF(
			[
				{
					name: 'A',
					parts: [
						{ name: 'Kámen', color: '#ffffff', tris: body },
						{ name: 'Písmena', color: '#000000', tris: letters },
					],
				},
				{ name: 'B', parts: [{ name: 'Kámen', color: '#ffffff', tris: body }] },
			],
			[
				{ tile: 0, x: 10, y: 10, flipHeight: null },
				{ tile: 0, x: 40, y: 10, flipHeight: null },
				{ tile: 1, x: 70, y: 10, flipHeight: 4 },
			],
		),
	)
	const model = strFromU8(zip['3D/3dmodel.model'])
	assert.ok(zip['[Content_Types].xml'] && zip['_rels/.rels'])
	// 3 sítě (A kámen, A písmena, B kámen) + 2 složené objekty
	assert.equal(model.match(/<object /g).length, 5)
	assert.equal(model.match(/<component /g).length, 3)
	assert.equal(model.match(/<item /g).length, 3)
	assert.match(model, /transform="-1 0 0 0 1 0 0 0 -1 70 10 4"/)
	assert.equal(model.match(/<base /g).length, 2)
	assert.match(model, /displaycolor="#000000FF"/)
})

test('thinLength najde úzké tahy a ignoruje silné tvary i ostré rohy', () => {
	const rect = (w, h) => [
		{
			outer: [
				[0, 0],
				[w, 0],
				[w, h],
				[0, h],
			],
			holes: [],
		},
	]
	assert.ok(Math.abs(thinLength(rect(10, 0.3), 0.42) - 20) < 0.6) // obě dlouhé strany
	assert.equal(thinLength(rect(10, 1), 0.42), 0)
	const wedge = [
		{
			outer: [
				[0, 0],
				[10, 0],
				[0, 6],
			],
			holes: [],
		},
	] // ostrý roh ~31°, nehlásí se (užší klíny se hlásí oprávněně)
	assert.ok(thinLength(wedge, 0.42) < 1)
	// mezera 0,3 mm mezi dvěma bloky v doplňku (díry v obdélníku)
	const gap = [
		{
			outer: [
				[0, 0],
				[20, 0],
				[20, 10],
				[0, 10],
			],
			holes: [
				[
					[2, 2],
					[2, 8],
					[9.85, 8],
					[9.85, 2],
				],
				[
					[10.15, 2],
					[10.15, 8],
					[18, 8],
					[18, 2],
				],
			],
		},
	]
	assert.ok(Math.abs(thinLength(gap, 0.42) - 12) < 0.6)
})

test('výchozí písmo nemá tenké tahy, patkové ano', () => {
	const p = { ...PARAMS, style: 'inlay', lineWidth: 0.42 }
	for (const [letter, value] of [
		['M', 2],
		['Ř', 4],
		['W', 4],
		['Q', 10],
	]) {
		const b = buildTile(layoutTile(fonts['dejavu-sans'], letter, value, p), p)
		assert.ok(b.thin.strokes <= 1 && b.thin.gaps <= 1, `${letter}: ${JSON.stringify(b.thin)}`)
	}
	const serif = buildTile(layoutTile(fonts['dejavu-serif'], 'A', 1, p), p)
	assert.ok(serif.thin.strokes > 1)
})
