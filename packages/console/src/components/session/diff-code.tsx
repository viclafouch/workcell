import { parsePatchFiles, type FileDiffOptions } from '@pierre/diffs'
import { FileDiff } from '@pierre/diffs/react'
import { useColorScheme } from '#/hooks/use-color-scheme.ts'
import type { ColorScheme } from '#/lib/color-scheme.ts'

const FILES_IN_FIRST_VIEW = 2

const THEME_SURFACES = `:host {
  --diffs-light-bg: var(--card);
  --diffs-dark-bg: var(--card);
}`

const optionsFor = (themeType: ColorScheme) => {
  return {
    theme: { light: 'pierre-light', dark: 'pierre-dark' },
    themeType,
    preferredHighlighter: 'highlights',
    diffStyle: 'unified',
    hunkSeparators: 'line-info-basic',
    overflow: 'wrap',
    unsafeCSS: THEME_SURFACES
  } as const satisfies FileDiffOptions<undefined, undefined>
}

const DIFF_OPTIONS = {
  light: optionsFor('light'),
  dark: optionsFor('dark')
} as const satisfies Record<ColorScheme, FileDiffOptions<undefined, undefined>>

type DiffCodeProps = {
  patch: string
  label: string
}

export const DiffCode = ({ patch, label }: DiffCodeProps) => {
  const { scheme } = useColorScheme()
  const files = parsePatchFiles(patch).flatMap((parsed) => {
    return parsed.files
  })

  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {files.map((file, index) => {
        return (
          <li key={file.name}>
            <section
              aria-label={`Changes to ${file.name}`}
              className={
                index < FILES_IN_FIRST_VIEW ? undefined : 'defer-render'
              }
            >
              <FileDiff fileDiff={file} options={DIFF_OPTIONS[scheme]} />
            </section>
          </li>
        )
      })}
    </ul>
  )
}
