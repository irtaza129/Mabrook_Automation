import type { Page } from '@playwright/test';
import { SignupPage, newUser, type NewUser } from '../pages/SignupPage';
import { LoginPage } from '../pages/LoginPage';
import { Yopmail } from '../pages/Yopmail';
import { env } from './env';

/**
 * Register a brand-new account and activate it via the emailed link, without
 * signing in.
 *
 * Password recovery only needs the account to *exist*, and skipping the login
 * saves an OTP round-trip on every test that does not need a session.
 *
 * `mailPage` must be a separate tab: Yopmail is a different origin.
 */
export async function registerAndActivate(page: Page, mailPage: Page): Promise<NewUser> {
  const user = newUser();

  const signup = new SignupPage(page);
  await signup.goto();
  await signup.register(user, env.testOtp);
  await signup.confirmAccountCreated();

  const mailbox = new Yopmail(mailPage);
  await mailbox.open(Yopmail.inboxOf(user.email));
  const link = await mailbox.waitForActivationLink();
  await page.goto(link, { waitUntil: 'domcontentloaded' });

  return user;
}

/**
 * Register a brand-new account, activate it via the emailed link, and log in.
 *
 * KYC is single-use per account - once a user starts it, the profile menu stops
 * offering "Start KYC" - so every KYC test has to onboard its own user rather
 * than share one.
 */
export async function onboardVerifiedUser(page: Page, mailPage: Page): Promise<NewUser> {
  const user = await registerAndActivate(page, mailPage);

  const login = new LoginPage(page);
  await login.goto();
  await login.login(user.email, user.password, env.testOtp);

  return user;
}
