// Rozměry stojánku na kameny (čísla bez fontu a sítí, použije je i hlavní vlákno).
// Osa x vede podél stojánku, hráč sedí na straně −y, z míří nahoru.
// Stojánek leží středem v počátku XY a spodkem na z = 0.

const LEAN = (15 * Math.PI) / 180 // náklon kamenů dozadu od svislice
const FRONT = (30 * Math.PI) / 180 // sklon přední plochy se jménem
const CLEARANCE = 0.6 // vůle drážky proti tloušťce kamene
const FLOOR = 4 // výška dna drážky nad podložkou
const LIP = 2 // jak vysoko lišta drží spodek kamene
const LIP_TOP = 1.6 // šířka vršku lišty
const BACK_TOP = 2.5 // šířka vršku opěry
const TOE = 1.2 // svislý kousek přední hrany u podložky
export const SPACING = 1 // mezera mezi kameny na stojánku
export const END = 4 // volné místo na koncích
export const NAME_MARGIN = 0.8 // odstup jména od hran přední plochy

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k]

// Rozměry a profil stojánku (jen čísla, bez fontu).
export function rackShape(p) {
	const u = [Math.sin(LEAN), Math.cos(LEAN)] // podél opěry nahoru
	const n = [-Math.cos(LEAN), Math.sin(LEAN)] // kolmo od opěry k hráči
	const slot = p.thickness + CLEARANCE
	const support = Math.max(8, 0.55 * p.size)

	// Body profilu (y, z) s rohem drážky v počátku y.
	const C = [0, FLOOR]
	const S = add(C, u, support)
	const P1 = add(C, n, slot)
	const P2 = add(P1, u, LIP)
	const P3 = [P2[0] - LIP_TOP, P2[1]]
	const T = [P3[0] - (P3[1] - TOE) / Math.tan(FRONT), TOE]
	const F = [T[0], 0]
	const B0 = [S[0] + BACK_TOP, 0]
	const B1 = [S[0] + BACK_TOP, S[1]]

	// Posun, aby stojánek ležel středem v počátku.
	const dy = -(F[0] + B0[0]) / 2
	const shift = (q) => [q[0] + dy, q[1]]
	const profile = [F, B0, B1, S, C, P1, P2, P3, T].map(shift)

	// Volné místo navíc (část kamene), aby šly kameny na stojánku posouvat a přeskládat.
	const length = p.tiles * (p.size + SPACING) - SPACING + (p.extra ?? 0) * p.size + 2 * END
	return {
		profile,
		frontIndex: 7, // hrana P3 → T je přední plocha se jménem
		corner: shift(C),
		front: { from: shift(T), to: shift(P3), width: Math.hypot(P3[0] - T[0], P3[1] - T[1]) },
		length,
		depth: B0[0] - F[0],
		height: S[1],
		lean: LEAN,
		slope: FRONT,
	}
}

// Kde v náhledu stojí kameny: střed spodní strany kamene a natočení kolem osy x.
// Kameny jsou zarovnané doleva, aby bylo vidět volné místo navíc.
export function tilePoses(shape, p) {
	const u = [Math.sin(shape.lean), Math.cos(shape.lean)]
	const [y, z] = add(shape.corner, u, p.size / 2)
	const step = p.size + SPACING
	return Array.from({ length: p.tiles }, (_, i) => ({
		x: -shape.length / 2 + END + p.size / 2 + i * step, // zleva, volné místo zůstane vpravo
		y,
		z,
		rx: Math.PI / 2 - shape.lean,
	}))
}

// Rozmístění stojánků na podložky (stojánky pod sebou podél osy y).
export function rackPlates(count, shape, bed, margin, gap) {
	const step = shape.depth + gap
	const perPlate = Math.max(1, Math.floor((bed.y - 2 * margin + gap) / step))
	const out = []
	for (let i = 0; i < count; i += perPlate) {
		const n = Math.min(perPlate, count - i)
		out.push(Array.from({ length: n }, (_, j) => ({ index: i + j, x: 0, y: ((n - 1) / 2 - j) * step })))
	}
	return out
}
