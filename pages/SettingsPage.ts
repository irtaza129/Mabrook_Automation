import type { Locator, Page } from '@playwright/test';

export type SettingsTab =
  | 'Personal Details'
  | 'Business Details'
  | 'Password and Security'
  | 'Manage Notification';

/**
 * /settings - the issuer's account page.
 *
 * Two things about this page drive the design here:
 *
 * 1. The tabs are react-bootstrap `<Tabs>`, which render `<button role="tab">`.
 *    `getByRole('button')` therefore never matches them - the accessible role
 *    is `tab`, not `button` - and a click on such a locator just times out.
 * 2. Personal Details renders read-only: every field is `disabled` until its
 *    own pencil button is clicked. Filling one without unlocking it first fails
 *    on a disabled element, so `editField()` is the only way in.
 */
export class SettingsPage {
  readonly heading: Locator;
  readonly memberId: Locator;
  readonly update: Locator;
  readonly currentPassword: Locator;
  readonly newPassword: Locator;
  readonly confirmPassword: Locator;
  readonly changePassword: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Settings' });
    this.memberId = page.getByText(/Member ID/);
    this.update = page.getByRole('button', { name: 'Update', exact: true });
    this.currentPassword = page.locator('input[name="currentPassword"]');
    this.newPassword = page.locator('input[name="newPassword"]');
    this.confirmPassword = page.locator('input[name="confirmPassword"]');
    this.changePassword = page.getByRole('button', { name: 'Change Password' });
  }

  async goto(): Promise<void> {
    await this.page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await this.tab('Personal Details').waitFor({ state: 'visible' });
  }

  tab(name: SettingsTab): Locator {
    return this.page.getByRole('tab', { name, exact: true });
  }

  /** The panel of whichever tab is open. */
  get activePane(): Locator {
    return this.page.locator('.tab-pane.active');
  }

  async openTab(name: SettingsTab): Promise<void> {
    await this.tab(name).click();
    await this.page.locator(`.nav-link.active:text-is("${name}")`).waitFor({ state: 'visible' });
  }

  field(id: string): Locator {
    return this.page.locator(`#${id}`);
  }

  /**
   * Unlock a Personal Details field by clicking the pencil beside it.
   *
   * The pencil is a sibling inside the field's own input group and carries no
   * text or accessible name, so it can only be reached by walking there from
   * the input.
   */
  async editField(id: string): Promise<Locator> {
    const input = this.field(id);
    const pencil = input.locator('xpath=./ancestor::*[.//button][1]').locator('button.edit_button');
    await pencil.first().click();
    await input.waitFor({ state: 'visible' });
    return input;
  }

  /** Unlock, clear, retype. */
  async setField(id: string, value: string): Promise<void> {
    const input = await this.editField(id);
    await input.fill(value);
  }

  async valueOf(id: string): Promise<string> {
    return this.field(id).inputValue();
  }

  async isLocked(id: string): Promise<boolean> {
    return this.field(id).isDisabled();
  }

  async submit(): Promise<void> {
    await this.update.click();
  }

  /**
   * The per-notification In App / Email / WhatsApp toggles.
   *
   * Their ids embed the notification's title verbatim ("INAPP_Test API"), so
   * they contain spaces and cannot go through a `#id` selector.
   */
  notificationToggle(channel: 'INAPP' | 'EMAIL' | 'WHATSAPP', title: string): Locator {
    return this.page.locator(`[id="${channel}_${title}"]`);
  }
}
