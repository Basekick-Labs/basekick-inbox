import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'

/**
 * The share card and app icon, drawn like basekick.ai's (lib/og.tsx there):
 * the same fonts, wordmark and Aurora field LED panel.
 *
 * A static card: the inbox pitch, not its live data.
 */

export const OG_SIZE = { width: 1200, height: 630 }

// Fonts live in the repo (assets/fonts, OFL), read from disk at build time.
const FONT_DIR = path.join(process.cwd(), 'assets/fonts')
const BRAND_DIR = path.join(process.cwd(), 'public/brand')

async function svgDataUri(file: string) {
  const svg = await readFile(path.join(BRAND_DIR, file))
  return `data:image/svg+xml;base64,${svg.toString('base64')}`
}

async function fonts() {
  const [regular, semibold, mono, wordmark] = await Promise.all([
    readFile(path.join(FONT_DIR, 'Geist-Regular.ttf')),
    readFile(path.join(FONT_DIR, 'Geist-SemiBold.ttf')),
    readFile(path.join(FONT_DIR, 'GeistMono-Regular.ttf')),
    readFile(path.join(FONT_DIR, 'jetbrains-mono-latin-700-normal.woff')),
  ])
  return [
    { name: 'Geist', data: regular, weight: 400 as const, style: 'normal' as const },
    { name: 'Geist', data: semibold, weight: 600 as const, style: 'normal' as const },
    { name: 'Geist Mono', data: mono, weight: 400 as const, style: 'normal' as const },
    { name: 'JetBrains Mono', data: wordmark, weight: 700 as const, style: 'normal' as const },
  ]
}

// The Aurora field, top to bottom.
const STOPS: [number, [number, number, number]][] = [
  [0, [0x8a, 0xae, 0xdb]],
  [0.3, [0x9b, 0xc7, 0x9f]],
  [0.62, [0x48, 0x7f, 0x48]],
  [0.85, [0x0f, 0x27, 0x1a]],
  [1, [0x05, 0x08, 0x07]],
]

function sample(t: number): [number, number, number] {
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i]
    const [a, ca] = STOPS[i - 1]
    if (t <= b) {
      const k = (t - a) / (b - a)
      return [0, 1, 2].map((j) => ca[j] + (cb[j] - ca[j]) * k) as [number, number, number]
    }
  }
  return STOPS[STOPS.length - 1][1]
}

/** The LED panel as an SVG data URI: gradient fill, lit dots at a 13px pitch. */
function ledPanel(w: number, h: number): string {
  const pitch = 13
  const cols = Math.ceil(w / pitch)
  const rows = Math.ceil(h / pitch)
  const stops = STOPS.map(([at, c]) => `<stop offset="${at}" stop-color="rgb(${c.join(',')})"/>`).join('')
  let dots = ''
  for (let r = 0; r < rows; r++) {
    const [R, G, B] = sample(r / (rows - 1)).map((v) => Math.round(v + (255 - v) * 0.32))
    for (let c = 0; c < cols; c++) {
      const wave = 0.5 + 0.32 * Math.sin(c * 0.11 + Math.sin(r * 0.07) * 2.2) + 0.18 * Math.sin((c + r) * 0.05)
      const v = Math.max(0, Math.min(1, wave))
      const a = (0.25 + 0.7 * v).toFixed(2)
      const rad = (pitch * 0.22 * (0.82 + 0.18 * v)).toFixed(2)
      dots += `<circle cx="${pitch / 2 + c * pitch}" cy="${pitch / 2 + r * pitch}" r="${rad}" fill="rgb(${R},${G},${B})" fill-opacity="${a}"/>`
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${dots}</svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

const PANEL = { w: 430, h: 518 }

/** One feed row on the card. */
function FeedRow({ kind, source, body }: { kind: 'person' | 'machine'; source: string; body: string }) {
  const isPerson = kind === 'person'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 999,
            background: isPerson ? '#e8eff9' : '#e3efe2',
            fontFamily: 'Geist Mono',
            fontSize: 15,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: isPerson ? '#0F271A' : '#3a6a3a',
          }}
        >
          <div style={{ width: 8, height: 8, borderRadius: 8, background: isPerson ? '#8aaedb' : '#487F48' }} />
          {isPerson ? 'Person' : 'Machine'}
        </div>
        <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 19, color: '#0F271A' }}>{source}</div>
      </div>
      <div style={{ fontFamily: 'Geist', fontSize: 20, lineHeight: 1.35, color: '#3b5044' }}>{body}</div>
    </div>
  )
}

export async function renderOgImage() {
  const [mark, f] = await Promise.all([svgDataUri('basekick-mark-lit-only.svg'), fonts()])
  const panel = ledPanel(PANEL.w, PANEL.h)
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          padding: 56,
          background:
            'radial-gradient(60% 70% at 85% 0%, rgba(138,174,219,0.35), rgba(248,250,247,0) 70%), linear-gradient(180deg, #f8faf7, #f1f6ef)',
          fontFamily: 'Geist',
          color: '#0F271A',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, paddingRight: 48 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <img src={mark} width={61} height={38} alt="" />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                fontFamily: 'JetBrains Mono',
                fontWeight: 700,
                fontSize: 36,
                letterSpacing: '-0.02em',
              }}
            >
              basekick
              <div style={{ width: 17, height: 36, marginLeft: 3, background: '#487F48' }} />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              marginTop: 56,
              fontFamily: 'Geist Mono',
              fontSize: 20,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: '#487F48',
            }}
          >
            <div style={{ width: 10, height: 10, borderRadius: 10, background: '#487F48' }} />
            Inbox demo
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              marginTop: 20,
              fontSize: 76,
              fontWeight: 600,
              lineHeight: 1.02,
              letterSpacing: '-0.04em',
            }}
          >
            <div>People &amp; machines,</div>
            <div>one live feed.</div>
          </div>
          <div style={{ marginTop: 22, fontSize: 30, lineHeight: 1.3, color: '#3b5044' }}>
            A team inbox on Basekick: webhooks in, every message streamed to every browser.
          </div>

          <div
            style={{
              display: 'flex',
              marginTop: 'auto',
              fontFamily: 'Geist Mono',
              fontSize: 22,
              color: '#5b6e62',
            }}
          >
            Built on basekick.ai
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            position: 'relative',
            width: PANEL.w,
            height: PANEL.h,
            borderRadius: 28,
            overflow: 'hidden',
            boxShadow: '0 30px 60px -30px rgba(15,39,26,0.55)',
          }}
        >
          <img src={panel} width={PANEL.w} height={PANEL.h} alt="" style={{ position: 'absolute', top: 0, left: 0 }} />
          <div
            style={{
              position: 'absolute',
              top: 28,
              left: 24,
              right: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              padding: '26px 28px',
              borderRadius: 16,
              background: 'white',
              boxShadow: '0 24px 48px -20px rgba(5,8,7,0.55)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 14, height: 14, borderRadius: 14, background: '#487F48' }} />
              <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' }}>The team inbox</div>
            </div>
            <FeedRow kind="person" source="Ignacio" body="Deployed the new query planner — it's fast." />
            <FeedRow kind="machine" source="github" body="Deploy to production finished: main@4f2a9c1 is live." />
            <FeedRow kind="machine" source="stripe" body="Payment succeeded: $49.00 from a new subscriber." />
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: f },
  )
}

/** The square app icon, for the Apple touch icon. */
export async function renderIconPng(size: number) {
  const icon = await svgDataUri('basekick-app-icon.svg')
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#050807' }}>
        <img src={icon} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size },
  )
}