import fs from "node:fs";
import { importSPKI, jwtVerify } from "jose";

const publicKeyPath = process.env.JWT_PUBLIC_KEY_PATH;

if (!publicKeyPath) {
  throw new Error("JWT_PUBLIC_KEY_PATH is not configured");
}

// Load and import the public key once when the service starts.
const publicKeyPem = fs.readFileSync(publicKeyPath, "utf8");

const publicKeyPromise = importSPKI(publicKeyPem, "RS256");

const requireAuth = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Access token is required",
      });
    }

    const token = authorization.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Invalid authorization header",
      });
    }

    const publicKey = await publicKeyPromise;

    const { payload } = await jwtVerify(token, publicKey, {
      algorithms: ["RS256"],
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
    });

    if (!payload.sub || typeof payload.sub !== "string") {
      return res.status(401).json({
        success: false,
        message: "Invalid token payload",
      });
    }

    // Attach authenticated user information to the request.
    req.user = {
      id: payload.sub,
      jti: payload.jti,
    };
    req.userId = payload.sub;

    next();
  } catch (error) {
    if (error.code === "ERR_JWT_EXPIRED") {
      return res.status(401).json({
        success: false,
        message: "Access token expired",
      });
    }

    return res.status(401).json({
      success: false,
      message: "Invalid or expired access token",
    });
  }
};

export default requireAuth;
