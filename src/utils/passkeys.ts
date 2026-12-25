import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";

export type AdminKey = {
  id: string;
  publicKey: string;
  counter: number;
  name: string;
};

export function randomCode() {
  return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
}

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return isoBase64URL.fromBuffer(new Uint8Array(bytes));
}

export function createOptions(rpID: string, keys: AdminKey[]) {
  return generateRegistrationOptions({
    rpID,
    rpName: "Email to RSS",
    userName: "Admin",
    timeout: 120000,
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    excludeCredentials: keys.map(({ id }) => ({ id })),
    supportedAlgorithmIDs: [-7, -257],
  });
}

export function signOptions(rpID: string, keys: AdminKey[]) {
  return generateAuthenticationOptions({
    rpID,
    timeout: 120000,
    userVerification: "required",
    allowCredentials: keys.map(({ id }) => ({ id })),
  });
}

function verification(origin: string, challenge: string) {
  return {
    expectedRPID: new URL(origin).hostname,
    expectedOrigin: origin,
    expectedChallenge: challenge,
    requireUserVerification: true,
  };
}

export async function registerKey(
  origin: string,
  challenge: string,
  response: RegistrationResponseJSON,
  name: string,
): Promise<AdminKey | null> {
  const result = await verifyRegistrationResponse({
    ...verification(origin, challenge),
    response,
    supportedAlgorithmIDs: [-7, -257],
  }).catch(() => null);
  if (!result?.verified) return null;
  const { id, publicKey, counter } = result.registrationInfo.credential;
  return { id, publicKey: isoBase64URL.fromBuffer(publicKey), counter, name };
}

export async function verifyKey(
  origin: string,
  challenge: string,
  response: AuthenticationResponseJSON,
  keys: AdminKey[],
): Promise<AdminKey | null> {
  const key = keys.find((k) => k.id === response.id);
  if (!key) return null;
  const result = await verifyAuthenticationResponse({
    ...verification(origin, challenge),
    response,
    credential: {
      id: key.id,
      publicKey: isoBase64URL.toBuffer(key.publicKey),
      counter: key.counter,
    },
  }).catch(() => null);
  if (!result?.verified) return null;
  return { ...key, counter: result.authenticationInfo.newCounter };
}
