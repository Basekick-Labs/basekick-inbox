import { OG_SIZE, renderOgImage } from '@/lib/og'

export const alt = 'Inbox demo on Basekick: people and machines post to one live feed, streamed to every browser.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default function OpengraphImage() {
  return renderOgImage()
}