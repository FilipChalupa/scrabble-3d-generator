import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { opentype } from '../src/deps.js'
import { bounds, signedArea } from '../src/geometry.js'
import { rackShape, layoutName, buildRack } from '../src/rack.js'
import { tilePoses, rackPlates, NAME_MARGIN } from '../src/rack-shape.js'
import { FONTS } from '../src/presets.js'
import { defaults, racks, rackParams, BED_MARGIN } from '../src/settings.js'

const fonts = Object.fromEntries(FONTS.map((f) => [f.id, opentype.parse(readFileSync(new URL(`../${f.url}`, import.meta.url)).buffer)]))

const PARAMS = { size: 20, thickness: 4, tiles: 7, extra: 0.7, nameDepth: 0.6, curveSegments: 4 }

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
	assert.ok(Math.abs(shape.profile[0][0] + shape.profile[1][0]) < 1e-9, 'vycentrovaný v y')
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

test('počet stojánků a jména', () => {
	const s = defaults()
	assert.deepEqual(racks(s), ['', '', '', ''])
	s.rackNames = ' Jana, Petr ;Babi,, '
	assert.deepEqual(racks(s), ['Jana', 'Petr', 'Babi', ''])
	s.rackCount = 2
	assert.deepEqual(racks(s), ['Jana', 'Petr', 'Babi'])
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
