import { expect, test } from '@playwright/test'

test.describe('the board on a phone', () => {
  test('the page fits a phone without a horizontal scroll', async ({
    page
  }) => {
    await page.goto('/')

    await expect(
      page.getByRole('list', { name: 'Workers in progress' })
    ).toBeVisible()

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth - window.innerWidth
    })

    expect(overflow).toBe(0)
  })
})
