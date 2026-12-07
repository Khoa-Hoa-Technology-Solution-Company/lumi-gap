/**
 * Fills the literature coverage of every research direction of a forecast run (spec 2026-12-07 §4.2).
 *
 *   pnpm --filter backend forecast:coverage            # latest completed run, missing lenses only
 *   pnpm --filter backend forecast:coverage --force    # recount every lens
 *   pnpm --filter backend forecast:coverage <runId>
 *
 * Counts on OpenAlex (group_by, cached 7 days) and stops when the daily budget reserved for sync is reached; run it
 * again later to finish. Writes trend_forecast_topics.coverage only.
 */
import { disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import { trendForecastService } from "../src/modules/trends/trend-forecast.service.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const runId = args.find((arg) => !arg.startsWith("--"));
  const result = await trendForecastService.fillCoverage(runId, { force });
  console.log(JSON.stringify(result, null, 2));
  if (result.budgetExhausted) console.log("OpenAlex budget reached: run again later to fill the remaining lenses.");
}

main()
  .then(async () => {
    await disconnectPostgres().catch(() => undefined);
    await disconnectRedis().catch(() => undefined);
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await disconnectPostgres().catch(() => undefined);
    await disconnectRedis().catch(() => undefined);
    process.exit(1);
  });
