import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import {
  BOARD_RESULT,
  RUNNING_RESULT,
  SPENT_MORE_RESULT
} from './mcp-app-host/console-results.ts'
import type { OpenPanelParams } from './mcp-app-host/host-window.ts'

const HOST_URL = 'http://localhost:7420/'

const PANEL_PAGE = new URL('../dist/mcp-app/index.html', import.meta.url)

const LIVE_REFRESH_MS = 10_000

const CLIENT_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const panelUnderClientPolicy = async () => {
  const html = await readFile(PANEL_PAGE, 'utf8')

  return html.replace(
    '<head>',
    `<head><meta http-equiv="Content-Security-Policy" content="${CLIENT_POLICY}">`
  )
}

const openPanel = async (page: Page, params: Omit<OpenPanelParams, 'html'>) => {
  const html = await panelUnderClientPolicy()
  await page.goto(HOST_URL)

  await page.evaluate(
    async (opened) => {
      await window.openPanel(opened)
    },
    { ...params, html }
  )

  return page.frameLocator('iframe[title="Console"]')
}

const toolCallsOf = (page: Page) => {
  return page.evaluate(() => {
    return window.toolCalls
  })
}

test.describe('the console as an MCP App', () => {
  test('draws the board: the workers at work against the capacity, the queue with its causes, and the tasks done', async ({
    page
  }) => {
    const panel = await openPanel(page, {
      result: BOARD_RESULT,
      answers: { show_board: BOARD_RESULT, show_worker: RUNNING_RESULT },
      theme: 'light'
    })

    await expect(panel.getByText('1 of 2 places')).toBeVisible()
    await expect(panel.getByText('No repository label.')).toBeVisible()
    await expect(
      panel.getByRole('heading', { name: 'Done in 7 days' })
    ).toBeVisible()
  })

  test('opens the panel of a worker from the board in place, and goes back, reading through show_worker alone', async ({
    page
  }) => {
    const panel = await openPanel(page, {
      result: BOARD_RESULT,
      answers: { show_board: BOARD_RESULT, show_worker: RUNNING_RESULT },
      theme: 'light'
    })

    await panel.getByRole('link', { name: 'Fix the login redirect' }).click()

    await expect(panel.getByRole('tab', { name: 'Pull request' })).toBeVisible()
    await panel.getByRole('link', { name: 'The board' }).click()
    await expect(
      panel.getByRole('heading', { name: 'In progress' })
    ).toBeVisible()
    expect(await toolCallsOf(page)).toStrictEqual([
      { name: 'show_worker', arguments: { worker: 'worker-alpha' } }
    ])
  })

  test('draws a running worker inside a client frame that allows no network, in the scheme of the client', async ({
    page
  }) => {
    const panel = await openPanel(page, {
      result: RUNNING_RESULT,
      answers: { show_worker: RUNNING_RESULT },
      theme: 'dark'
    })

    await expect(
      panel.getByRole('heading', { name: 'Fix the login redirect' })
    ).toBeVisible()
    await panel.getByRole('tab', { name: 'Checks' }).click()
    await expect(panel.getByText('lint')).toBeVisible()
    expect(
      await page.frames()[1]?.evaluate(() => {
        return document.documentElement.dataset.colorScheme
      })
    ).toBe('dark')
  })

  test('reads a running worker again through show_worker alone', async ({
    page
  }) => {
    await page.clock.install()
    const panel = await openPanel(page, {
      result: RUNNING_RESULT,
      answers: { show_worker: SPENT_MORE_RESULT },
      theme: 'dark'
    })
    await expect(panel.getByText('$1.50')).toBeVisible()

    await page.clock.fastForward(LIVE_REFRESH_MS)

    await expect(panel.getByText('$2.25')).toBeVisible()
    expect(await toolCallsOf(page)).toStrictEqual([
      { name: 'show_worker', arguments: { worker: 'worker-alpha' } }
    ])
  })

  test('opens a link of the panel through the client', async ({ page }) => {
    const panel = await openPanel(page, {
      result: RUNNING_RESULT,
      answers: { show_worker: RUNNING_RESULT },
      theme: 'light'
    })

    await panel
      .getByRole('link', { name: 'acme/app (opens in a new tab)', exact: true })
      .click()

    await expect
      .poll(() => {
        return page.evaluate(() => {
          return window.openedLinks
        })
      })
      .toStrictEqual(['https://example.com/acme/app'])
  })
})
