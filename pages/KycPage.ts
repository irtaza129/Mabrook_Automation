import type { Locator, Page } from '@playwright/test';
import { appears, confirmDialog, swal, waitForDialog } from '../utils/dialogs';

export type RegistrationCategory = 'Issuer' | 'Investor';

export interface BusinessInfo {
  companyName: string;
  contactNumber: string;
  registration: string;
  addressLine1: string;
  addressLine2: string;
  description: string;
  website: string;
  linkedIn: string;
  country: string;
}

export const businessInfo = (overrides: Partial<BusinessInfo> = {}): BusinessInfo => ({
  companyName: 'QA Automation Test Co',
  contactNumber: '4165551234',
  registration: 'REG-QA-12345',
  addressLine1: '130 Queens Quay East',
  addressLine2: 'Suite 1018',
  description: 'Automated QA test business used to exercise the issuer KYC flow.',
  website: 'https://example.com',
  linkedIn: 'https://www.linkedin.com/company/example',
  country: 'Canada',
  ...overrides,
});

/**
 * The KYC journey, entered from the profile dropdown and run at /pre_kyc.
 *
 * Two wizards run back to back. First the pre-KYC picker:
 *   1. Registration category  (Continue as Issuer / Investor)
 *   2. User type              (a card, e.g. "Issuer Type 0")
 *   3. Permissions            ("Start KYC form")
 * then the "Business Review" form:
 *   1. Personal Information   (pre-filled from the account)
 *   2. Business Information
 *   3. Upload Documents
 *
 * Nearly every transition raises a SweetAlert2 dialog that must be dismissed,
 * or its backdrop silently swallows the next click.
 */
export class KycPage {
  readonly profileMenu: Locator;
  readonly startKyc: Locator;
  readonly agree: Locator;
  readonly userTypeCard: Locator;
  readonly continueBtn: Locator;
  readonly startKycForm: Locator;
  readonly next: Locator;

  // Business Information fields
  readonly companyName: Locator;
  readonly industry: Locator;
  readonly contactNumber: Locator;
  readonly entityType: Locator;
  readonly registration: Locator;
  readonly addressLine1: Locator;
  readonly addressLine2: Locator;
  readonly description: Locator;
  readonly website: Locator;
  readonly linkedIn: Locator;

  constructor(private readonly page: Page) {
    this.profileMenu = page.locator('#dropdownBasic');
    this.startKyc = page.getByRole('button', { name: /Start KYC/i }).or(page.getByText('Start KYC', { exact: true }));
    this.agree = page.locator('.modal.show button', { hasText: 'I Agree' });
    this.userTypeCard = page.locator('button.kyc-user-type-card');
    this.continueBtn = page.getByRole('button', { name: 'Continue', exact: true });
    this.startKycForm = page.getByRole('button', { name: 'Start KYC form' });
    this.next = page.locator('#Next');

    this.companyName = page.locator('#companyName');
    this.industry = page.locator('#industry');
    this.contactNumber = page.locator('#number');
    this.entityType = page.locator('#type');
    this.registration = page.locator('#businessRegistration');
    this.addressLine1 = page.locator('#streetName');
    this.addressLine2 = page.locator('#streetNumber');
    this.description = page.locator('#description');
    this.website = page.locator('#webSite');
    this.linkedIn = page.locator('#linkedIn');
  }

  /** Profile dropdown -> "Start KYC" -> the "Are you ready for KYC?" intro. */
  async open(): Promise<void> {
    await this.profileMenu.click();
    await this.startKyc.first().click();
    await this.agree.waitFor({ state: 'visible' });
  }

  /** Accept the "Are you ready for KYC?" intro modal. */
  async acceptIntro(): Promise<void> {
    await this.agree.click();
    await this.page.locator('.modal.show').waitFor({ state: 'hidden' }).catch(() => {});
  }

  /** Step 1: pick Issuer or Investor, then accept the disclaimer it raises. */
  async chooseCategory(category: RegistrationCategory): Promise<void> {
    await this.page.getByRole('button', { name: `Continue as ${category}` }).click();
    // A disclaimer checkbox gates the Confirm button.
    const disclaimer = this.page.locator('input[type=checkbox]').last();
    await disclaimer.check();
    await this.page.getByRole('button', { name: 'Confirm', exact: true }).click();
  }

  /** Step 2: choose the user-type card (Continue stays disabled until one is). */
  async chooseUserType(): Promise<string> {
    const card = this.userTypeCard.first();
    await card.waitFor({ state: 'visible' });
    const label = (await card.innerText()).replace(/\n+/g, ' - ').trim();
    await card.click();
    await this.continueBtn.click();
    return label;
  }

  /** Step 3: permissions summary -> open the Business Review form. */
  async openKycForm(): Promise<void> {
    await this.startKycForm.waitFor({ state: 'visible' });
    await this.startKycForm.click();
  }

  /**
   * Business Review step 1. The fields are pre-filled from the account, so this
   * only advances - and clears the "Personal information save successfully"
   * dialog that follows, which otherwise blocks the Business Information form.
   */
  async submitPersonalInformation(): Promise<string | null> {
    await this.next.waitFor({ state: 'visible' });
    await this.next.click();
    if (!(await appears(swal(this.page), 20_000))) return null;
    const text = (await swal(this.page).innerText()).trim();
    await confirmDialog(this.page);
    return text;
  }

  /**
   * Business Review step 2.
   *
   * Order matters: choosing a react-select re-renders the group and wipes the
   * contact number, so the plain inputs are filled after the dropdowns.
   */
  async fillBusinessInformation(info: BusinessInfo): Promise<void> {
    await this.companyName.waitFor({ state: 'visible' });
    await this.companyName.fill(info.companyName);
    await this.industry.selectOption({ index: 1 });
    await this.entityType.selectOption('Corporation');

    // Two react-selects in DOM order: Country Code, then Country.
    await this.selectReactOption(0, info.country);
    await this.selectReactOption(1, info.country);

    await this.contactNumber.fill(info.contactNumber);
    await this.registration.fill(info.registration);
    await this.addressLine1.fill(info.addressLine1);
    await this.addressLine2.fill(info.addressLine2);
    await this.description.fill(info.description);
    await this.website.fill(info.website);
    await this.linkedIn.fill(info.linkedIn);
  }

  /**
   * The country dropdowns are react-selects whose element ids are generated at
   * mount time (react-select-4, -5, ...) and shift with the page, so address
   * them by DOM order and pick from the menu by its `kyc-rs` class prefix.
   */
  private async selectReactOption(index: number, value: string): Promise<void> {
    const input = this.page.locator('input[id^="react-select-"]').nth(index);
    await input.waitFor({ state: 'attached' });
    await input.click();
    await input.fill(value);
    const option = this.page.locator('.kyc-rs__option').first();
    await option.waitFor({ state: 'visible' });
    await option.click();
  }

  /**
   * Submit Business Information and return whatever dialog comes back.
   *
   * If no dialog appears the form did not submit at all - almost always inline
   * validation - so report those messages rather than a bare timeout.
   */
  async submitBusinessInformation(): Promise<string> {
    await this.next.click();
    if (await appears(swal(this.page), 30_000)) {
      // Left on screen so callers can screenshot it as evidence.
      return (await swal(this.page).innerText()).trim();
    }
    const errors = await this.validationErrors();
    throw new Error(
      errors.length
        ? `Business Information did not submit; validation errors: ${errors.join(' | ')}`
        : 'Business Information produced neither a dialog nor a validation error',
    );
  }

  /** Inline field errors currently shown on the form. */
  async validationErrors(): Promise<string[]> {
    return this.page
      .locator('.text-danger, .invalid-feedback, .error-message')
      .allInnerTexts()
      .then((all) => all.map((t) => t.trim()).filter((t) => t && t !== '*'));
  }
}
