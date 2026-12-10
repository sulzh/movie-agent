import { existsSync } from "node:fs";

// Works for both tsx scripts and the compiled CLI. Existing environment wins.
if (existsSync(".env")) process.loadEnvFile(".env");
