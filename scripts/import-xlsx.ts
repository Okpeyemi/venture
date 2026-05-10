#!/usr/bin/env node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import { runImport } from '@/lib/importer/pipeline';

const program = new Command();

program
  .name('import-xlsx')
  .description('Import an investor xlsx into the venture-app DB.')
  .argument('<files...>', 'one or more xlsx file paths')
  .option('--force', 'reimport even if file_hash matches an existing batch', false)
  .action(async (files: string[], opts: { force: boolean }) => {
    const totalStart = Date.now();

    for (const file of files) {
      const abs = path.resolve(process.cwd(), file);
      if (!existsSync(abs)) {
        console.error(`✗ File not found: ${abs}`);
        process.exitCode = 1;
        continue;
      }

      console.log(`\n→ ${path.basename(abs)}`);
      const start = Date.now();
      let rowsParsed = 0;
      let upsertText = '';
      let embedText = '';

      for await (const evt of runImport(abs, { force: opts.force })) {
        switch (evt.type) {
          case 'started':
            console.log(`  batch ${evt.batchId.slice(0, 8)}… created`);
            break;
          case 'parse-progress':
            rowsParsed = evt.rowsParsed;
            process.stdout.write(`\r  parsing… ${rowsParsed.toLocaleString()} rows`);
            break;
          case 'upsert-progress':
            upsertText = `  upsert ${evt.processed}/${evt.total} (ins ${evt.stats.inserted}, upd ${evt.stats.updated}, skip ${evt.stats.skipped})`;
            process.stdout.write(`\r${upsertText}`);
            break;
          case 'embed-progress':
            embedText = `  embed ${evt.done}/${evt.total} (failed ${evt.failed})`;
            process.stdout.write(`\r${embedText}`);
            break;
          case 'finished':
            process.stdout.write(`\n✓ done in ${(Date.now() - start) / 1000}s — `);
            console.log(
              `ins ${evt.stats.inserted}, upd ${evt.stats.updated}, skip ${evt.stats.skipped}, embed ${evt.embedded}`,
            );
            break;
          case 'error':
            process.stdout.write('\n');
            console.error(`✗ ${evt.message}`);
            process.exitCode = 1;
            break;
        }
      }
    }

    console.log(`\nTotal time: ${((Date.now() - totalStart) / 1000).toFixed(1)}s`);
  });

program.parseAsync().catch((err) => {
  console.error(err);
  process.exit(1);
});
