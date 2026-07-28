import { test, expect } from '../fixtures';
import { publishProject } from './create-project.helpers';

test.describe('Project creation', () => {
  /**
   * These run on the session parked by `setup`, so they start signed in and
   * only need to be put on a page.
   *
   * They used to log in from scratch here, which predated tests/auth.setup.ts:
   * that meant four real logins to reach a state the `app` project was already
   * handing them via storageState. Back when Turnstile was live that was also
   * the burst Cloudflare escalated on; now it is merely waste.
   */
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
  });

  test('reaches project management after login', async ({ issuerDashboard, page }) => {
    await issuerDashboard.navigateToProjectManagement();

    await expect(page).toHaveURL(/project_management/i);
    await expect(issuerDashboard.createNewProject).toBeVisible();
  });

  test('opens the create project form', async ({ issuerDashboard, createProject }) => {
    await issuerDashboard.navigateToProjectManagement();
    await createProject.openCreateForm(issuerDashboard.createNewProject);

    await expect(createProject.title).toBeVisible();
    await expect(createProject.save).toBeVisible();
    await expect(createProject.next).toBeVisible();
  });

  test('does not advance past basics when required fields are empty', async ({
    issuerDashboard,
    createProject,
    page,
  }) => {
    await issuerDashboard.navigateToProjectManagement();
    await createProject.openCreateForm(issuerDashboard.createNewProject);

    await createProject.save.click();

    // Still on Project Info — Overview step must not open yet.
    await expect(page.getByRole('button', { name: /Add New Overview/i })).toBeHidden({ timeout: 5_000 });
    await expect(createProject.title).toBeVisible();
  });

  test('creates and publishes a project through the full wizard', async ({
    page,
    issuerDashboard,
    createProject,
  }) => {
    test.setTimeout(5 * 60_000);

    const title = `QA Project ${Date.now()}`;

    await issuerDashboard.navigateToProjectManagement();
    await publishProject(createProject, issuerDashboard.createNewProject, { title });

    await expect(page).toHaveURL(/project_management/i, { timeout: 15_000 });
    await page.screenshot({ path: 'artifacts/project-created.png' });
  });
});
