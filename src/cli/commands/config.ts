// oxlint-disable no-await-in-loop

import { choice, merge, message, object, option } from "@optique/core";
import { defineCommand } from "@optique/discover";
import { loadConfig } from "../config";
import { configOptions } from "../global";

const jsonOption = option("--json", choice(["v1"]), {
  description: message`Specify the JSON output version to use.`,
});

export default defineCommand({
  parser: merge(configOptions, object({ json: jsonOption })),
  metadata: {
    description: message`Parse and print the project's configuration.`,
  },
  handler: async ({ projectDir, configFilePath }) => {
    const config = await loadConfig(projectDir, configFilePath);
    process.stdout.write(JSON.stringify(config) + "\n");
  },
});
