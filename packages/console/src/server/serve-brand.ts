import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { staticMiddleware } from 'srvx/static'
import { pageTitleOf } from '#/constants/brand.ts'
import type { ConsoleBrand } from './console-context.ts'
import { notFound } from './responses.ts'

export type ConsoleBrandOptions = {
  name: string
  stylesheets?: readonly URL[]
  logo?: URL
  assets?: URL
}

const BRAND_PATH = '/brand'

const STYLESHEET_PATH = new RegExp(
  `^${BRAND_PATH}/stylesheets/(?<index>\\d+)\\.css$`,
  'u'
)

const ASSETS_PATH = `${BRAND_PATH}/assets/`

const LOGO_TYPES = new Map([
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp']
])

const NO_CACHE = 'no-cache'

const SHELL_TITLE = /<title>[^<]*<\/title>/u

const HTML_ESCAPES = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;']
])

const escapeHtml = (text: string) => {
  return text.replaceAll(/[&<>"']/gu, (character) => {
    return HTML_ESCAPES.get(character) ?? character
  })
}

const stylesheetResponse = (css: string) => {
  return new Response(css, {
    headers: {
      'content-type': 'text/css; charset=utf-8',
      'cache-control': NO_CACHE
    }
  })
}

const brandStyleOf = (stylesheets: readonly URL[]) => {
  if (stylesheets.length === 0) {
    return ''
  }

  const imports = stylesheets
    .map((_, index) => {
      return `@import url('${BRAND_PATH}/stylesheets/${index}.css') layer(brand);`
    })
    .join('')

  return `<style>${imports}</style>`
}

export const brandShellOf = (
  shell: string,
  { name, stylesheets = [] }: ConsoleBrandOptions
) => {
  return shell
    .replace(SHELL_TITLE, `<title>${escapeHtml(pageTitleOf(name))}</title>`)
    .replace('</head>', `${brandStyleOf(stylesheets)}</head>`)
}

export const brandOf = ({ name, logo }: ConsoleBrandOptions): ConsoleBrand => {
  return {
    name,
    logoUrl:
      logo === undefined
        ? undefined
        : `${BRAND_PATH}/logo${extname(logo.pathname)}`
  }
}

export const createBrandServer = ({
  stylesheets = [],
  logo,
  assets
}: ConsoleBrandOptions) => {
  const serveAsset =
    assets === undefined
      ? null
      : staticMiddleware({ dir: fileURLToPath(assets) })
  const logoType =
    logo === undefined ? undefined : LOGO_TYPES.get(extname(logo.pathname))

  return async (request: Request) => {
    const { pathname } = new URL(request.url)

    const stylesheet =
      stylesheets[Number(STYLESHEET_PATH.exec(pathname)?.groups?.index)]

    if (stylesheet !== undefined) {
      return stylesheetResponse(await readFile(stylesheet, 'utf8'))
    }

    if (
      logo !== undefined &&
      logoType !== undefined &&
      pathname === brandOf({ name: '', logo }).logoUrl
    ) {
      return new Response(await openAsBlob(logo, { type: logoType }), {
        headers: { 'cache-control': NO_CACHE }
      })
    }

    if (serveAsset !== null && pathname.startsWith(ASSETS_PATH)) {
      const assetRequest = new Request(
        new URL(pathname.slice(ASSETS_PATH.length - 1), request.url),
        request
      )

      return serveAsset(assetRequest, notFound)
    }

    return notFound()
  }
}

export const matchIsBrandPath = (pathname: string) => {
  return pathname.startsWith(`${BRAND_PATH}/`)
}

const BRAND_ASSET_URL = /url\((['"]?)\/brand\/assets\/([^'")?#]+)\1\)/gu

const ASSET_TYPES = new Map([
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.jpg', 'image/jpeg']
])

const dataUrlOf = async (folder: URL, path: string) => {
  const file = new URL(path, folder)
  const type = ASSET_TYPES.get(extname(path))

  if (type === undefined || !file.href.startsWith(folder.href)) {
    return null
  }

  const bytes = await readFile(file)

  return `data:${type};base64,${bytes.toString('base64')}`
}

const withInlineAssets = async (css: string, assets: URL | undefined) => {
  if (assets === undefined) {
    return css
  }

  const folder = new URL(assets.href.endsWith('/') ? assets : `${assets.href}/`)
  const paths = new Set(
    css.matchAll(BRAND_ASSET_URL).map((match) => {
      return match[2] ?? ''
    })
  )
  const dataUrls = new Map(
    await Promise.all(
      [...paths].map(async (path) => {
        return [path, await dataUrlOf(folder, path)] as const
      })
    )
  )

  return css.replaceAll(BRAND_ASSET_URL, (match, _quote, path: string) => {
    const dataUrl = dataUrls.get(path)

    return dataUrl === undefined || dataUrl === null
      ? match
      : `url("${dataUrl}")`
  })
}

export const inlineBrandStyleOf = async ({
  stylesheets = [],
  assets
}: ConsoleBrandOptions) => {
  if (stylesheets.length === 0) {
    return ''
  }

  const styles = await Promise.all(
    stylesheets.map(async (stylesheet) => {
      return withInlineAssets(await readFile(stylesheet, 'utf8'), assets)
    })
  )

  return `<style>@layer brand {${styles.join('\n')}}</style>`
}
