import path from 'node:path';

/**
 * Where the `setup` project parks the issuer's signed-in session.
 *
 * Git-ignored: it holds a live access token.
 */
export const ISSUER_STATE = path.join(process.cwd(), '.auth', 'jawad.json');
