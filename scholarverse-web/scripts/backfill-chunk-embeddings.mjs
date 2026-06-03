#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const parsed = {
    batchSize: 32,
    origin: process.env.SCHOLARVERSE_APP_URL ?? null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === "--batch-size") {
      parsed.batchSize = Number(argv[index + 1] ?? parsed.batchSize);
      index += 1;
      continue;
    }

    if (token === "--origin") {
      parsed.origin = argv[index + 1] ?? parsed.origin;
      index += 1;
    }
  }

  return parsed;
}

function readProjectConfig() {
  const projectPath = path.resolve(process.cwd(), "../.insforge/project.json");

  if (!existsSync(projectPath)) {
    throw new Error(`Missing InsForge project config at ${projectPath}.`);
  }

  return JSON.parse(readFileSync(projectPath, "utf8"));
}

async function main() {
  const { batchSize, origin } = parseArgs(process.argv.slice(2));
  const project = readProjectConfig();
  const apiKey = project.api_key;
  const baseOrigin = (origin ?? `https://${project.appkey}.insforge.site`).replace(/\/$/, "");

  if (!apiKey) {
    throw new Error("InsForge API key is missing from .insforge/project.json.");
  }

  if (!Number.isFinite(batchSize) || batchSize <= 0) {
    throw new Error(`Invalid --batch-size value: ${batchSize}`);
  }

  const endpoint = `${baseOrigin}/api/admin/embeddings/backfill`;
  let iteration = 0;

  while (true) {
    iteration += 1;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({ limit: batchSize }),
    });

    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        `Backfill request failed (${response.status}): ${payload.error ?? "Unknown error"}`,
      );
    }

    console.log(
      JSON.stringify(
        {
          batch: iteration,
          completed: payload.completed,
          embeddedCount: payload.embeddedCount,
          model: payload.model,
          processedCount: payload.processedCount,
          remainingCount: payload.remainingCount,
          totalChunks: payload.totalChunks,
        },
        null,
        2,
      ),
    );

    if (payload.completed || payload.processedCount === 0) {
      break;
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
