// oxlint-disable no-await-in-loop

import {
  flag,
  map,
  merge,
  message,
  object,
  option,
  optionNames,
  or,
} from "@optique/core";
import { defineCommand } from "@optique/discover";
import { gitRemote } from "@optique/git";
import { execa } from "execa";
import * as crypto from "node:crypto";
import { glob } from "node:fs/promises";
import { pipeline, Readable, Transform } from "node:stream";
import { isCI } from "std-env";
import * as tar from "tar";
import { binaryName, loadConfig } from "../config";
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
  taskResultRef,
} from "../lib/tasks";

const remoteOption = option(
  "-r",
  "--remote",
  projectDirDependency.deriveAsync({
    metavar: "REMOTE",
    factory: (projectDir) => gitRemote({ dir: projectDir }),
    defaultValue: () => "origin" as const,
  }),
  { description: message`The remote to push the results to.` },
).withDefault("origin");

const pushOption = or(
  flag("--push", {
    description: message`Push the results to the remote. By default, results are only pushed in CI.`,
  }),
  map(
    flag("--no-push", { description: message`Never push the results.` }),
    () => false as const,
  ),
).withDefault(() => isCI);

export default defineCommand({
  parser: merge(
    configOptions,
    repoOptions,
    object({
      enabledTasks: enabledTasksOption,
      provenance: provenanceOption,
      remote: remoteOption,
      push: pushOption,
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
    push,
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

    const commitSha = (
      await $`git rev-parse --verify ${`${ref}^{commit}`}`
    ).stdout.trim();

    const writtenRefs: string[] = [];

    for (const [taskId, taskDef] of Object.entries(config.tasks)) {
      if (!isTaskEnabled(enabledTasks, taskId)) continue;

      const taskProc = $(taskDef.run, {
        shell: true,
        buffer: false,
        reject: !taskDef.store.exitCode,
      });

      const resultRef = taskResultRef(commitSha, taskId);
      const storeResult = makeStoreResult({
        subjectPrefix: resultRef,
        provenanceProvider,
        cwd: projectDir,
      });

      const storePromises: Promise<StoredResult>[] = [];

      if (taskDef.store.stdout)
        storePromises.push(storeResult("stdout", taskProc.stdout));

      if (taskDef.store.stderr)
        storePromises.push(storeResult("stderr", taskProc.stderr));

      if (taskDef.store.exitCode)
        storePromises.push(
          storeResult(
            "exitCode",
            Readable.from(
              (async function* () {
                yield JSON.stringify((await taskProc).exitCode);
              })(),
            ),
          ),
        );

      const results = await Promise.all(storePromises);

      if (taskDef.store.files) {
        const files = await Array.fromAsync(
          glob(taskDef.store.files.glob, { cwd: projectDir }),
        );
        const tarStream = Readable.from(
          tar.create(
            {
              cwd: projectDir,
              gzip: taskDef.store.files.compress,
              // The glob already lists every matched file, so recursing into
              // matched directories would add their contents twice.
              noDirRecurse: true,
            },
            files,
          ),
        );

        results.push(
          await storeResult(
            taskDef.store.files.compress ? "files.tar.gz" : "files.tar",
            tarStream,
          ),
        );
      }

      if (results.length === 0) continue;

      const treeSha = await writeResultTree(projectDir, results);
      const resultCommitSha = (
        await $({
          env: gitEnv,
          input: `${binaryName}: ${taskId} results for ${commitSha}`,
        })`git commit-tree ${treeSha}`
      ).stdout.trim();

      await $`git update-ref ${resultRef} ${resultCommitSha}`;
      writtenRefs.push(resultRef);
    }

    if (push && writtenRefs.length > 0) {
      // Each run only touches its own commit's refs, so overwriting them (e.g.
      // on a re-run) cannot clobber results from other commits or tasks.
      const refspecs = writtenRefs.toSorted().map((r) => `+${r}:${r}`);
      await $`git push ${remote} ${refspecs}`;
    }
  },
});

interface StoredResult {
  name: string;
  blobSha: string;
  provenanceBlobSha: string | null;
}

/** Writes the tree for a task's results, with provenance in a subtree. */
const writeResultTree = async (
  cwd: string,
  results: readonly StoredResult[],
) => {
  const $ = execa({ cwd, stdout: "pipe" });
  const mktree = async (entries: string[]) =>
    (
      await $({ input: entries.map((e) => `${e}\n`).join("") })`git mktree`
    ).stdout.trim();

  const entries = results.map(
    ({ name, blobSha }) => `100644 blob ${blobSha}\t${name}`,
  );

  const provenanceEntries = results.flatMap(({ name, provenanceBlobSha }) =>
    provenanceBlobSha
      ? [`100644 blob ${provenanceBlobSha}\t${name}.sigstore.json`]
      : [],
  );

  if (provenanceEntries.length > 0) {
    entries.push(`040000 tree ${await mktree(provenanceEntries)}\tprovenance`);
  }

  return mktree(entries);
};

const makeStoreResult =
  ({
    subjectPrefix,
    provenanceProvider,
    cwd,
  }: {
    subjectPrefix: string;
    provenanceProvider: ProvenanceProvider | null;
    cwd: string;
  }) =>
  async (name: string, input: Readable): Promise<StoredResult> => {
    const $ = execa({ cwd, stdout: "pipe", stdin: "inherit" });

    const hasher = crypto.createHash("sha256");
    const hashTap = new Transform({
      transform(chunk, _encoding, callback) {
        hasher.update(chunk);
        callback(null, chunk);
      },
    });

    const blobSha =
      // `Readable#compose` never ends when fed a subprocess stream, so pipe
      // manually; `pipeline` forwards errors to `hashTap`.
      (
        await $({
          input: pipeline(input, hashTap, () => {}),
        })`git hash-object -w --stdin`
      ).stdout.trim();

    if (!provenanceProvider) return { name, blobSha, provenanceBlobSha: null };

    const provenanceData = await provenanceProvider.generateProvenance({
      name: `${subjectPrefix}/${name}`,
      sha256: hasher.digest("hex"),
    });
    const provenanceBlobSha = (
      await $({ input: provenanceData })`git hash-object -w --stdin`
    ).stdout.trim();

    return { name, blobSha, provenanceBlobSha };
  };
