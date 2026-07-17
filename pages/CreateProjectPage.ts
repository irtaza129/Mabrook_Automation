import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { dismissDialogIfPresent, confirmSuccessDialog, waitForNoDialog, clearSuccessModals } from '../utils/dialogs';

/**
 * Upload assets live in the repo so local + CI use the same paths.
 * Override with PROJECT_ASSETS_DIR if needed.
 */
const assetsDir =
  process.env.PROJECT_ASSETS_DIR ?? path.join(process.cwd(), 'fixtures', 'project');

export const projectAssets = {
  token: path.join(assetsDir, 'token.png'),       // 54×54
  banner: path.join(assetsDir, 'banner.png'),     // 1280×853
  media: path.join(assetsDir, 'media.png'),       // 1600×750
  overview: path.join(assetsDir, 'overview.png'), // 752×211
  team: path.join(assetsDir, 'team.png'),         // 260×330
  document: path.join(assetsDir, 'document.pdf'),
};

export interface ProjectBasics {
  title: string;
  description: string;
  softCap: string;
  hardCap: string;
  country: string;
  lockingPeriodDays: string;
  dividend: string;
  estimatedRoi: string;
  payoutFrequency: string;
  tokenName: string;
  tokenShortName: string;
  tokenValueCad: string;
}

export interface ProjectOverview {
  headline: string;
  description: string;
}

export interface ProjectUpdate {
  headline: string;
  description: string;
}

export interface TeamMember {
  firstName: string;
  lastName: string;
  designation: string;
  bio: string;
}

export interface Milestone {
  headline: string;
  status: string;
  description: string;
}

export interface Faq {
  question: string;
  answer: string;
}

/**
 * Multi-step Create Project wizard under Project Management.
 * Steps mirror the recorded issuer flow: basics → overview → updates →
 * team → milestone → FAQ → documents.
 */
export class CreateProjectPage {
  readonly title: Locator;
  readonly softCap: Locator;
  readonly hardCap: Locator;
  readonly lockingPeriod: Locator;
  readonly dividend: Locator;
  readonly estimatedRoi: Locator;
  readonly tokenName: Locator;
  readonly tokenShortName: Locator;
  readonly tokenValue: Locator;
  readonly save: Locator;
  readonly next: Locator;
  readonly publish: Locator;
  readonly editors: Locator;

  constructor(private readonly page: Page) {
    this.title = page.getByRole('textbox', { name: 'Title *' });
    this.softCap = page.getByRole('textbox', { name: 'Soft Cap *' });
    this.hardCap = page.getByRole('textbox', { name: 'Hard Cap *' });
    this.lockingPeriod = page.getByRole('textbox', { name: /Enter Locking Period/i });
    this.dividend = page.getByRole('textbox', { name: 'Dividend' });
    this.estimatedRoi = page.getByRole('textbox', { name: /Enter Estimated ROI/i });
    this.tokenName = page.getByRole('textbox', { name: 'Enter token name' });
    this.tokenShortName = page.getByRole('textbox', { name: 'Enter short name' });
    this.tokenValue = page.getByRole('textbox', { name: /Enter token value in CA\$\(CAD\)/i });
    this.save = page.getByRole('button', { name: 'Save', exact: true });
    this.next = page.getByRole('button', { name: 'Next', exact: true });
    this.publish = page.getByRole('button', { name: 'Publish', exact: true });
    this.editors = page.locator('.ql-editor');
  }

  async openCreateForm(createButton: Locator): Promise<void> {
    await createButton.click();
    await this.title.waitFor({ state: 'visible', timeout: 15_000 });
  }

  /** Rich-text body — Quill needs click + fill on `.ql-editor`. */
  async fillEditor(text: string, index = 0): Promise<void> {
    const editor = this.editors.nth(index);
    await editor.click();
    await editor.fill(text);
  }

  private ordinal(day: number): string {
    const j = day % 10;
    const k = day % 100;
    if (j === 1 && k !== 11) return `${day}st`;
    if (j === 2 && k !== 12) return `${day}nd`;
    if (j === 3 && k !== 13) return `${day}rd`;
    return `${day}th`;
  }

  /** Match react-datepicker time labels: "4:55 PM" (no leading zero on hour). */
  private formatTime12(date: Date): string {
    let hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${hours}:${String(minutes).padStart(2, '0')} ${ampm}`;
  }

  private formatDateTime(date: Date): string {
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${date.getFullYear()} ${this.formatTime12(date)}`;
  }

  /**
   * Pick a date/time without hanging on the calendar.
   * App format is DD/MM/YYYY h:mm aa (e.g. 16/07/2026 4:55 PM).
   */
  async pickDate(textboxName: string | RegExp, date: Date): Promise<void> {
    const field = this.page.getByRole('textbox', { name: textboxName });
    if (!(await field.isVisible().catch(() => false))) return;

    await field.scrollIntoViewIfNeeded().catch(() => {});
    await field.click();

    const day = date.getDate();
    const timeLabel = this.formatTime12(date);

    // Day grid
    const dayCell = this.page
      .locator(
        '.react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--disabled)',
      )
      .filter({ hasText: new RegExp(`^${day}$`) })
      .first();

    if (await dayCell.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await dayCell.click();
    }

    // Prefer the exact time (start = now + 20 min). Never click disabled 12:00 AM.
    const timeItem = this.page
      .locator('.react-datepicker__time-list-item:not(.react-datepicker__time-list-item--disabled)')
      .filter({ hasText: new RegExp(`^${timeLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
      .first();

    if (await timeItem.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await timeItem.scrollIntoViewIfNeeded().catch(() => {});
      await timeItem.click({ force: true });
    } else {
      // Scroll the time list and retry once
      const list = this.page.locator('.react-datepicker__time-list');
      if (await list.isVisible().catch(() => false)) {
        await timeItem.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
        if (await timeItem.isVisible({ timeout: 1_000 }).catch(() => false)) {
          await timeItem.click({ force: true });
        }
      }
    }

    // Close leftover popup so End Date / Soft Cap are clickable.
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.page.locator('.react-datepicker').waitFor({ state: 'hidden', timeout: 2_000 }).catch(() => {});
    if (await this.page.locator('.react-datepicker').isVisible().catch(() => false)) {
      await this.title.click().catch(() => {});
    }

    const value = await field.inputValue().catch(() => '');
    if (!value?.trim() || !value.includes(':')) {
      await field.fill(this.formatDateTime(date));
      await this.page.keyboard.press('Escape').catch(() => {});
    }
  }

  async selectCountry(country: string): Promise<void> {
    await this.page.locator('.project-mgmt-rs__input-container').click();
    const option = this.page.getByRole('option', { name: country, exact: true });
    await option.waitFor({ state: 'visible', timeout: 10_000 });
    await option.click();
  }

  /** Bootstrap "Default select example" — recorded option id for the test env. */
  async selectDefaultCategory(optionValue = '66d6f7add8af9569bf12115d'): Promise<void> {
    await this.page.getByLabel('Default select example').selectOption(optionValue);
  }

  /** Must stay marked Yes — required on the basics step. */
  async selectInvestFromAnyRegion(): Promise<void> {
    const section = this.page
      .locator('div, fieldset, section, .form-group, .mb-3')
      .filter({ hasText: /Can invest from any region/i })
      .first();

    await section.scrollIntoViewIfNeeded().catch(() => {});

    const yesRadio = section.getByRole('radio', { name: /^Yes$/i })
      .or(section.locator('input[type="radio"][value="Yes"], input[type="radio"][value="yes"], input[type="radio"][value="true"]'))
      .or(section.locator('label').filter({ hasText: /^Yes$/i }));

    if (await yesRadio.first().isVisible().catch(() => false)) {
      await yesRadio.first().check({ force: true }).catch(async () => {
        await yesRadio.first().click({ force: true });
      });
      return;
    }

    // Scoped Yes only — never page.getByText('Yes') (that hits Reserve Token).
    const yesInSection = section.getByText(/^Yes$/i).first();
    if (await yesInSection.isVisible().catch(() => false)) {
      await yesInSection.click();
    }
  }

  /**
   * If Reserve Token / Company Share is Yes, the extra amount field appears and
   * is required — fill a small amount. If still on No, leave it alone.
   */
  async fillReserveFieldsIfNeeded(): Promise<void> {
    const reserveInput = this.page
      .getByPlaceholder(/Enter reserve token/i)
      .or(this.page.getByRole('textbox', { name: /reserve token/i }));

    if (await reserveInput.first().isVisible().catch(() => false)) {
      await reserveInput.first().fill('100');
    }

    const shareInput = this.page
      .getByPlaceholder(/Enter company share/i)
      .or(this.page.getByRole('textbox', { name: /company share/i }));

    if (await shareInput.first().isVisible().catch(() => false)) {
      await shareInput.first().fill('10');
    }
  }

  /**
   * Upload without opening the native OS file dialog (that hangs headed runs).
   * Prefer a hidden `input[type=file]` matched by accessible name / nearby text;
   * if the UI only exposes a clickable "+ Add", intercept the FileChooser instead.
   */
  async uploadFile(matcher: string | RegExp, filePath: string): Promise<void> {
    const byLabel = this.page.getByLabel(matcher);
    if ((await byLabel.count()) > 0) {
      await byLabel.first().setInputFiles(filePath);
      await dismissDialogIfPresent(this.page);
      return;
    }

    const nearText = this.page
      .locator('div, label, section, li')
      .filter({ hasText: matcher })
      .locator('input[type="file"]');
    if ((await nearText.count()) > 0) {
      await nearText.first().setInputFiles(filePath);
      await dismissDialogIfPresent(this.page);
      return;
    }

    const addNear = this.page
      .locator('div, label, section, li')
      .filter({ hasText: matcher })
      .getByText('+ Add')
      .first();

    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser', { timeout: 10_000 }),
      addNear.click(),
    ]);
    await chooser.setFiles(filePath);
    await dismissDialogIfPresent(this.page);
  }

  async uploadBasicsImages(): Promise<void> {
    // Labels from the create form (token / banner / photos+videos).
    await this.uploadFile(/54\s*[×x]\s*54/i, projectAssets.token);
    await this.uploadFile(/1280\s*[×x]\s*853/i, projectAssets.banner);
    await this.uploadFile(/1600\s*[×x]\s*750|photos and videos|JPG,\s*PNG,\s*Video File/i, projectAssets.media);
  }

  async saveAndConfirm(): Promise<void> {
    await waitForNoDialog(this.page);
    await this.save.click();
    // Success modal can land *after* the stepper advances (Overview → Updates).
    await confirmSuccessDialog(this.page, { timeout: 15_000 });
    await clearSuccessModals(this.page, { settleMs: 4_000 });
  }

  async nextAndConfirm(): Promise<void> {
    await waitForNoDialog(this.page);
    await this.next.click();
    await clearSuccessModals(this.page, { settleMs: 1_500 });
  }

  /**
   * Save + OK (modal must be gone), then Next only if the next-step CTA
   * is not already on screen.
   */
  async saveThenGoTo(nextStepButton: RegExp): Promise<void> {
    await this.saveAndConfirm();
    await waitForNoDialog(this.page);

    const marker = this.page.getByRole('button', { name: nextStepButton });
    if (await marker.isVisible({ timeout: 2_000 }).catch(() => false)) return;

    await this.nextAndConfirm();
    await waitForNoDialog(this.page);
  }

  async publishAndConfirm(): Promise<void> {
    await waitForNoDialog(this.page);
    await this.publish.waitFor({ state: 'visible', timeout: 15_000 });
    await this.publish.click({ timeout: 30_000 });
    await confirmSuccessDialog(this.page, { timeout: 15_000 });
    await clearSuccessModals(this.page, { settleMs: 3_000 });
  }

  /**
   * Documents last screen only:
   * Clear upload modal → Save → OK → Publish
   */
  async saveThenPublish(): Promise<void> {
    // "Document Uploaded" modals from the PDF uploads must be gone first.
    await clearSuccessModals(this.page, { settleMs: 5_000 });
    await waitForNoDialog(this.page);

    // 1) Save
    await this.save.scrollIntoViewIfNeeded().catch(() => {});
    await this.save.click({ force: true });

    // 2) Modal → OK
    await confirmSuccessDialog(this.page, { timeout: 15_000 });
    await clearSuccessModals(this.page, { settleMs: 3_000 });
    await waitForNoDialog(this.page);

    // 3) Publish
    await this.publish.scrollIntoViewIfNeeded().catch(() => {});
    await this.publish.waitFor({ state: 'visible', timeout: 15_000 });
    await this.publish.click({ timeout: 30_000 });
    await confirmSuccessDialog(this.page, { timeout: 15_000 }).catch(async () => {
      await clearSuccessModals(this.page, { settleMs: 2_000 });
    });
    await waitForNoDialog(this.page);
  }

  async fillBasics(data: ProjectBasics): Promise<void> {
    await this.title.fill(data.title);
    await this.fillEditor(data.description);

    // Start must be at least ~20 minutes ahead of now (app validation).
    const start = new Date(Date.now() + 20 * 60_000);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    await this.pickDate('Start Date *', start);
    await this.pickDate('End Date *', end);

    await this.softCap.fill(data.softCap);
    await this.hardCap.fill(data.hardCap);
    await this.selectCountry(data.country);
    await this.selectDefaultCategory();
    await this.selectInvestFromAnyRegion();

    await this.lockingPeriod.fill(data.lockingPeriodDays);
    await this.dividend.fill(data.dividend);
    await this.estimatedRoi.fill(data.estimatedRoi);
    await this.page.locator('select[name="estimatedString"]').selectOption(data.payoutFrequency);

    await this.tokenName.fill(data.tokenName);
    await this.tokenShortName.fill(data.tokenShortName);
    await this.tokenValue.fill(data.tokenValueCad);

    await this.fillReserveFieldsIfNeeded();
    await this.uploadBasicsImages();
  }

  async fillOverview(data: ProjectOverview): Promise<void> {
    // Project Info success modal must be gone or "+ Add New Overview" never opens.
    await waitForNoDialog(this.page);

    const addOverview = this.page.getByRole('button', { name: /\+?\s*Add New Overview/i });
    await addOverview.waitFor({ state: 'visible', timeout: 15_000 });
    await addOverview.click();

    const headline = this.page.getByRole('textbox', { name: /Headline/i });
    await headline.waitFor({ state: 'visible', timeout: 15_000 });
    await headline.fill(data.headline);
    await this.fillEditor(data.description);

    // Overview image must be exactly 752×211 (wrong size → rejected → "Image is required").
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.uploadFile(/752\s*[×x]\s*211|Dimensions of the image should be/i, projectAssets.overview);
    await clearSuccessModals(this.page, { settleMs: 1_500 });
    await dismissDialogIfPresent(this.page);
  }

  async fillUpdates(data: ProjectUpdate): Promise<void> {
    // "Project overview saved." often still covers this step — clear it first.
    await clearSuccessModals(this.page, { settleMs: 5_000 });
    await waitForNoDialog(this.page);

    const add = this.page.getByRole('button', { name: /\+?\s*Add New Updates/i });
    await add.waitFor({ state: 'visible', timeout: 15_000 });
    await add.click();

    await this.page.getByRole('textbox', { name: /Headline/i }).waitFor({ state: 'visible', timeout: 10_000 });
    await this.page.getByRole('textbox', { name: /Headline \*/i }).or(this.page.getByRole('textbox', { name: /Headline/i })).first().fill(data.headline);
    await this.fillEditor(data.description);
  }

  async fillTeamMember(data: TeamMember): Promise<void> {
    await clearSuccessModals(this.page, { settleMs: 3_000 });
    await waitForNoDialog(this.page);

    const add = this.page.getByRole('button', { name: /\+?\s*Add New Team Member/i });
    await add.waitFor({ state: 'visible', timeout: 15_000 });
    await add.click();

    await this.page.getByRole('textbox', { name: 'First Name *' }).fill(data.firstName);
    await this.page.getByRole('textbox', { name: 'Last Name *' }).fill(data.lastName);
    await this.page.getByRole('textbox', { name: 'Designation *' }).fill(data.designation);
    await this.fillEditor(data.bio);

    // Team image must be exactly 260×330.
    await this.uploadFile(/260\s*[×x*]\s*330|Image \*.*JPG,\s*PNG|JPG,\s*PNG only/i, projectAssets.team);
    await clearSuccessModals(this.page, { settleMs: 1_500 });
    await dismissDialogIfPresent(this.page);
  }

  async fillMilestone(data: Milestone): Promise<void> {
    await clearSuccessModals(this.page, { settleMs: 3_000 });
    await waitForNoDialog(this.page);

    const add = this.page.getByRole('button', { name: /\+?\s*Add New Milestone/i });
    await add.waitFor({ state: 'visible', timeout: 15_000 });
    await add.click();

    await this.page.getByRole('textbox', { name: 'Headline *' }).fill(data.headline);

    const end = new Date(Date.now() + 3 * 24 * 60_000);
    await this.pickDate('End Date *', end);

    await this.page.getByLabel('Milestone status *').selectOption(data.status);
    await this.fillEditor(data.description);
  }

  async fillFaq(data: Faq): Promise<void> {
    await clearSuccessModals(this.page, { settleMs: 3_000 });
    await waitForNoDialog(this.page);

    const add = this.page.getByRole('button', { name: /\+?\s*Add New FAQ/i });
    await add.waitFor({ state: 'visible', timeout: 15_000 });
    await add.click();

    await this.page.getByRole('textbox', { name: 'Question *' }).fill(data.question);
    await this.fillEditor(data.answer);
  }

  /**
   * Documents step: upload both required PDFs (Offering Memorandum +
   * Subscription Agreement). Dismisses each "Document Uploaded" OK.
   */
  async uploadDocuments(filePath = projectAssets.document): Promise<void> {
    await clearSuccessModals(this.page, { settleMs: 2_000 });
    await this.page.getByText(/Document Submission|Offering Memorandum/i).first().waitFor({
      state: 'visible',
      timeout: 15_000,
    });

    const inputs = this.page.locator('input[type="file"]');
    await inputs.first().waitFor({ state: 'attached', timeout: 10_000 });

    const count = await inputs.count();
    const slots = Math.min(count, 2);
    for (let i = 0; i < slots; i++) {
      await inputs.nth(i).setInputFiles(filePath);
      // Each upload shows "Document uploaded successfully" — click OK.
      await confirmSuccessDialog(this.page, { timeout: 10_000 }).catch(async () => {
        await clearSuccessModals(this.page, { settleMs: 2_000 });
      });
      await waitForNoDialog(this.page);
    }

    const subRequired = this.page
      .locator('div, section')
      .filter({ hasText: /Subscription Agreement/i })
      .getByText(/This field is required/i);
    if (await subRequired.isVisible().catch(() => false)) {
      await inputs.nth(1).setInputFiles(filePath);
      await confirmSuccessDialog(this.page, { timeout: 10_000 }).catch(async () => {
        await clearSuccessModals(this.page, { settleMs: 2_000 });
      });
      await waitForNoDialog(this.page);
    }

    // Ensure no leftover upload modal before Save/Publish.
    await clearSuccessModals(this.page, { settleMs: 3_000 });
    await waitForNoDialog(this.page);
  }
}
