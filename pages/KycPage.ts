import { expect, type Locator, type Page } from '@playwright/test';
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
 * The investor questionnaire's first step.
 *
 * Name, email and phone arrive pre-filled from the account and render
 * `disabled` - they are identity, fixed at signup - so they are deliberately
 * absent here. Only the fields the form actually leaves editable are modelled.
 */
export interface InvestorBasicInfo {
  title: string;
  citizenship: string;
  province: string;
  city: string;
  streetNumber: string;
  streetName: string;
  postalCode: string;
  dateOfBirth: string;
}

export const investorBasicInfo = (overrides: Partial<InvestorBasicInfo> = {}): InvestorBasicInfo => ({
  title: 'Mr.',
  citizenship: 'Canada',
  province: 'Ontario',
  city: 'Toronto',
  streetNumber: '130',
  streetName: 'Queens Quay East',
  postalCode: 'M5A0P6',
  dateOfBirth: '01/01/1990',
  ...overrides,
});

/**
 * The steps of the investor questionnaire, in order.
 *
 * Taken from the app's own wizard definition. Each step carries
 * `enabled: progress.stepCompleted >= n`, so the stepper is gated on progress
 * recorded server-side: a step cannot be opened until the one before it has
 * actually been saved. That is why these have to be driven in order, and why
 * `investorStep()` below is a useful assertion - a step turning from disabled
 * to enabled is the app confirming the previous one landed.
 *
 * Company investors get a different, shorter wizard (Company Basic Information
 * and Board Members & Directors Validation in place of steps 2, 4 and 5).
 */
export const INVESTOR_STEPS = [
  'Basic Information',
  'Marital Status',
  'Nominee Information',
  'Income Details',
  'Investor Profile',
  'User Declaration',
  'Paperwork',
] as const;

export type InvestorStep = (typeof INVESTOR_STEPS)[number];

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

  // ---------------------------------------------------------------------
  // The investor questionnaire (see INVESTOR_STEPS)
  // ---------------------------------------------------------------------

  /**
   * A step in the questionnaire's left-hand stepper.
   *
   * These render as buttons that are `disabled` until the server records the
   * previous step as complete, which makes them the honest check that a step
   * saved - better than a success toast, which is transient.
   */
  investorStep(label: InvestorStep): Locator {
    return this.page.getByRole('button', { name: label, exact: true });
  }

  /** The questionnaire's own Next; unlike the business form's, it has no id. */
  get investorNext(): Locator {
    return this.page.getByRole('button', { name: 'Next', exact: true });
  }

  /**
   * Step 1, Basic Information.
   *
   * The address and citizenship controls are react-selects with stable ids on
   * this form (unlike the business form's, which are addressed by DOM order).
   * The date of birth opens a datepicker that overlays the fields below it, so
   * it is typed and then dismissed with Escape.
   */
  async fillInvestorBasicInformation(info: InvestorBasicInfo): Promise<void> {
    await this.page.locator('#kyc-field-title').waitFor({ state: 'visible' });
    await this.selectTitle(info.title);

    await this.selectKycOption('kyc-field-country', info.citizenship);
    await this.selectKycOption('kyc-field-province', info.province);
    await this.selectKycOption('kyc-field-city', info.city);

    await this.page.fill('#kyc-street-number', info.streetNumber);
    await this.page.fill('#kyc-street-name', info.streetName);
    await this.page.fill('#kyc-postal-code', info.postalCode);

    // The country calling code and phone number are carried over from the
    // account and rendered read-only, so there is nothing to choose here.

    await this.page.fill('#kyc-dob', info.dateOfBirth);
    await this.page.keyboard.press('Escape');

    // Declarations: not US tax liable, and not a PEP / insider / informed person.
    await this.page.locator('#tax').check();
    await this.page.locator('#pep-option2').check();
    await this.page.locator('#cOption2').check();
    await this.page.locator('#mOption2').check();
  }

  /**
   * Pick the Title, by resolving the option's real `value` from its text.
   *
   * Neither shortcut works here: `selectOption('Mr.')` matches on value, and
   * the values are not the visible text; `{ label: 'Mr.' }` needs an exact
   * match and the labels carry surrounding whitespace. Both select nothing at
   * all, and the only symptom is "Title is required" from the save two steps
   * later - so resolve the value and assert it took.
   */
  private async selectTitle(title: string): Promise<void> {
    const select = this.page.locator('#kyc-field-title');
    const value = await select
      .locator('option')
      .filter({ hasText: title })
      .first()
      .getAttribute('value');

    if (!value) throw new Error(`the Title dropdown has no option matching "${title}"`);

    await select.selectOption(value);
    await expect(select).toHaveValue(value);
  }

  /** A react-select on the questionnaire, addressed by its own id. */
  private async selectKycOption(id: string, value: string): Promise<void> {
    const input = this.page.locator(`#${id}`);
    await input.click();
    await input.fill(value);
    const option = this.page.locator('.kyc-rs__option, [class*="__option"]').first();
    await option.waitFor({ state: 'visible' });
    await option.click();
  }

  /**
   * Advance the questionnaire, returning the dialog the save raises.
   *
   * Throws rather than returning silently when nothing happens: a Next that
   * neither saves nor complains is the failure mode this form actually has, and
   * a bare timeout further down the test would not name it.
   */
  async submitInvestorStep(): Promise<string> {
    await this.investorNext.click();

    if (await appears(swal(this.page), 30_000)) {
      const text = (await swal(this.page).innerText()).trim();
      await confirmDialog(this.page);
      return text;
    }

    const errors = await this.validationErrors();
    throw new Error(
      errors.length
        ? `the step did not submit; validation errors: ${errors.join(' | ')}`
        : 'the step produced neither a dialog nor a validation error',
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
