// oxlint-disable no-await-in-loop

import {
  merge,
  message,
  multiple,
  object,
  option,
  string,
  withDefault,
} from "@optique/core";
import { commandLine, text } from "@optique/core/message";
import { defineCommand } from "@optique/discover";
import { gitRemote } from "@optique/git";
import { binaryName } from "../config";
import { CliError } from "../error";
import { globalOptions, projectDirDependency } from "../global";
import { printMessage } from "../lib/format";
import { createGit } from "../lib/git";
import { readResults, resultsRef } from "../lib/store";

const remoteOptionNames = ["-r", "--remote"] as const;

const remoteOptionValue = projectDirDependency.deriveAsync({
  metavar: "REMOTE",
  factory: (projectDir) => gitRemote({ dir: projectDir }),
  defaultValue: () => "origin" as const,
});

export default defineCommand({
  parser: merge(
    globalOptions,
    object({
      remote: withDefault(
        option(...remoteOptionNames, remoteOptionValue, {
          description: message`The remote to push the results to.`,
        }),
        "origin",
      ),
      commits: multiple(
        option("--commit", string({ metavar: "COMMIT" }), {
          description: message`The commit(s) whose results to push. Defaults to HEAD. (can be specified multiple times)`,
        }),
      ),
    }),
  ),
  metadata: {
    description: message`Push the stored results for one or more commits to a remote.`,
  },
  handler: async ({ projectDir, remote, commits: commitArgs }) => {
    const git = createGit({ cwd: projectDir });

    const refspecs = new Set<string>();

    for (const rev of commitArgs.length > 0 ? commitArgs : ["HEAD"]) {
      const sourceCommit = await git.revParse(`${rev}^{commit}`);
      if (sourceCommit === null) {
        throw new CliError(message`${rev} is not a commit.`);
      }

      if ((await readResults(git, sourceCommit)) === null) {
        throw new CliError(
          message`There are no results stored for ${sourceCommit}. Run ${commandLine(`${binaryName} attach`)} on it first.`,
        );
      }

      // Forced, so that re-attaching a commit (e.g. re-running a CI job)
      // replaces the results stored for it.
      const ref = resultsRef(sourceCommit);
      refspecs.add(`+${ref}:${ref}`);
    }

    await git.push(remote, [...refspecs]).catch((cause: unknown) => {
      throw new CliError(message`Could not push the results to ${remote}.`, {
        cause,
      });
    });

    printMessage(
      message`Pushed the results for ${text(String(refspecs.size))} commit(s) to ${remote}.`,
    );
  },
});
