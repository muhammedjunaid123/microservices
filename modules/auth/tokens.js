import { createHash, randomBytes, randomUUID } from "node:crypto";

import fs from "node:fs";

import { importPKCS8, importSPKI, SignJWT, jwtVerify } from "jose";

// Short-lived JWT access tokens.
// Auth signs using private key.
// Other services verify using public key.

export function createAccessTokens(config) {
  const privateKeyPem = fs.readFileSync(
    config.JWT_PRIVATE_KEY_PATH || "/run/secrets/jwt_private_key",
    "utf8",
  );

  const privateKeyPromise = importPKCS8(privateKeyPem, "RS256");

  const options = {
    algorithms: ["RS256"],
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  };

  return {
    ttlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,

    async sign(userId) {
      const privateKey = await privateKeyPromise;

      return new SignJWT({})
        .setProtectedHeader({
          alg: "RS256",
          typ: "JWT",
        })
        .setSubject(String(userId))
        .setIssuer(config.JWT_ISSUER)
        .setAudience(config.JWT_AUDIENCE)
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime(`${config.ACCESS_TOKEN_TTL_SECONDS}s`)
        .sign(privateKey);
    },

    // Returns user ID or null if token is invalid/expired.
    async verify(token) {
      try {
        // Verification must use the PUBLIC key.
        const publicKeyPem = fs.readFileSync(
          config.JWT_PUBLIC_KEY_PATH || "/run/secrets/jwt_public_key",
          "utf8",
        );

        const publicKey = await importSPKI(publicKeyPem, "RS256");

        const { payload } = await jwtVerify(token, publicKey, options);

        return typeof payload.sub === "string" ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}

// Long-lived opaque refresh tokens.
// Store only their hashes, never the original tokens.

export function newRefreshToken() {
  const token = randomBytes(32).toString("base64url");

  return {
    token,
    hash: hashRefreshToken(token),
  };
}

export const hashRefreshToken = (token) =>
  createHash("sha256").update(token).digest("hex");
