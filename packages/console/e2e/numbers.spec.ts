import { expect, test } from '@playwright/test'

const LAST_WEEK_TOPICS =
  /Move the settings page|Fix the date picker|Drop the legacy analytics|Add an empty state|Bump the router/u

test.describe('the numbers of the finished tasks', () => {
  test('a person reads the interventions, the cost and the time to merge of the last 30 days', async ({
    page
  }) => {
    await page.goto('/numbers')

    await expect(
      page.getByRole('heading', { level: 1, name: 'Numbers' })
    ).toBeVisible()
    await expect(page.getByText('5 of 12 tasks needed nobody')).toBeVisible()
    await expect(page.getByText('Cost per merged pull request')).toBeVisible()
    await expect(
      page.getByRole('img', {
        name: 'Cost and interventions of each finished task'
      })
    ).toBeVisible()
  })

  test('a person picks a shorter period and the numbers follow, in the address too', async ({
    page
  }) => {
    await page.goto('/numbers')

    await page.getByRole('button', { name: '7 days' }).click()

    await expect(page).toHaveURL(/period=7d/u)
    await expect(page.getByText('2 of 5 tasks needed nobody')).toBeVisible()
  })

  test('a person opens a task from its point on the chart, with the keyboard', async ({
    page
  }) => {
    await page.goto('/numbers?period=7d')
    const chart = page.getByRole('img', {
      name: 'Cost and interventions of each finished task'
    })

    await chart.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/\/workers\/history-\d+$/u)
    await expect(
      page.getByRole('heading', { level: 1, name: LAST_WEEK_TOPICS })
    ).toBeVisible()
    await expect(page.getByText('Nothing lives at this address')).toHaveCount(0)
  })

  test('a period with no finished task says so, with no empty chart', async ({
    page
  }) => {
    await page.goto('/numbers?data=empty')

    await expect(
      page.getByText('No task finished in this period')
    ).toBeVisible()
    await expect(
      page.getByRole('img', {
        name: 'Cost and interventions of each finished task'
      })
    ).toHaveCount(0)
  })
})
