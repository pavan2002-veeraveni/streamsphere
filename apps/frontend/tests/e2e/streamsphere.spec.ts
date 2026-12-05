import { test, expect } from '@playwright/test';

async function signInAs(page: import('@playwright/test').Page, quickButtonLabel: string) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign In to StreamSphere' })).toBeVisible();
  await page.getByRole('button', { name: quickButtonLabel }).click();
  await page.getByRole('main').getByRole('button', { name: 'Sign In' }).click();
}

test.describe('StreamSphere Comprehensive End-to-End Browser Flows', () => {
  test('home page loads live catalog and navigates to browse & pricing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'StreamSphere' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/home.png', fullPage: false });

    await page.getByRole('link', { name: 'Browse', exact: true }).click();
    await expect(page).toHaveURL(/\/browse/);
    await expect(page.getByRole('heading', { name: 'Browse Catalog' })).toBeVisible();
    await page.screenshot({ path: '../../docs/assessments/screenshots/browse.png', fullPage: false });

    await page.getByRole('link', { name: 'Pricing', exact: true }).click();
    await expect(page).toHaveURL(/\/pricing/);
    await expect(page.getByRole('heading', { name: 'Choose Your StreamSphere Plan' })).toBeVisible();
  });

  test('Pro Viewer signs in, persists session via httpOnly refresh cookie, and plays protected video', async ({ page }) => {
    await page.goto('/login');
    const submitBtn = page.getByRole('main').getByRole('button', { name: 'Sign In' });
    await submitBtn.click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();

    await page.getByRole('button', { name: 'Pro Viewer' }).click();
    await submitBtn.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: /Liam/i })).toBeVisible({ timeout: 15000 });

    // Reload page to verify httpOnly refresh cookie hydration works without localStorage tokens
    await page.reload();
    await expect(page.getByRole('button', { name: /Liam/i })).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/home-authenticated.png', fullPage: false });

    await page.getByRole('link', { name: /Watch Now/i }).click();
    await expect(page).toHaveURL(/\/watch\//);
    await expect(page.getByText('Signed Session Active')).toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/watch-player.png', fullPage: false });
  });

  test('Expired Viewer is blocked from protected content playback in UI', async ({ page }) => {
    await signInAs(page, 'Expired Viewer');
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('link', { name: /Watch Now/i }).click();
    await expect(page.getByText('Playback Entitlement Required')).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/expired-blocked.png', fullPage: false });
  });

  test('Admin, Editor, Media Ops, and Support portals load authorized data', async ({ page }) => {
    await signInAs(page, 'Admin');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    await expect(page.getByRole('heading', { name: 'Platform Overview' })).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/admin-dashboard.png', fullPage: false });

    await page.goto('/editor');
    await expect(page.getByRole('heading', { name: 'Content Editor Portal' })).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/editor-portal.png', fullPage: false });

    await page.goto('/media-operations');
    await expect(page.getByRole('heading', { name: 'Media Operations Portal' })).toBeVisible({ timeout: 15000 });

    await page.goto('/support');
    await expect(page.getByRole('heading', { name: 'Subscription Support Portal' })).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: '../../docs/assessments/screenshots/support-portal.png', fullPage: false });
  });
});
