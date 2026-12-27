import { expect, test } from '@playwright/test'

const LIVE_INTERVENTIONS = 3

test.describe('the panel of one worker', () => {
  test('a worker panel shows its plan, its tool calls and its file diffs as they happen', async ({
    page
  }) => {
    const work = page.getByRole('button', { name: /^Work(?:ing|ed)/u })
    await page.goto('/workers/worker-alpha-login-redirect')

    await expect(work).toBeVisible()
    await expect(
      page.getByText('Keep the requested path through sign-in')
    ).toBeVisible()
    await work.click()
    await expect(
      page.getByRole('button', {
        name: 'Wrote src/auth/redirect.ts write_file'
      })
    ).toBeVisible()
    await expect(
      page.getByText('The sign-in page now sends the visitor back')
    ).toBeVisible()

    await page.getByRole('tab', { name: /Files/u }).click()

    await expect(
      page.getByLabel('Changes to /workspace/src/auth/redirect.ts')
    ).toContainText('requested.startsWith')
  })

  test('the whole diff loads on demand, one read at a time', async ({
    page
  }) => {
    await page.goto('/workers/worker-alpha-login-redirect')

    await page.getByRole('tab', { name: /Files/u }).click()
    await page.getByRole('button', { name: 'Read the whole diff' }).click()

    const files = page.getByRole('list', {
      name: 'Changed files of the branch'
    })
    await expect(files).toContainText('export const afterSignIn')
    await expect(files.getByLabel('Changes to docs/login.md')).toBeVisible()
    await expect(files.getByLabel('Changes to docs/café.md')).toBeVisible()
    await expect(files.getByLabel('Changes to public/logo.png')).toBeVisible()
  })

  test('the panel fits the window: the page never scrolls, each pane scrolls on its own', async ({
    page
  }) => {
    await page.goto('/workers/worker-alpha-login-redirect')
    await expect(
      page.getByText('The sign-in page now sends the visitor back')
    ).toBeVisible()

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollHeight - window.innerHeight
    })

    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('a worker panel lists each time a person stepped in, and says so when nobody did', async ({
    page
  }) => {
    await page.goto('/workers/worker-alpha-login-redirect')
    await page.getByRole('tab', { name: 'Work' }).click()
    const interventions = page.getByRole('list', {
      name: 'Interventions of a person'
    })

    await expect(interventions.getByRole('listitem')).toHaveCount(
      LIVE_INTERVENTIONS
    )
    await expect(interventions).toContainText('Answer')
    await expect(interventions).toContainText(
      'Open the pull request as a draft or ready?'
    )
    await expect(interventions).toContainText('Commit by a person')

    await page.goto('/workers/worker-delta-dark-mode')
    await page.getByRole('tab', { name: 'Work' }).click()

    await expect(page.getByText('Nobody stepped in.')).toBeVisible()
  })

  test('an intervention names its person, even one who never wrote in the thread', async ({
    page
  }) => {
    await page.goto('/workers/worker-alpha-login-redirect')
    await page.getByRole('tab', { name: 'Work' }).click()
    const interventions = page.getByRole('list', {
      name: 'Interventions of a person'
    })

    await expect(interventions).toContainText('Ada Lovelace')
    await expect(interventions).toContainText('Grace Hopper')
  })

  test('a worker the host does not know shows the way back', async ({
    page
  }) => {
    await page.goto('/workers/no-such-thread')

    await expect(page.getByText('Nothing lives at this address')).toBeVisible()
  })
})
