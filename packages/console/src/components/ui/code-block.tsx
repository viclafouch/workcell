import React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { Button } from '#/components/ui/button.tsx'

const COPIED_FEEDBACK_MS = 2000

const codeBlockVariants = cva(
  'group/code-block relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg text-sm has-[>[data-slot=code-block-content]:focus-visible]:ring-3 has-[>[data-slot=code-block-content]:focus-visible]:ring-ring/50 data-[size=sm]:text-xs',
  {
    variants: {
      variant: {
        default:
          'border border-input text-foreground has-[>[data-slot=code-block-content]:focus-visible]:border-ring dark:bg-input/30',
        destructive:
          'border border-destructive/30 text-destructive dark:border-destructive/40'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
)

type CodeBlockProps = React.ComponentProps<'div'> &
  VariantProps<typeof codeBlockVariants> & { size?: 'default' | 'sm' }

const CodeBlock = ({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: CodeBlockProps) => {
  return (
    <div
      data-slot="code-block"
      data-variant={variant}
      data-size={size}
      className={cn(codeBlockVariants({ variant }), className)}
      {...props}
    />
  )
}

type CodeBlockHeaderProps = React.ComponentProps<'div'>

const CodeBlockHeader = ({ className, ...props }: CodeBlockHeaderProps) => {
  return (
    <div
      data-slot="code-block-header"
      className={cn(
        'flex min-w-0 shrink-0 items-center gap-2 px-4 pt-4 text-muted-foreground group-data-[size=sm]/code-block:px-3 group-data-[size=sm]/code-block:pt-3 group-data-[variant=destructive]/code-block:text-destructive *:has-[>[data-slot=code-block-title]]:min-w-0',
        className
      )}
      {...props}
    />
  )
}

type CodeBlockTitleProps = React.ComponentProps<'div'>

const CodeBlockTitle = ({ className, ...props }: CodeBlockTitleProps) => {
  return (
    <div
      data-slot="code-block-title"
      className={cn(
        "min-w-0 truncate font-sans text-sm font-medium text-foreground group-data-[size=sm]/code-block:text-xs group-data-[variant=destructive]/code-block:text-destructive [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle [&_svg:not([class*='size-'])]:size-4 group-data-[size=sm]/code-block:[&_svg:not([class*='size-'])]:size-3.5 *:[svg]:me-1.5",
        className
      )}
      {...props}
    />
  )
}

type CodeBlockActionsProps = React.ComponentProps<'div'>

const CodeBlockActions = ({ className, ...props }: CodeBlockActionsProps) => {
  return (
    <div
      data-slot="code-block-actions"
      className={cn(
        '-my-1 ms-auto -me-1.5 flex shrink-0 items-center gap-1 [[data-slot=code-block]>&]:absolute [[data-slot=code-block]>&]:end-3 [[data-slot=code-block]>&]:top-3 [[data-slot=code-block]>&]:z-10 [[data-slot=code-block]>&]:m-0 [[data-slot=code-block]>&]:opacity-0 [[data-slot=code-block]>&]:transition-opacity [[data-slot=code-block]>&]:group-focus-within/code-block:opacity-100 [[data-slot=code-block]>&]:group-hover/code-block:opacity-100 group-data-[size=sm]/code-block:[[data-slot=code-block]>&]:end-2 group-data-[size=sm]/code-block:[[data-slot=code-block]>&]:top-2 [[data-slot=code-block]>&]:pointer-coarse:opacity-100 [[data-slot=code-block]>&]:*:[button]:bg-background [[data-slot=code-block]>&]:*:[button]:ring-1 [[data-slot=code-block]>&]:*:[button]:ring-foreground/10',
        className
      )}
      {...props}
    />
  )
}

type CodeBlockCopyButtonProps = React.ComponentProps<typeof Button> & {
  value: string
}

const CodeBlockCopyButton = ({
  value,
  variant = 'ghost',
  size = 'icon-xs',
  className,
  onClick,
  ...props
}: CodeBlockCopyButtonProps) => {
  const [hasCopied, setHasCopied] = React.useState(false)

  React.useEffect(() => {
    if (!hasCopied) {
      return
    }

    const timeout = setTimeout(() => {
      setHasCopied(false)
    }, COPIED_FEEDBACK_MS)

    return () => {
      clearTimeout(timeout)
    }
  }, [hasCopied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      return
    }

    setHasCopied(true)
  }

  return (
    <>
      <Button
        data-slot="code-block-copy-button"
        data-copied={hasCopied || undefined}
        variant={variant}
        size={size}
        aria-label={hasCopied ? 'Copied' : 'Copy'}
        className={cn(className)}
        onClick={(event) => {
          onClick?.(event)
          void copy()
        }}
        {...props}
      >
        {hasCopied ? <CheckIcon /> : <CopyIcon />}
      </Button>
      <span aria-live="polite" className="sr-only">
        {hasCopied ? 'Copied' : ''}
      </span>
    </>
  )
}

const numberedLinesOf = (text: string) => {
  return [...text.replace(/\n$/u, '').matchAll(/(?<=^|\n)[^\n]*/gu)]
}

type CodeBlockContentProps = React.ComponentProps<'pre'> & {
  wrap?: boolean
  lineNumbers?: boolean
  startLine?: number
}

const CodeBlockContent = ({
  className,
  children,
  style,
  wrap = false,
  lineNumbers = false,
  startLine = 1,
  ...props
}: CodeBlockContentProps) => {
  return (
    <pre
      data-slot="code-block-content"
      data-wrap={wrap || undefined}
      data-numbered={lineNumbers || undefined}
      dir="ltr"
      tabIndex={0}
      style={{ counterReset: `line ${startLine - 1}`, ...style }}
      className={cn(
        'min-h-0 min-w-0 scroll-fade-x scrollbar-thin overflow-auto px-4 py-4 text-start font-mono leading-relaxed outline-none group-has-data-[slot=code-block-footer]/code-block:pb-2 group-has-data-[slot=code-block-header]/code-block:pt-2 group-data-[size=sm]/code-block:px-3 group-data-[size=sm]/code-block:py-3 group-data-[size=sm]/code-block:group-has-data-[slot=code-block-header]/code-block:pt-1.5 data-wrap:scroll-fade-y data-wrap:wrap-break-word data-wrap:whitespace-pre-wrap',
        className
      )}
      {...props}
    >
      <code
        data-slot="code-block-code"
        className="grid min-h-lh min-w-max content-start in-data-numbered:grid-cols-[auto_1fr] in-data-wrap:min-w-0"
      >
        {lineNumbers && typeof children === 'string'
          ? numberedLinesOf(children).map(({ 0: line, index: start }) => {
              return <CodeBlockLine key={start}>{line}</CodeBlockLine>
            })
          : children}
      </code>
    </pre>
  )
}

const NEWLINE_THAT_A_COPY_KEEPS = '\n'

const codeBlockLineVariants = cva(
  "relative -mx-4 block min-h-lh px-4 group-data-[size=sm]/code-block:-mx-3 group-data-[size=sm]/code-block:px-3 before:min-w-6 before:text-end before:text-muted-foreground after:absolute after:start-1 after:top-0 after:text-muted-foreground after:select-none in-data-numbered:col-span-2 in-data-numbered:grid in-data-numbered:grid-cols-subgrid in-data-numbered:gap-x-3 in-data-numbered:[counter-increment:line] in-data-numbered:before:content-[counter(line)] in-data-numbered:before:select-none in-data-numbered:supports-[content:counter(line)_/_'']:before:content-[counter(line)_/_'']",
  {
    variants: {
      variant: {
        default: '',
        added: "bg-muted after:content-['+']",
        removed: "bg-destructive/10 after:text-destructive after:content-['−']",
        highlighted: 'bg-muted'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
)

type CodeBlockLineProps = React.ComponentProps<'span'> &
  VariantProps<typeof codeBlockLineVariants>

const CodeBlockLine = ({
  className,
  variant = 'default',
  children,
  ...props
}: CodeBlockLineProps) => {
  const isBlankLine =
    children === undefined ||
    children === null ||
    children === '' ||
    (Array.isArray(children) && children.length === 0)

  return (
    <span
      data-slot="code-block-line"
      data-variant={variant}
      className={cn(codeBlockLineVariants({ variant }), className)}
      {...props}
    >
      <span data-slot="code-block-line-content" className="min-w-0">
        {isBlankLine ? NEWLINE_THAT_A_COPY_KEEPS : children}
      </span>
    </span>
  )
}

type CodeBlockFooterProps = React.ComponentProps<'div'>

const CodeBlockFooter = ({ className, ...props }: CodeBlockFooterProps) => {
  return (
    <div
      data-slot="code-block-footer"
      className={cn(
        'flex min-w-0 shrink-0 items-center gap-2 px-4 pb-4 text-muted-foreground group-data-[size=sm]/code-block:px-3 group-data-[size=sm]/code-block:pb-3',
        className
      )}
      {...props}
    />
  )
}

export {
  CodeBlock,
  CodeBlockHeader,
  CodeBlockTitle,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockContent,
  CodeBlockLine,
  CodeBlockFooter
}
