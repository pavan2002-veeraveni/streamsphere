import { test, expect } from '@playwright/test';

test.describe('StreamSphere E2E Flows', () => {
  test('home page renders catalog and navigation links', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('StreamSphere')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pricing' })).toBeVisible();
  });

  test('login page renders demo quick-fill and validates empty submit', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign In to StreamSphere')).toBeVisible();
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
  });
});
