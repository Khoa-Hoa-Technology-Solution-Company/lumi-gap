import "../src/config/load-env.js";
import { disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { retireLegacyAffiliationRequests } from "../src/modules/academic-profiles/legacy-affiliation-retirement.service.js";

/** One-off, idempotent: retires pending legacy affiliation/student requests without approving them. */
const result = await retireLegacyAffiliationRequests();
console.log(`Retired ${result.retired} legacy affiliation request(s): ${result.recognised} recognised from a verified institutional email, ${result.reset} reset to self-declared. Nothing was approved.`);
await disconnectPostgres();
