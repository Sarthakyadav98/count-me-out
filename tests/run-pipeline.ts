import { Database } from "../src/database.ts";
import { clean } from "../src/pipeline/clean.ts";
import { ingest } from "../src/pipeline/ingest.ts";
import { publish, type PublishResult } from "../src/pipeline/publish.ts";
import { dataFolder, type DataFolder } from "./data-folder.ts";

/** Run all three stages on made-up data, as the command line does. */
export async function runPipeline(
  data: DataFolder,
  folders: { privateDir: string; outputDir: string },
): Promise<PublishResult> {
  const db = await Database.open();
  try {
    await ingest(db, dataFolder(data));
    await clean(db);
    return await publish(db, folders.privateDir, folders.outputDir);
  } finally {
    db.close();
  }
}
