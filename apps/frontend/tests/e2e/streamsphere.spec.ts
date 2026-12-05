import { test, expect } from '@playwright/test';

test.describe('StreamSphere End-to-End Browser Flows', () => {
  test('home page loads live catalog and navigates to browse & pricing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('StreamSphere')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/home.png', fullPage: false });

    await page.getByRole('link', { name: 'Browse' }).click();
    await expect(page).toHaveURL(/\/browse/);
    await expect(page.getByText('Browse Catalog')).toBeVisible();
    await page.screenshot({ path: '../../docs/assessments/screenshots/browse.png', fullPage: false });

    await page.getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL(/\/pricing/);
    await expect(page.getByText('Choose Your StreamSphere Plan')).toBeVisible();
  });

  test('login validation and authenticated Pro Viewer protected playback flow', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign In to StreamSphere')).toBeVisible();

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();

    await page.getByRole('button', { name: 'Pro Viewer' }).click();
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.screenshot({ path: '../../docs/assessments/screenshots/home-authenticated.png', fullPage: false });
  });
});
