import 'dotenv/config';

/**
 * Read a required value from .env. Without this, a missing variable arrives as
 * `undefined` and gets typed into a form field, and the test fails much later
 * with a confusing validation error instead of naming what is missing.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. Add it to .env`);
  }
  return value;
}

export const env = {
  get issuerEmail(): string {
    return required('ISSUER_EMAIL');
  },
  get issuerPassword(): string {
    return required('ISSUER_PASSWORD');
  },
  get testOtp(): string {
    return required('TEST_OTP');
  },
  get baseUrl(): string {
    return process.env.BASE_URL ?? 'https://development.almabrook.ca';
  },
};
