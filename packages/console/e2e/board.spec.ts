import { expect, test } from '@playwright/test'

const FIXTURE_UNFINISHED_WORKERS = 5

test.describe('the board', () => {
  test('the board counts the work, and lists the workers that need a person first', async ({
    page
  }) => {
    await page.goto('/')

    await expect(
      page.getByRole('heading', { level: 1, name: 'Board' })
    ).toBeAttached()
    await expect(
      page.getByRole('region', { name: 'In progress' })
    ).toContainText('5 of 5 places')

    const inProgress = page.getByRole('list', { name: 'Workers in progress' })

    await expect(inProgress.getByRole('listitem')).toHaveCount(
      FIXTURE_UNFINISHED_WORKERS
    )
    await expect(inProgress.getByRole('listitem')).toContainText([
      'Sandbox failed',
      'Waits for a person',
      'Asleep'
    ])
    await expect(inProgress).toContainText('Foxtrot')
  })

  test('a row opens its worker', async ({ page }) => {
    await page.goto('/')

    await page
      .getByRole('list', { name: 'Workers in progress' })
      .getByRole('link', { name: /signed-out visitor/u })
      .click()

    await expect(page).toHaveURL(/\/workers\/worker-alpha-login-redirect$/u)
  })

  test('the done panel shows each finished task with its outcome and its cost', async ({
    page
  }) => {
    await page.goto('/')

    const done = page.getByRole('list', { name: 'Tasks done lately' })

    await expect(done).toContainText('Merged')
    await expect(done).toContainText('Blocked')
  })

  test('an orchestrator thread links to the worker it started, and the worker links back', async ({
    page
  }) => {
    await page.goto('/threads/orchestrator-standup')

    await page.getByRole('tab', { name: 'Workers' }).click()
    await page
      .getByRole('list', { name: 'Workers this thread started' })
      .getByRole('link', { name: /Alpha/u })
      .click()
    await page
      .getByRole('link', { name: 'Started in an orchestrator thread' })
      .click()

    await expect(page).toHaveURL(/\/threads\/orchestrator-standup$/u)
  })

  test('the theme switch pins the other colour scheme and keeps it on reload', async ({
    page
  }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')

    await page.getByRole('button', { name: 'Switch to the dark theme' }).click()
    await page.reload()

    await expect
      .poll(() => {
        return page.evaluate(() => {
          return document.documentElement.dataset.colorScheme
        })
      })
      .toBe('dark')
    await expect(
      page.getByRole('button', { name: 'Switch to the light theme' })
    ).toBeVisible()
  })
})
