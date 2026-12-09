// oxlint-disable no-await-in-loop

import { merge, message, object, option, optionNames } from "@optique/core";
import { defineCommand } from "@optique/discover";
import { gitRemote } from "@optique/git";
import { execa } from "execa";
import * as crypto from "node:crypto";
import { glob } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import * as tar from "tar";
import { loadConfig } from "../config";
import { CliError } from "../error";
import {
  configOptions,
  ignoreDirtyOption,
  projectDirDependency,
  repoOptions,
} from "../global";
import { gitIdentityEnv } from "../lib/git-identity";
import { getProvider, provenanceOption } from "../lib/provenance";
import type { ProvenanceProvider } from "../lib/provenance/base";
import {
  assertTasksDefined,
  enabledTasksOption,
  isTaskEnabled,
  provenanceNoteNamespace,
  provenanceNoteRef,
  resultNoteNamespace,
  resultNoteRef,
} from "../lib/tasks";

const remoteOption = option(
  "-r",
  "--remote",
  projectDirDependency.deriveAsync({
    metavar: "REMOTE",
    factory: (projectDir) => gitRemote({ dir: projectDir }),
    defaultValue: () => "origin" as const,
  }),
  { description: message`The remote to push the notes to.` },
).withDefault("origin");

export default defineCommand({
  parser: merge(
    configOptions,
    repoOptions,
    object({
      enabledTasks: enabledTasksOption,
      provenance: provenanceOption,
      remote: remoteOption,
    }),
  ),
  metadata: {
    description: message`Run the configured commands and attach the result to the HEAD commit.`,
  },
  handler: async ({
    projectDir,
    configFilePath,
    ignoreDirty,
    enabledTasks,
    provenance: provenanceArg,
    remote,
    ref,
  }) => {
    const $ = execa({ cwd: projectDir, stdout: "pipe", stdin: "inherit" });

    if (!ignoreDirty) {
      const isDirty = await $`git diff --quiet`.then(
        () => false,
        () => true,
      );

      if (isDirty) {
        throw new CliError(
          message`Working directory ${projectDir} is dirty. Use ${optionNames([...ignoreDirtyOption.leadingNames])} to override.`,
        );
      }
    }

    const config = await loadConfig(projectDir, configFilePath);

    assertTasksDefined(config, enabledTasks);

    const provenanceProvider = getProvider(provenanceArg);
    const gitEnv = await gitIdentityEnv(projectDir);

    for (const [taskId, taskDef] of Object.entries(config.tasks)) {
      if (!isTaskEnabled(enabledTasks, taskId)) continue;

      const taskProc = $(taskDef.run, {
        shell: true,
        all: true,
        reject: !taskDef.store.exitCode,
      });

      const runSubtask = makeRunSubtask({
        taskId,
        provenanceProvider,
        cwd: projectDir,
        ref,
        gitEnv,
      });

      const storePromises: Promise<void>[] = [];

      if (taskDef.store.stdout)
        storePromises.push(runSubtask("stdout", taskProc.stdout));

      if (taskDef.store.stderr)
        storePromises.push(runSubtask("stderr", taskProc.stderr));

      if (taskDef.store.exitCode)
        storePromises.push(
          runSubtask(
            "exitCode",
            Readable.from(
              (async function* () {
                yield JSON.stringify((await taskProc).exitCode);
              })(),
            ),
          ),
        );

      await Promise.all(storePromises);

      if (taskDef.store.files) {
        const files = await Array.fromAsync(
          glob(taskDef.store.files.glob, { cwd: projectDir }),
        );
        const tarStream = Readable.from(
          tar.create(
            { cwd: projectDir, gzip: taskDef.store.files.compress },
            files,
          ),
        );

        await runSubtask("glob", tarStream);
      }
    }

    if (provenanceProvider) {
      const refs: string[] = [];

      for (const [taskId, taskDef] of Object.entries(config.tasks)) {
        if (!isTaskEnabled(enabledTasks, taskId)) continue;

        for (const [resultId, value] of Object.entries(taskDef.store)) {
          if (!value) continue;

          const hasNote = (namespace: string) =>
            $`git notes --ref ${namespace} list ${ref}`.then(
              () => true,
              () => false,
            );

          const [hasResult, hasProvenance] = await Promise.all([
            hasNote(resultNoteNamespace(taskId, resultId)),
            hasNote(provenanceNoteNamespace(taskId, resultId)),
          ]);

          if (!hasResult) continue;

          refs.push(resultNoteRef(taskId, resultId));
          if (hasProvenance) {
            refs.push(provenanceNoteRef(taskId, resultId));
          }
        }
      }

      if (refs.length === 0) return;

      const refspecs = refs.toSorted().map((r) => `${r}:${r}`);
      await $`git push ${remote} ${refspecs}`;
    }
  },
});

const makeRunSubtask =
  ({
    taskId,
    provenanceProvider,
    cwd,
    ref,
    gitEnv,
  }: {
    taskId: string;
    provenanceProvider: ProvenanceProvider | null;
    cwd: string;
    ref: string;
    gitEnv: Record<string, string>;
  }) =>
  async (resultId: string, input: Readable) => {
    const $ = execa({ cwd, env: gitEnv, stdout: "pipe", stdin: "inherit" });

    const resultNs = resultNoteNamespace(taskId, resultId);

    const hasher = crypto.createHash("sha256");
    const hashTap = new Transform({
      transform(chunk, _encoding, callback) {
        hasher.update(chunk);
        callback(null, chunk);
      },
    });

    await $({
      input: input.compose(hashTap),
    })`git notes --ref ${resultNs} add -f --no-stripspace -F - ${ref}`;

    const hash = hasher.digest("hex");

    if (provenanceProvider) {
      const provenanceNs = provenanceNoteNamespace(taskId, resultId);
      const provenanceData = await provenanceProvider.generateProvenance({
        name: resultNs,
        sha256: hash,
      });
      await $({
        input: provenanceData,
      })`git notes --ref ${provenanceNs} add -f --no-stripspace -F - ${ref}`;
    }
  };
