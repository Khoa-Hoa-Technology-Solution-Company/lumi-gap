import "../src/config/load-env.js";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { conferenceService } from "../src/modules/conferences/conference.service.js";

/**
 * Imports the starter conference catalogue (src/modules/conferences/conference.starter-catalogue.ts).
 * Same as the admin "Import starter catalogue" button: existing slugs are never overwritten.
 */
export async function seedConferences(): Promise<{ created: number; skipped: number }> {
  return conferenceService.importStarter(undefined);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seedConferences()
    .then(({ created, skipped }) => console.log(`Conferences seeded: ${created} created, ${skipped} already present.`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(disconnectPostgres);
}
