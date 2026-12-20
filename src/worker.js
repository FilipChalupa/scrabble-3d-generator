// Web Worker: stavba kamenů a export běží mimo hlavní vlákno, aby stránka nezamrzala.
// Zprávy: { id, type, payload } → { id, result } | { id, error } | { id, progress }

import { opentype } from './deps.js'
import { layoutTile, buildTile } from './geometry.js'
import { rackShape, layoutName, buildRack } from './rack.js'
import { placeTris, concatTris, toSTL, to3MF, zip } from './export.js'

let font = null
let fontKey = ''
let fontTicket = 0
let cache = new Map()
let cacheKey = ''

function missingChars(text) {
	return [...text].filter((ch) => ch.trim() && !(font.charToGlyphIndex(ch) > 0))
}

function getTile(params, letter, value) {
	const key = JSON.stringify(params) + fontKey
	if (key !== cacheKey) {
		cache = new Map()
		cacheKey = key
	}
	const k = `${letter}|${value}`
	let t = cache.get(k)
	if (!t) {
		const layout = layoutTile(font, letter, value, params)
		const built = buildTile(layout, params)
		const f = (a) => Float32Array.from(a)
		t = {
			height: built.height,
			overflow: layout.overflow,
			thin: built.thin,
			missing: missingChars(
				(letter === '_' ? '' : letter) +
					(params.showValue && (value > 0 || params.showZero) ? String(value) : '') +
					(params.markText || ''),
			),
			body: f(built.body),
			accent: f(built.accent),
			parts: built.parts && { body: f(built.parts.body), letters: f(built.parts.letters) },
		}
		t.single = concatTris([t.body, t.accent])
		// Zapuštěná písmena v náhledu vyplňují prohlubně, jako po vícebarevném tisku.
		t.preview = params.style === 'inlay' ? { body: t.parts.body, accent: t.parts.letters } : { body: t.body, accent: t.accent }
		cache.set(k, t)
	}
	return t
}

let rackCache = new Map()
let rackCacheKey = ''

function getRack(params, name) {
	const key = JSON.stringify(params) + fontKey
	if (key !== rackCacheKey) {
		rackCache = new Map()
		rackCacheKey = key
	}
	let r = rackCache.get(name)
	if (!r) {
		const shape = rackShape(params)
		const built = buildRack(shape, layoutName(font, name, shape, params), params)
		r = {
			body: Float32Array.from(built.body),
			accent: Float32Array.from(built.accent),
			missing: missingChars(name),
		}
		r.single = concatTris([r.body, r.accent])
		rackCache.set(name, r)
	}
	return r
}

// Soubory pro skupinu kamenů rozmístěných na pozicích x, y (střed podložky = 0, 0).
function filesFor(prefix, placed, o) {
	const style = o.params.style
	const tileOf = (p) => getTile(o.params, p.letter, p.value)
	const gather = (pick) => concatTris(placed.map((p) => placeTris(pick(tileOf(p)), p.x, p.y, o.flip)))
	const files = {}

	// 3MF: každý druh kamene jednou, na podložce jako instance.
	const kinds = new Map()
	for (const p of placed) {
		const k = `${p.letter}|${p.value}`
		if (!kinds.has(k)) kinds.set(k, { index: kinds.size, letter: p.letter, value: p.value })
	}
	const tiles = [...kinds.values()].map(({ letter, value }) => {
		const t = getTile(o.params, letter, value)
		const name = letter === '_' ? `${o.labels.blank} (${value})` : `${letter} (${value})`
		const parts =
			style === 'engraved'
				? [{ name: o.labels.body, color: o.colors.body, tris: t.single }]
				: [
						{ name: o.labels.body, color: o.colors.body, tris: t.parts.body },
						{ name: o.labels.letters, color: o.colors.letters, tris: t.parts.letters },
					]
		return { name, parts }
	})
	const items = placed.map((p) => ({
		tile: kinds.get(`${p.letter}|${p.value}`).index,
		x: p.x + o.bed.x / 2,
		y: p.y + o.bed.y / 2,
		flipHeight: o.flip,
	}))

	if (style !== 'inlay')
		files[`${prefix}.stl`] = toSTL(
			gather((t) => t.single),
			prefix,
		)
	files[`${prefix}.3mf`] = to3MF(tiles, items, prefix)
	if (style !== 'engraved') {
		files[`${prefix}-${o.labels.bodyFile}.stl`] = toSTL(
			gather((t) => t.parts.body),
			prefix,
		)
		files[`${prefix}-${o.labels.lettersFile}.stl`] = toSTL(
			gather((t) => t.parts.letters),
			prefix,
		)
	}
	return files
}

const handlers = {
	// Novější požadavek na font má přednost, i když se starší dostahuje později.
	async font({ url, buffer, key }) {
		const ticket = ++fontTicket
		const buf = buffer ?? (await (await fetch(url)).arrayBuffer())
		if (ticket !== fontTicket) return { stale: true }
		font = opentype.parse(buf)
		fontKey = key
		return { name: font.names.fullName?.en || font.names.fontFamily?.en || '' }
	},

	// Vrací náhledové sítě (kopie, aby se daly předat bez kopírování zpět).
	tiles({ params, items }) {
		return items.map(({ letter, value }) => {
			const t = getTile(params, letter, value)
			return {
				letter,
				value,
				height: t.height,
				overflow: t.overflow,
				thin: t.thin,
				missing: t.missing,
				body: t.preview.body.slice(),
				accent: t.preview.accent.slice(),
			}
		})
	},

	rack({ params, name }) {
		const r = getRack(params, name)
		return { name, missing: r.missing, body: r.body.slice(), accent: r.accent.slice() }
	},

	// groups: [{ prefix, placed: [{ name, x, y }] }]
	exportRacks({ groups, params, color, bed, labels, readme, zipName }, progress) {
		const files = {}
		groups.forEach((g, i) => {
			if (groups.length > 1) progress(labels.progressPlate.replace('{i}', i + 1).replace('{n}', groups.length))
			const kinds = [...new Set(g.placed.map((p) => p.name))]
			const objects = kinds.map((name) => ({
				name: name || labels.noName,
				parts: [{ name: labels.rack, color, tris: getRack(params, name).single }],
			}))
			const items = g.placed.map((p) => ({ tile: kinds.indexOf(p.name), x: p.x + bed.x / 2, y: p.y + bed.y / 2, flipHeight: null }))
			files[`${g.prefix}.stl`] = toSTL(concatTris(g.placed.map((p) => placeTris(getRack(params, p.name).single, p.x, p.y))), g.prefix)
			files[`${g.prefix}.3mf`] = to3MF(objects, items, g.prefix)
		})
		if (readme) files['README.txt'] = new TextEncoder().encode(readme)
		progress(labels.zipping)
		return { name: zipName, data: zip(files) }
	},

	// groups: [{ prefix, placed: [{ letter, value, x, y }] }]
	export({ groups, params, flip, colors, bed, labels, readme, zipName }, progress) {
		const files = {}
		groups.forEach((g, i) => {
			if (groups.length > 1) progress(labels.progressPlate.replace('{i}', i + 1).replace('{n}', groups.length))
			Object.assign(files, filesFor(g.prefix, g.placed, { params, flip, colors, bed, labels }))
		})
		const names = Object.keys(files)
		if (!readme && names.length === 1) return { name: names[0], data: files[names[0]] }
		if (readme) files['README.txt'] = new TextEncoder().encode(readme)
		progress(labels.zipping)
		return { name: zipName, data: zip(files) }
	},
}

function transferables(result) {
	if (Array.isArray(result)) return result.flatMap((r) => [r.body.buffer, r.accent.buffer])
	if (result?.body) return [result.body.buffer, result.accent.buffer]
	if (result?.data) return [result.data.buffer]
	return []
}

self.onmessage = async ({ data: { id, type, payload } }) => {
	try {
		const progress = (text) => self.postMessage({ id, progress: text })
		const result = await handlers[type](payload, progress)
		self.postMessage({ id, result }, transferables(result))
	} catch (err) {
		self.postMessage({ id, error: err?.message || String(err) })
	}
}
