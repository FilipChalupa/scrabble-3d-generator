import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { opentype } from '../src/deps.js'
import { bounds, signedArea } from '../src/geometry.js'
import { rackShape, layoutName, buildRack } from '../src/rack.js'
import { tilePoses, rackPlates, END_WALL, NAME_MARGIN } from '../src/rack-shape.js'
import { FONTS } from '../src/presets.js'
import { FIELDS, defaults, racks, rackParams, BED_MARGIN } from '../src/settings.js'

const fonts = Object.fromEntries(FONTS.map((f) => [f.id, opentype.parse(readFileSync(new URL(`../${f.url}`, import.meta.url)).buffer)]))

const PARAMS = { size: 20, thickness: 4, bottomChamfer: 0.4, tiles: 7, extra: 0.7, nameDepth: 0.6, curveSegments: 4 }

// Každá hrana sdílená právě dvěma trojúhelníky v opačném směru, objem kladný.
function assertSolid(tris, label) {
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
	assert.equal(bad, 0, `${label}: ${bad} otevřených hran`)
	assert.ok(volume > 0, `${label}: objem ${volume}`)
	return volume
}

const NAMES = ['', 'Filip', 'Šárka', 'Babička Jiřina', 'ÁÉÍ gjpqy', 'Maximilián Ferdinand z Lichtenštejna', 'O']

test('stojánky jsou uzavřená tělesa pro všechna jména a fonty', () => {
	const shape = rackShape(PARAMS)
	for (const [id, font] of Object.entries(fonts)) {
		for (const name of NAMES) {
			const built = buildRack(shape, layoutName(font, name, shape, PARAMS), PARAMS)
			const volume = assertSolid(Float32Array.from(built.body.concat(built.accent)), `${id} „${name}“`)
			assert.equal(built.accent.length > 0, name !== '', `${id} „${name}“: vyryté jméno`)
			assert.ok(volume > 15000 && volume < 25000, `${id} „${name}“: objem ${volume}`)
		}
	}
})

test('jméno se vejde na přední plochu i s diakritikou a dotahy', () => {
	const shape = rackShape(PARAMS)
	for (const name of NAMES.filter(Boolean)) {
		const b = bounds(layoutName(fonts['dejavu-sans'], name, shape, PARAMS))
		assert.ok(b.minY >= NAME_MARGIN && b.maxY <= shape.front.width - NAME_MARGIN, `${name}: svisle ${b.minY}–${b.maxY}`)
		assert.ok(-b.minX <= shape.length / 2 - 4 && b.maxX <= shape.length / 2 - 4, `${name}: vodorovně ${b.minX}–${b.maxX}`)
		assert.ok(Math.abs(b.minX + b.maxX) < 1e-6, `${name}: vycentrované`)
	}
})

test('profil je jednoduchý mnohoúhelník a výchozí stojánek se vejde na A1 mini', () => {
	const shape = rackShape(rackParams(defaults()))
	assert.ok(signedArea(shape.profile) > 0)
	assert.ok(shape.length <= 180 - 2 * BED_MARGIN, `délka ${shape.length}`)
	const ys = shape.profile.map(([y]) => y)
	assert.ok(Math.abs(Math.min(...ys) + Math.max(...ys)) < 1e-9, 'vycentrovaný v y')
	// Spodní plocha je o zkosení užší než stojánek.
	const bottom = shape.profile.filter(([, z]) => z === 0).map(([y]) => y)
	assert.ok(Math.abs(Math.max(...bottom) - Math.min(...bottom) - (shape.depth - 0.8)) < 1e-9, 'zkosení dole')
	assert.ok(shape.profile.every(([, z]) => z >= 0))
})

test('kameny stojí v drážce spodní hranou v jejím rohu', () => {
	const shape = rackShape(PARAMS)
	const poses = tilePoses(shape, PARAMS)
	assert.equal(poses.length, PARAMS.tiles)
	const { y, z, rx } = poses[0]
	// Spodní hrana zadní strany kamene (místně y = −size/2, z = 0) po natočení kolem osy x.
	const by = y + (-PARAMS.size / 2) * Math.cos(rx)
	const bz = z + (-PARAMS.size / 2) * Math.sin(rx)
	assert.ok(Math.hypot(by - shape.corner[0], bz - shape.corner[1]) < 1e-9)
	// Mezi kameny je mezera a krajní nepřesahují stojánek.
	assert.ok(poses[1].x - poses[0].x > PARAMS.size)
	assert.ok(poses.at(-1).x + PARAMS.size / 2 < shape.length / 2)
})

test('na stojánek se vejde zadaný počet kamenů, ale ne o jeden víc', () => {
	const { min, max } = FIELDS.find((f) => f.id === 'rackExtra')
	for (const size of [15, 20, 30]) {
		for (const tiles of [1, 7, 12]) {
			for (const rackExtra of [min, 70, max]) {
				const p = rackParams({ ...defaults(), size, rackTiles: tiles, rackExtra })
				const shape = rackShape(p)
				const label = `${tiles} × ${size} mm, ${rackExtra} %`
				const inner = shape.length - 2 * END_WALL
				assert.ok(inner >= tiles * size + 1, `${label}: vejdou se`)
				assert.ok(inner <= (tiles + 1) * size - 1, `${label}: další už ne`)
				const xs = tilePoses(shape, p).map((t) => t.x)
				assert.ok(xs[0] - size / 2 > -inner / 2 && xs.at(-1) + size / 2 < inner / 2, `${label}: náhled mezi stěnami`)
			}
		}
	}
})

test('stojánek na každé jméno a jeden bez jména', () => {
	const s = defaults()
	assert.deepEqual(racks(s), [''])
	s.rackNames = ' Jana, Petr ;Babi,, '
	assert.deepEqual(racks(s), ['Jana', 'Petr', 'Babi', ''])
})

test('rozmístění stojánků na podložky', () => {
	const shape = rackShape(PARAMS)
	const plates = rackPlates(7, shape, { x: 180, y: 180 }, BED_MARGIN, 3)
	const perPlate = Math.floor((180 - 2 * BED_MARGIN + 3) / (shape.depth + 3))
	assert.equal(plates[0].length, perPlate)
	assert.deepEqual(
		plates.flat().map((p) => p.index),
		[0, 1, 2, 3, 4, 5, 6],
	)
	for (const plate of plates) {
		const ys = plate.map((p) => p.y)
		assert.ok(Math.max(...ys) + shape.depth / 2 <= 90 - BED_MARGIN + 1e-9)
	}
})

// Je bod uvnitř uzavřené sítě? Paprsek mírně šikmo nahoru, počítají se průsečíky.
function inside(tris, [px, py, pz]) {
	const d = [0.0123, 0.0071, 1]
	let hits = 0
	for (let i = 0; i < tris.length; i += 9) {
		const a = tris.slice(i, i + 3)
		const e1 = [tris[i + 3] - a[0], tris[i + 4] - a[1], tris[i + 5] - a[2]]
		const e2 = [tris[i + 6] - a[0], tris[i + 7] - a[1], tris[i + 8] - a[2]]
		const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]]
		const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]
		if (Math.abs(det) < 1e-12) continue
		const s = [px - a[0], py - a[1], pz - a[2]]
		const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det
		if (u < 0 || u > 1) continue
		const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]]
		const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det
		if (v < 0 || u + v > 1) continue
		if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det > 0) hits++
	}
	return hits % 2 === 1
}

test('čelní stěny uzavírají drážku na obou koncích', () => {
	const shape = rackShape(PARAMS)
	const tris = buildRack(shape, [], PARAMS).body
	// Bod v drážce kousek nad jejím rohem.
	const [cy, cz] = shape.corner
	const p = [cy - 1, cz + 1.5]
	assert.ok(!inside(tris, [0, ...p]), 'uprostřed je drážka volná')
	assert.ok(inside(tris, [-shape.length / 2 + 1, ...p]), 'levá stěna')
	assert.ok(inside(tris, [shape.length / 2 - 1, ...p]), 'pravá stěna')
	assert.ok(!inside(tris, [-shape.length / 2 + 3, ...p]), 'za levou stěnou už drážka')
})
