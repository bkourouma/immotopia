import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { JWTPayload } from '../types/auth-types';
import { env } from '../config/env';

// Validated at startup by src/config/env.ts: no insecure fallback here.
const JWT_SECRET = env.JWT_SECRET;
const ACCESS_TOKEN_EXPIRY = env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'];
const JWT_ALGORITHM: jwt.Algorithm = 'HS256';

/**
 * Generate JWT access token
 * @param payload - JWT payload
 * @returns Signed JWT access token
 */
export function generateAccessToken(
  payload: Omit<JWTPayload, 'iat' | 'exp'>,
  /** `expiresInSeconds` : durée propre à ce jeton (accès support, spec 050). */
  options: { expiresInSeconds?: number } = {}
): string {
  return jwt.sign(payload, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: options.expiresInSeconds ?? ACCESS_TOKEN_EXPIRY,
    issuer: 'immobillier-api',
    audience: 'immobillier-web'
  });
}

/**
 * Generate refresh token (random string, not JWT)
 * @returns Random refresh token string
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Verify JWT access token
 * @param token - JWT access token to verify
 * @returns Decoded JWT payload or null if invalid
 */
export function verifyToken(token: string): JWTPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      // Pinning the algorithm prevents confusion attacks on the verify side.
      algorithms: [JWT_ALGORITHM],
      issuer: 'immobillier-api',
      audience: 'immobillier-web'
    }) as JWTPayload;
    return decoded;
  } catch (error) {
    return null;
  }
}

/**
 * Decode JWT token without verification (for debugging)
 * @param token - JWT token to decode
 * @returns Decoded payload or null if invalid format
 */
export function decodeToken(token: string): JWTPayload | null {
  try {
    return jwt.decode(token) as JWTPayload;
  } catch (error) {
    return null;
  }
}
