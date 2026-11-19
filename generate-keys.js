
const crypto = require("node:crypto");
const fs = require("node:fs");

fs.mkdirSync("./secrets", { recursive: true });

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,

  publicKeyEncoding: {
    type: "spki",
    format: "pem",
  },

  privateKeyEncoding: {
    type: "pkcs8",
    format: "pem",
  },
});

fs.writeFileSync("./secrets/private.pem", privateKey);
fs.writeFileSync("./secrets/public.pem", publicKey);

console.log("RSA keys generated successfully!");
