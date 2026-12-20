// Síť stojánku na kameny: profil vytažený do délky, volitelně s vyrytým jménem
// na šikmé přední ploše (čte ho hráč, který za stojánkem sedí).

import { textContours, capHeight, bounds, regions, cap, walls } from './geometry.js'
import { END, NAME_MARGIN } from './rack-shape.js'

export { rackShape } from './rack-shape.js'

// Obrysy jména v souřadnicích přední plochy: a podél stojánku, b po svahu nahoru.
// Verzálky se centrují na střed plochy; dlouhé jméno se zmenší na šířku stojánku
// a diakritika či dotahy se vejdou posunem, případně dalším zmenšením.
export function layoutName(font, name, shape, p) {
	const text = (name || '').trim()
	if (!text) return []
	const face = shape.front.width
	const capTarget = Math.min(0.55 * face, 9)
	const c = textContours(font, text, capTarget / capHeight(font), p.curveSegments)
	if (!c.length) return []
	const bb = bounds(c)
	const maxW = shape.length - 2 * END - 2
	const maxH = face - 2 * NAME_MARGIN - 0.2
	const k = Math.min(1, maxW / (bb.maxX - bb.minX), maxH / (bb.maxY - bb.minY))
	const cx = ((bb.minX + bb.maxX) / 2) * k
	let dy = face / 2 - (capTarget * k) / 2
	const lo = bb.minY * k + dy
	const hi = bb.maxY * k + dy
	if (lo < NAME_MARGIN + 0.1) dy += NAME_MARGIN + 0.1 - lo
	else if (hi > face - NAME_MARGIN - 0.1) dy -= hi - (face - NAME_MARGIN - 0.1)
	return c.map((ring) => ring.map(([x, y]) => [x * k - cx, y * k + dy]))
}

// Síť stojánku. nameContours z layoutName (prázdné pole = bez jména).
// Vrací { body, accent } – dohromady jedna uzavřená síť; accent jsou stěny a dno
// vyrytého jména (v náhledu barvou písmen).
export function buildRack(shape, nameContours, p) {
	const out = []
	const { profile, length, front } = shape
	const x0 = -length / 2
	const x1 = length / 2

	// Čela: profil v rovině (y, z); cap() vrací (y, z, x), přeskládáme na (x, y, z).
	const ends = []
	cap(ends, [{ outer: profile, holes: [] }], x1, true)
	cap(ends, [{ outer: profile, holes: [] }], x0, false)
	for (let i = 0; i < ends.length; i += 3) out.push(ends[i + 2], ends[i], ends[i + 1])

	// Pláště podél hran profilu (kromě přední plochy).
	profile.forEach((a, i) => {
		if (i === shape.frontIndex) return
		const b = profile[(i + 1) % profile.length]
		out.push(x0, a[0], a[1], x0, b[0], b[1], x1, b[0], b[1])
		out.push(x0, a[0], a[1], x1, b[0], b[1], x1, a[0], a[1])
	})

	// Přední plocha v místních souřadnicích (a, b, c): c míří ven z plochy.
	const w = front.width
	const rect = [
		[x0, 0],
		[x1, 0],
		[x1, w],
		[x0, w],
	]
	const clip = [
		[x0 + END, NAME_MARGIN],
		[x1 - END, NAME_MARGIN],
		[x1 - END, w - NAME_MARGIN],
		[x0 + END, w - NAME_MARGIN],
	]
	const d = Math.min(p.nameDepth, 2)
	const face = []
	const name = []
	if (nameContours.length && d > 0) {
		const { letters, rest } = regions(rect, { letter: nameContours, value: [] }, clip)
		cap(face, rest, 0, true)
		rest.forEach((r, i) => {
			if (i > 0) walls(name, r.outer, -d, 0)
			for (const h of r.holes) walls(name, h, -d, 0)
		})
		cap(name, letters, -d, true)
	} else {
		cap(face, [{ outer: rect, holes: [] }], 0, true)
	}
	const [ty, tz] = front.from
	const [py, pz] = front.to
	const cs = Math.cos(shape.slope)
	const sn = Math.sin(shape.slope)
	const place = (local, target) => {
		for (let i = 0; i < local.length; i += 3) {
			const a = local[i]
			const b = local[i + 1]
			const c = local[i + 2]
			// Rohy plochy přesně na bodech profilu, aby se hrany sítě potkaly.
			if (c === 0 && b === 0) target.push(a, ty, tz)
			else if (c === 0 && b === w) target.push(a, py, pz)
			else target.push(a, ty + b * cs - c * sn, tz + b * sn + c * cs)
		}
	}
	place(face, out)
	const accent = []
	place(name, accent)
	return { body: out, accent }
}
