// Signs dist/index.json with the private key in REGISTRY_SIGNING_KEY.
import { readFileSync, writeFileSync } from "node:fs";
import { sign } from "node:crypto";

const key = process.env.REGISTRY_SIGNING_KEY;
if (!key) throw new Error("REGISTRY_SIGNING_KEY is not set");
writeFileSync("dist/index.json.sig", sign("sha256", readFileSync("dist/index.json"), key).toString("base64"));
