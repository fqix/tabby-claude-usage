// Full-window celebration overlay shown when a usage limit resets (detection is in events.ts).
// One canvas runner (sizing, message, teardown, reduced motion) plus pluggable particle effects,
// colored after the provider whose limit reset.

import { UsageProvider } from './providers/types'

export type EffectId = 'fireworks' | 'confetti' | 'balloons' | 'emoji' | 'ripple' | 'marquee' | 'random'

export const EFFECTS: [EffectId, string][] = [
    ['fireworks', 'Fireworks'],
    ['confetti', 'Confetti'],
    ['balloons', 'Balloons'],
    ['emoji', 'Emoji rain'],
    ['ripple', 'Water ripples'],
    ['marquee', 'Marquee lights'],
    ['random', 'Random'],
]

interface Effect {
    /** Fade the previous frame instead of clearing it, leaving trails. */
    trails?: boolean
    /** Advance and draw one frame; spawn new particles only while `emitting`. Returns whether any particle is left. */
    frame (ctx: CanvasRenderingContext2D, w: number, h: number, emitting: boolean, now: number): boolean
    /** Undo whatever was changed outside the canvas. */
    end? (): void
}

const rand = (min: number, max: number): number => min + Math.random() * (max - min)
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const GRAVITY = 0.06

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

type Brand = Pick<UsageProvider, 'brand' | 'color'>

/** The brand with its symbol as text: "✳" could otherwise be drawn as a color emoji. */
const brandText = (brand: string): string => brand.replace(' ', '\uFE0E ')

/** Mostly the brand color (`#rrggbb`), with some lighter tints and white. */
function brandPalette (color: string): string[] {
    const tint = (white: number): string =>
        `rgb(${[1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).map(c => Math.round(c + (255 - c) * white)).join(',')})`
    return [color, color, color, tint(0.35), tint(0.65), '#fff']
}

function fireworksEffect ({ color }: Brand): Effect {
    interface Rocket { x: number, y: number, vy: number, targetY: number }
    interface Spark { x: number, y: number, vx: number, vy: number, color: string, life: number, decay: number }
    // Without the palest tints: fading trails of them look gray and drown the brand color.
    const palette = brandPalette(color).slice(0, 4)
    const rockets: Rocket[] = []
    const sparks: Spark[] = []
    let nextLaunch = 0

    const explode = (r: Rocket): void => {
        const count = 60 + Math.floor(Math.random() * 40)
        for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count
            const speed = rand(1.5, 4.5)
            sparks.push({
                x: r.x, y: r.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                color: pick(palette), life: 1, decay: rand(0.012, 0.024),
            })
        }
    }
    return {
        trails: true,
        frame (ctx, w, h, emitting, now) {
            if (emitting && now >= nextLaunch) {
                rockets.push({ x: w * rand(0.15, 0.85), y: h, vy: -(h / 90) * rand(0.85, 1.15), targetY: h * rand(0.15, 0.5) })
                nextLaunch = now + rand(180, 500)
            }
            ctx.globalCompositeOperation = 'lighter'
            for (let i = rockets.length - 1; i >= 0; i--) {
                const r = rockets[i]
                r.y += r.vy
                r.vy += GRAVITY
                ctx.fillStyle = color
                ctx.fillRect(r.x - 1.5, r.y - 1.5, 3, 3)
                if (r.y <= r.targetY || r.vy >= 0) {
                    explode(r)
                    rockets.splice(i, 1)
                }
            }
            for (let i = sparks.length - 1; i >= 0; i--) {
                const s = sparks[i]
                s.x += s.vx
                s.y += s.vy
                s.vx *= 0.98
                s.vy = s.vy * 0.98 + GRAVITY
                s.life -= s.decay
                if (s.life <= 0) {
                    sparks.splice(i, 1)
                    continue
                }
                ctx.globalAlpha = s.life
                ctx.fillStyle = s.color
                ctx.beginPath()
                ctx.arc(s.x, s.y, 2, 0, Math.PI * 2)
                ctx.fill()
            }
            ctx.globalAlpha = 1
            return rockets.length > 0 || sparks.length > 0
        },
    }
}

/** Two cannons in the bottom corners, then a light shower from the top. */
function confettiEffect ({ color }: Brand): Effect {
    interface Piece { x: number, y: number, vx: number, vy: number, rot: number, vr: number, size: number, color: string, wobble: number }
    const palette = brandPalette(color)
    const pieces: Piece[] = []
    let fired = false
    const piece = (x: number, y: number, vx: number, vy: number): Piece => ({
        x, y, vx, vy, rot: rand(0, Math.PI * 2), vr: rand(-0.2, 0.2), size: rand(6, 11), color: pick(palette), wobble: rand(0, Math.PI * 2),
    })
    return {
        frame (ctx, w, h, emitting) {
            if (!fired) {
                fired = true
                for (let i = 0; i < 110; i++) {
                    const speed = rand(h / 60, h / 32)
                    const left = rand(-Math.PI * 0.42, -Math.PI * 0.2)
                    pieces.push(piece(0, h, Math.cos(left) * speed, Math.sin(left) * speed))
                    const right = Math.PI - left
                    pieces.push(piece(w, h, Math.cos(right) * speed, Math.sin(right) * speed))
                }
            }
            if (emitting && Math.random() < 0.6) {
                pieces.push(piece(rand(0, w), -10, rand(-1, 1), rand(1, 3)))
            }
            for (let i = pieces.length - 1; i >= 0; i--) {
                const p = pieces[i]
                p.vx *= 0.985
                p.vy = Math.min(p.vy * 0.985 + GRAVITY * 1.5, 4)
                p.wobble += 0.1
                p.x += p.vx + Math.sin(p.wobble) * 0.6
                p.y += p.vy
                p.rot += p.vr
                if (p.y > h + 20 || p.x < -40 || p.x > w + 40) {
                    pieces.splice(i, 1)
                    continue
                }
                ctx.save()
                ctx.translate(p.x, p.y)
                ctx.rotate(p.rot)
                // Squashing one axis makes the piece look like it flips over.
                ctx.scale(1, Math.abs(Math.cos(p.wobble)) * 0.8 + 0.2)
                ctx.fillStyle = p.color
                ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
                ctx.restore()
            }
            return pieces.length > 0
        },
    }
}

/** Balloons drifting up from the bottom edge. */
function balloonsEffect ({ color }: Brand): Effect {
    interface Balloon { x: number, y: number, vy: number, r: number, color: string, phase: number, sway: number }
    const palette = brandPalette(color)
    const balloons: Balloon[] = []
    let next = 0
    return {
        frame (ctx, w, h, emitting, now) {
            if (emitting && now >= next) {
                const r = rand(18, 30)
                balloons.push({ x: rand(0.05, 0.95) * w, y: h + r * 2, vy: rand(2.6, 4.6), r, color: pick(palette), phase: rand(0, Math.PI * 2), sway: rand(0.4, 1.2) })
                next = now + rand(90, 220)
            }
            for (let i = balloons.length - 1; i >= 0; i--) {
                const b = balloons[i]
                b.y -= b.vy
                b.phase += 0.03
                const x = b.x + Math.sin(b.phase) * 12 * b.sway
                if (b.y < -b.r * 4) {
                    balloons.splice(i, 1)
                    continue
                }
                // String
                ctx.strokeStyle = 'rgba(200,200,200,.6)'
                ctx.lineWidth = 1
                ctx.beginPath()
                ctx.moveTo(x, b.y + b.r * 1.2)
                ctx.quadraticCurveTo(x + Math.sin(b.phase * 2) * 6, b.y + b.r * 2, x, b.y + b.r * 2.8)
                ctx.stroke()
                // Body, knot and highlight
                ctx.fillStyle = b.color
                ctx.beginPath()
                ctx.ellipse(x, b.y, b.r, b.r * 1.2, 0, 0, Math.PI * 2)
                ctx.fill()
                ctx.beginPath()
                ctx.moveTo(x - 4, b.y + b.r * 1.28)
                ctx.lineTo(x + 4, b.y + b.r * 1.28)
                ctx.lineTo(x, b.y + b.r * 1.15)
                ctx.fill()
                ctx.fillStyle = 'rgba(255,255,255,.35)'
                ctx.beginPath()
                ctx.ellipse(x - b.r * 0.35, b.y - b.r * 0.45, b.r * 0.22, b.r * 0.34, -0.5, 0, Math.PI * 2)
                ctx.fill()
            }
            return balloons.length > 0
        },
    }
}

/** Party emoji falling from the top, mixed with the provider's symbol. */
function emojiEffect ({ brand, color }: Brand): Effect {
    interface Drop { x: number, y: number, vy: number, rot: number, vr: number, size: number, char: string }
    const symbol = brandText(brand).split(' ')[0]
    const chars = [symbol, symbol, symbol, '🎉', '🥳', '🎊', '✨', '🚀', '💯', '⭐']
    const drops: Drop[] = []
    let next = 0
    return {
        frame (ctx, w, h, emitting, now) {
            if (emitting && now >= next) {
                drops.push({ x: rand(0, w), y: -40, vy: rand(2.5, 5), rot: rand(-0.5, 0.5), vr: rand(-0.04, 0.04), size: rand(22, 40), char: pick(chars) })
                next = now + rand(30, 80)
            }
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            for (let i = drops.length - 1; i >= 0; i--) {
                const d = drops[i]
                d.y += d.vy
                d.vy += GRAVITY * 0.5
                d.rot += d.vr
                if (d.y > h + 50) {
                    drops.splice(i, 1)
                    continue
                }
                ctx.save()
                ctx.translate(d.x, d.y)
                ctx.rotate(d.rot)
                ctx.font = d.char === symbol ? `${d.size}px ${FONT}` : `${d.size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
                ctx.fillStyle = color
                ctx.fillText(d.char, 0, 0)
                ctx.restore()
            }
            return drops.length > 0
        },
    }
}

/** A drop's waves at `r`, from its center (0) to the front of the outermost one (1): up or down (1 to -1), and how strong. */
const rippleWave = (r: number): [number, number] => [Math.sin(r * Math.PI * 2 * 4), r * Math.sqrt(1 - r) * 2]

/** A square image as a data URL; `pixel` gives the RGBA (0 to 255) at x and y, from -1 to 1. */
function pixelImage (size: number, pixel: (x: number, y: number) => number[]): string {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(size, size)
    for (let i = 0; i < size * size; i++) {
        image.data.set(pixel((i % size + 0.5) / size * 2 - 1, (Math.floor(i / size) + 0.5) / size * 2 - 1), i * 4)
    }
    ctx.putImageData(image, 0, 0)
    return canvas.toDataURL()
}

/**
 * A drop for feDisplacementMap: red and green push pixels along x and y, away from the center or towards it.
 * The strength is in the opacity, so that drops can overlap.
 */
const dropImage = (): string => pixelImage(256, (x, y) => {
    const r = Math.hypot(x, y)
    if (r >= 1) { return [128, 128, 128, 0] }
    const [push, strength] = rippleWave(r)
    return [128 + 127 * push * x / r, 128 + 127 * push * y / r, 128, 255 * strength]
})

/** Laid over the drops, it calms the waves near the window's edges, where they would pull in what is outside. */
const calmEdges = (): string => pixelImage(128, (x, y) =>
    [128, 128, 128, 255 * Math.max(0, 1 - (1 - 1 / 128 - Math.max(Math.abs(x), Math.abs(y))) * 16)])

/** Drops falling on the window: their ripples bend everything in it like the surface of water, with a faint sheen on the waves. */
function rippleEffect ({ color }: Brand): Effect {
    interface Drop { x: number, y: number, start: number, slot: number }
    const LIFE_MS = 2400
    const DROP_MS = 800
    /** Drops rippling at the same time. */
    const SLOTS = 3
    /** How far (px) a wave pushes at most. */
    const PUSH = 14
    const FILTER_ID = 'claude-usage-ripple'
    const drops: Drop[] = []
    let count = 0
    let next = 0
    let svg: SVGSVGElement | null = null
    const root = document.querySelector<HTMLElement>('app-root')

    const install = (): SVGSVGElement => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        Object.assign(el.style, { position: 'fixed', width: '0', height: '0' })
        const drop = dropImage()
        // The drops are merged into one map that bends the window once: a pass for each would cost frames.
        // Mid gray pushes nothing.
        const slots = Array.from({ length: SLOTS }, (_, i) => i)
        el.innerHTML = `<filter id="${FILTER_ID}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
            '<feFlood flood-color="rgb(128,128,128)" result="still"/>' +
            `<feImage href="${calmEdges()}" preserveAspectRatio="none" result="edges"/>` +
            slots.map(i => `<feImage class="drop" href="${drop}" preserveAspectRatio="none"/>` +
                `<feComponentTransfer result="drop${i}"><feFuncA type="linear" slope="0"/></feComponentTransfer>`).join('') +
            `<feMerge result="map">${['still', ...slots.map(i => `drop${i}`), 'edges'].map(n => `<feMergeNode in="${n}"/>`).join('')}</feMerge>` +
            `<feDisplacementMap in="SourceGraphic" in2="map" scale="${PUSH * 2}" xChannelSelector="R" yChannelSelector="G"/></filter>`
        document.body.appendChild(el)
        if (root) {
            root.style.filter = `url(#${FILTER_ID})`
        }
        return el
    }
    const setAttributes = (el: Element, attributes: Record<string, number>): void => {
        for (const [name, value] of Object.entries(attributes)) {
            el.setAttribute(name, String(value))
        }
    }

    return {
        frame (ctx, w, h, emitting, now) {
            svg ??= install()
            setAttributes(svg.querySelector('filter')!, { x: 0, y: 0, width: w, height: h })
            const images = svg.querySelectorAll('.drop')
            const strengths = svg.querySelectorAll('feFuncA')
            if (emitting && now >= next) {
                // The first one lands in the middle, behind the message.
                const [x, y] = count ? [rand(0.15, 0.85), rand(0.15, 0.85)] : [0.5, 0.45]
                drops.push({ x: x * w, y: y * h, start: now, slot: count++ % SLOTS })
                next = now + DROP_MS
            }
            for (let i = drops.length - 1; i >= 0; i--) {
                const { x, y, start, slot } = drops[i]
                const p = (now - start) / LIFE_MS
                if (p >= 1) {
                    drops.splice(i, 1)
                    strengths[slot].setAttribute('slope', '0')
                    continue
                }
                const radius = Math.max(1, Math.max(w, h) * 0.6 * (1 - (1 - p) ** 2))
                const strength = (1 - p) ** 1.3
                setAttributes(images[slot], { x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 })
                // Small ripples have short waves: pushing those as far would tear the text apart.
                setAttributes(strengths[slot], { slope: strength * Math.min(1, radius / 28 / PUSH) })

                const sheen = ctx.createRadialGradient(x, y, 0, x, y, radius)
                for (let k = 0; k <= 64; k++) {
                    const [wave, height] = rippleWave(k / 64)
                    const alpha = Math.round(Math.abs(wave) * height * 70).toString(16).padStart(2, '0')
                    sheen.addColorStop(k / 64, `${wave > 0 ? '#ffffff' : color}${alpha}`)
                }
                ctx.globalAlpha = strength
                ctx.fillStyle = sheen
                ctx.beginPath()
                ctx.arc(x, y, radius, 0, Math.PI * 2)
                ctx.fill()
            }
            ctx.globalAlpha = 1
            return drops.length > 0
        },
        end () {
            svg?.remove()
            if (root) {
                root.style.filter = ''
            }
        },
    }
}

/** Glowing lights chasing each other clockwise around the window's edge. */
function marqueeEffect ({ color }: Brand): Effect {
    const LIGHTS = 4
    const LAP_MS = 2600
    const FADE_MS = 1000
    /** Tail length, as a fraction of a lap, and the distance (px) between the overlapping soft dots it is drawn with. */
    const TAIL = 0.2
    const DOT_GAP = 5
    let start: number | null = null
    let stop: number | null = null
    return {
        frame (ctx, w, h, emitting, now) {
            start ??= now
            if (!emitting) {
                stop ??= now
            }
            const strength = Math.min(1, (now - start) / 300) * (stop === null ? 1 : 1 - (now - stop) / FADE_MS)
            if (strength <= 0) { return stop === null }
            const lapLength = 2 * (w + h)
            /** The point at `lap` (0 to 1) along the edge, clockwise from the top left corner. */
            const at = (lap: number): [number, number] => {
                const d = ((lap % 1) + 1) % 1 * lapLength
                if (d < w) { return [d, 0] }
                if (d < w + h) { return [w, d - w] }
                if (d < 2 * w + h) { return [2 * w + h - d, h] }
                return [0, lapLength - d]
            }
            const soft = (inner: string): CanvasGradient => {
                const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
                g.addColorStop(0, inner)
                g.addColorStop(1, `${inner}00`)
                return g
            }
            const glow = soft(color)
            const white = soft('#ffffff')
            const dot = ([x, y]: [number, number], r: number, alpha: number, fill: CanvasGradient): void => {
                ctx.save()
                ctx.translate(x, y)
                ctx.scale(r, r)
                ctx.globalAlpha = strength * alpha
                ctx.fillStyle = fill
                ctx.fillRect(-1, -1, 2, 2)
                ctx.restore()
            }
            const dots = Math.ceil(TAIL * lapLength / DOT_GAP)
            ctx.globalCompositeOperation = 'lighter'
            for (let i = 0; i < LIGHTS; i++) {
                const head = (now - start) / LAP_MS + i / LIGHTS
                for (let k = 0; k < dots; k++) {
                    const fade = 1 - k / dots
                    dot(at(head - TAIL * k / dots), 8 + 10 * fade, 0.35 * fade ** 1.5, glow)
                }
                dot(at(head), 28, 0.6, glow)
                dot(at(head), 10, 1, white)
            }
            return true
        },
    }
}

const FACTORIES: Record<Exclude<EffectId, 'random'>, (brand: Brand) => Effect> = {
    fireworks: fireworksEffect,
    confetti: confettiEffect,
    balloons: balloonsEffect,
    emoji: emojiEffect,
    ripple: rippleEffect,
    marquee: marqueeEffect,
}

/**
 * The brand pops in, glowing in its color with a highlight sweeping across, and `message` slides in below.
 * `t` is the time since the start; null draws both at rest.
 */
function drawText (ctx: CanvasRenderingContext2D, { brand, color }: Brand, message: string, x: number, y: number, t: number | null): void {
    const alpha = ctx.globalAlpha
    /** Progress (0 to 1) of a step starting at `from`. */
    const step = (from: number, ms: number): number => t === null ? 1 : Math.max(0, Math.min(1, (t - from) / ms))
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    // The dark shadow keeps the text readable on any background.
    ctx.shadowColor = 'rgba(0,0,0,.6)'
    ctx.shadowBlur = 12

    ctx.save()
    ctx.translate(x, y - 28)
    // Overshoots to about 110% before settling.
    const p = step(0, 500) - 1
    const scale = 1 + 2.7 * p ** 3 + 1.7 * p ** 2
    ctx.scale(scale, scale)
    ctx.font = `700 52px ${FONT}`
    ctx.fillStyle = color
    const text = brandText(brand)
    ctx.fillText(text, 0, 0)
    if (t !== null) {
        const half = ctx.measureText(text).width / 2 + 60
        const at = -half + step(600, 900) * half * 2
        const shine = ctx.createLinearGradient(at - 60, 0, at + 60, 20)
        shine.addColorStop(0, color)
        shine.addColorStop(0.5, '#fff')
        shine.addColorStop(1, color)
        ctx.fillStyle = shine
        ctx.shadowColor = color
        ctx.shadowBlur = 30 + 14 * Math.sin(t / 220)
        ctx.fillText(text, 0, 0)
    }
    ctx.restore()

    const slide = step(250, 350)
    ctx.globalAlpha = alpha * slide
    ctx.font = `600 24px ${FONT}`
    ctx.fillStyle = '#fff'
    ctx.fillText(message, x, y + 24 + 16 * (1 - slide) ** 2)
}

interface Celebration { effect: EffectId, provider: Brand, message: string }

/** The running celebration, then the ones waiting for it to end. */
const queue: Celebration[] = []

/**
 * Full-window `effect` in the provider's color, with its brand and `message` in the middle; pointer events pass through.
 * Providers that reset together play one after another; one already running or waiting is not repeated.
 */
export function celebrate (effect: EffectId, provider: Brand, message: string): void {
    if (queue.some(c => c.provider === provider && c.message === message)) { return }
    queue.push({ effect, provider, message })
    if (queue.length === 1) {
        play(queue[0])
    }
}

function play ({ effect, provider, message }: Celebration): void {
    const durationMs = 4500
    const id = effect !== 'random' && effect in FACTORIES ? effect : pick(Object.keys(FACTORIES)) as keyof typeof FACTORIES
    const fx = FACTORIES[id](provider)

    const overlay = document.createElement('div')
    overlay.id = 'claude-usage-celebration'
    Object.assign(overlay.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2000' })
    document.body.appendChild(overlay)
    const layer = (): CanvasRenderingContext2D => {
        const canvas = document.createElement('canvas')
        Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' })
        overlay.appendChild(canvas)
        return canvas.getContext('2d')!
    }
    const ctx = layer()
    // On its own layer: with trails, the glow of past frames would pile up and blur the text.
    const textCtx = layer()
    let w = 0
    let h = 0
    const resize = (): void => {
        const dpr = window.devicePixelRatio || 1
        w = window.innerWidth
        h = window.innerHeight
        for (const c of [ctx, textCtx]) {
            c.canvas.width = w * dpr
            c.canvas.height = h * dpr
            c.setTransform(dpr, 0, 0, dpr, 0, 0)
        }
    }
    resize()

    // With reduced motion, only the message is shown.
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()

    const frame = (now: number): void => {
        const t = now - start
        // The window can be 0×0 for a moment right after load; sizes are read every frame.
        if (w !== window.innerWidth || h !== window.innerHeight) {
            resize()
        }
        if (fx.trails) {
            ctx.globalCompositeOperation = 'destination-out'
            ctx.fillStyle = 'rgba(0,0,0,.22)'
            ctx.fillRect(0, 0, w, h)
        } else {
            ctx.clearRect(0, 0, w, h)
        }
        ctx.globalCompositeOperation = 'source-over'
        const alive = !reduced && w > 0 && h > 0 && fx.frame(ctx, w, h, t < durationMs * 0.65, now)

        // Brand and message: fade in, hold, fade out at the end.
        textCtx.clearRect(0, 0, w, h)
        textCtx.globalAlpha = Math.max(0, Math.min(1, t / 300, (durationMs - t) / 600))
        drawText(textCtx, provider, message, w / 2, h * 0.45, reduced ? null : t)

        // Keep going until the message is gone and the particles have left (capped, in case some never do).
        if ((t < durationMs || alive) && t < durationMs * 2.5) {
            requestAnimationFrame(frame)
        } else {
            fx.end?.()
            overlay.remove()
            queue.shift()
            if (queue.length) {
                play(queue[0])
            }
        }
    }
    requestAnimationFrame(frame)
}
