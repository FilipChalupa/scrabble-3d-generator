// Síť stojánku na kameny: profil vytažený do délky, volitelně s vyrytým jménem
// na šikmé přední ploše (čte ho hráč, který za stojánkem sedí).

import { textContours, capHeight, bounds, regions, cap, walls } from './geometry.js'
import { END, END_WALL, NAME_MARGIN } from './rack-shape.js'

const CORNER = 1.5 // poloměr zaoblení svislých rohů na koncích stojánku
const CORNER_SEGMENTS = 6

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
	const n = profile.length
	const x0 = -length / 2
	const x1 = length / 2
	const r = CORNER
	const xa = x0 + r // konec zaoblení vlevo
	const xb = x1 - r
	const xw0 = x0 + END_WALL // vnitřní líc levé čelní stěny
	const xw1 = x1 - END_WALL

	// Řezy podél stojánku. Na koncích se profil zužuje (přední a zadní body se posunou
	// dovnitř o δ), takže svislé rohy jsou zaoblené; počet bodů řezu zůstává stejný
	// a sousední řezy jde propojit bod po bodu. Řezy jsou i na lících čelních stěn,
	// aby se tam hrany sítě potkaly.
	const ys = profile.map(([y]) => y)
	const yMin = Math.min(...ys)
	const yMax = Math.max(...ys)
	const slices = []
	for (let k = 0; k <= CORNER_SEGMENTS; k++) {
		const phi = (Math.PI / 2) * (1 - k / CORNER_SEGMENTS)
		slices.push({ x: k === CORNER_SEGMENTS ? xa : xa - r * Math.sin(phi), delta: r * (1 - Math.cos(phi)) })
	}
	slices.push({ x: xw0, delta: 0 }, { x: xw1, delta: 0 })
	for (let k = 0; k <= CORNER_SEGMENTS; k++) {
		const phi = (Math.PI / 2) * (k / CORNER_SEGMENTS)
		slices.push({ x: k === 0 ? xb : xb + r * Math.sin(phi), delta: r * (1 - Math.cos(phi)) })
	}
	const ring = ({ delta }) => (delta === 0 ? profile : profile.map(([y, z]) => [Math.min(Math.max(y, yMin + delta), yMax - delta), z]))

	// Drážka mezi body slotStart a slotEnd; v čelních stěnách ji nahrazuje přímá spojnice.
	const [s0, s1] = shape.slot
	const inSlot = (i) => i >= s0 && i < s1 // hrana i → i+1 patří drážce
	const solid = [...profile.keys()].filter((i) => i <= s0 || i >= s1) // indexy profilu čelní stěny

	// Čela: profil stěny v rovině (y, z); cap() vrací (y, z, x), přeskládáme na (x, y, z).
	const yz = []
	const capYZ = (ringPts, x, up) => cap(yz, [{ outer: ringPts, holes: [] }], x, up)
	capYZ(
		solid.map((i) => ring(slices.at(-1))[i]),
		x1,
		true,
	)
	capYZ(
		solid.map((i) => ring(slices[0])[i]),
		x0,
		false,
	)
	// Líce čelních stěn do drážky.
	const slotRing = profile.slice(s0, s1 + 1)
	capYZ(slotRing, xw0, true)
	capYZ(slotRing, xw1, false)
	for (let i = 0; i < yz.length; i += 3) out.push(yz[i + 2], yz[i], yz[i + 1])

	// Pláště mezi sousedními řezy. V čelních stěnách vedou po spojnici přes drážku,
	// mezi nimi po drážce; v rovné části má přední plocha vlastní síť se jménem.
	const quad = (xA, xB, a0, b0, a1, b1) => {
		out.push(xA, a0[0], a0[1], xA, b0[0], b0[1], xB, b1[0], b1[1])
		out.push(xA, a0[0], a0[1], xB, b1[0], b1[1], xB, a1[0], a1[1])
	}
	for (let k = 0; k + 1 < slices.length; k++) {
		const A = slices[k]
		const B = slices[k + 1]
		const rA = ring(A)
		const rB = ring(B)
		const open = A.x >= xw0 && B.x <= xw1 // úsek s drážkou
		for (let i = 0; i < n; i++) {
			if (i === shape.frontIndex && A.x >= xa && B.x <= xb) continue
			if (inSlot(i) && !open) continue
			const j = (i + 1) % n
			quad(A.x, B.x, rA[i], rA[j], rB[i], rB[j])
		}
		if (!open) quad(A.x, B.x, rA[s0], rA[s1], rB[s0], rB[s1])
	}

	// Přední plocha v místních souřadnicích (a, b, c): c míří ven z plochy.
	const w = front.width
	// Body i na lících čelních stěn, kde na hranu plochy navazují další řezy.
	const rect = [
		[xa, 0],
		[xw0, 0],
		[xw1, 0],
		[xb, 0],
		[xb, w],
		[xw1, w],
		[xw0, w],
		[xa, w],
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
