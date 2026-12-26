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
const SPACING = 1 // největší mezera mezi kameny v náhledu
export const END = 4 // odstup jména od konců stojánku
export const END_WALL = 2.5 // tloušťka čelní stěny, která drží kameny z boku
export const NAME_MARGIN = 0.8 // odstup jména od hran přední plochy

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k]

// Zaoblení vypouklých horních hran profilu (poloměr v mm). Spodní hrany na podložce
// zůstávají ostré, stejně jako vnitřní rohy drážky, kam zapadá spodek kamene.
const ROUND = { backTop: 1.5, supportTop: 1, lipInner: 0.6, lipOuter: 1 }
const ARC_SEGMENTS = 6

// Nahradí roh V (mezi A a B) zkosením o délce c na obou stranách.
function bevel(A, V, B, c) {
	const toward = (Q) => {
		const l = Math.hypot(Q[0] - V[0], Q[1] - V[1])
		return add(V, [(Q[0] - V[0]) / l, (Q[1] - V[1]) / l], c)
	}
	return [toward(A), toward(B)]
}

// Nahradí roh V (mezi A a B) obloukem o poloměru r; vrací body oblouku ve směru obrysu.
function fillet(A, V, B, r) {
	const unit = (q) => {
		const l = Math.hypot(q[0], q[1])
		return [q[0] / l, q[1] / l]
	}
	const d1 = unit([A[0] - V[0], A[1] - V[1]])
	const d2 = unit([B[0] - V[0], B[1] - V[1]])
	const half = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]))) / 2
	const t = r / Math.tan(half)
	const center = add(V, unit([d1[0] + d2[0], d1[1] + d2[1]]), r / Math.sin(half))
	const start = add(V, d1, t)
	const end = add(V, d2, t)
	const a0 = Math.atan2(start[1] - center[1], start[0] - center[0])
	let a1 = Math.atan2(end[1] - center[1], end[0] - center[0])
	if (a1 < a0) a1 += 2 * Math.PI // vypouklý roh obrysu proti směru hodinových ručiček
	const pts = [start]
	for (let i = 1; i < ARC_SEGMENTS; i++) {
		const a = a0 + ((a1 - a0) * i) / ARC_SEGMENTS
		pts.push([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)])
	}
	pts.push(end)
	return pts
}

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
	const raw = [F, B0, B1, S, C, P1, P2, P3, T]
	const radius = [0, 0, ROUND.backTop, ROUND.supportTop, 0, 0, ROUND.lipInner, ROUND.lipOuter, 0]
	// Zkosení dolních podélných hran proti rozlití první vrstvy (jako u kamenů).
	const cb = Math.max(0, Math.min(p.bottomChamfer ?? 0, TOE - 0.2))
	const chamfer = [cb, cb, 0, 0, 0, 0, 0, 0, 0]
	const profile = []
	let frontIndex = 0
	let slotStart = 0
	let slotEnd = 0
	raw.forEach((V, i) => {
		const r = radius[i]
		const prev = raw[(i + raw.length - 1) % raw.length]
		const next = raw[(i + 1) % raw.length]
		if (r > 0) profile.push(...fillet(prev, V, next, r).map(shift))
		else if (chamfer[i] > 0) profile.push(...bevel(prev, V, next, chamfer[i]).map(shift))
		else profile.push(shift(V))
		if (V === P3) frontIndex = profile.length - 1 // přední plocha začíná koncem oblouku u P3
		if (V === S) slotStart = profile.length - 1 // drážka: od konce oblouku u S…
		if (V === P2) slotEnd = profile.length - 1 // …po konec oblouku u P2
	})
	const frontTop = profile[frontIndex]
	const frontBottom = shift(T)

	// Mezi čelními stěnami: kameny těsně u sebe a volné místo na posouvání. Je-li menší než kámen, další se nevejde.
	const length = (p.tiles + (p.extra ?? 0)) * p.size + 2 * END_WALL
	return {
		profile,
		frontIndex, // hrana od konce oblouku u P3 k T je přední plocha se jménem
		slot: [slotStart, slotEnd], // čelní stěny drážku uzavřou spojnicí těchto bodů
		corner: shift(C),
		front: {
			from: frontBottom,
			to: frontTop,
			width: Math.hypot(frontTop[0] - frontBottom[0], frontTop[1] - frontBottom[1]),
		},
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
	const gap = Math.min(SPACING, ((p.extra ?? 0) * p.size) / (p.tiles + 1))
	const step = p.size + gap
	return Array.from({ length: p.tiles }, (_, i) => ({
		x: -shape.length / 2 + END_WALL + gap + p.size / 2 + i * step, // zleva, volné místo zůstane vpravo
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
