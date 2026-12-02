import type { Git, Oid, TreeEntry } from "./git";

/**
 * The ref under which the results for `sourceCommit` are stored. It points to
 * a parentless commit whose tree looks like:
 *
 *     results/<task>/<result>
 *     results/<task>/<result>.provenance.json
 *
 * where `<result>` is a plain file (`stdout`, `stderr`, `exitCode`) or the
 * `files` directory, which holds the stored files at their original paths.
 */
export const resultsRef = (sourceCommit: Oid) =>
  `refs/twice/commit/${sourceCommit}`;

const resultsDir = "results";

/** The directory of the results tree that holds a task's results. */
const taskDir = (taskId: string) => `${resultsDir}/${taskId}`;

/** The path of a task's result within the results tree. */
export const resultPath = (taskId: string, resultId: string) =>
  `${taskDir(taskId)}/${resultId}`;

/** The name of a result's provenance file, which sits next to the result. */
export const provenanceFileName = (resultId: string) =>
  `${resultId}.provenance.json`;

/** The commit holding the results stored for `sourceCommit`, or `null`. */
export const readResults = (git: Git, sourceCommit: Oid) =>
  git.revParse(`${resultsRef(sourceCommit)}^{commit}`);

/** Writes a results tree from a map of task id → tree of its results. */
export const writeResultsTree = (
  git: Git,
  taskTrees: ReadonlyMap<string, Oid>,
): Promise<Oid> =>
  git.writeTree(
    [...taskTrees].map(
      ([taskId, oid]): TreeEntry => ({
        mode: "040000",
        type: "tree",
        oid,
        path: taskDir(taskId),
      }),
    ),
  );

/**
 * Commits a results tree and points the source commit's results ref at it,
 * replacing any results stored before.
 */
export const commitResults = async (
  git: Git,
  { sourceCommit, tree }: { sourceCommit: Oid; tree: Oid },
): Promise<Oid> => {
  const commit = await git.commitTree({
    tree,
    message: `Results for ${sourceCommit}\n`,
  });
  await git.updateRef(resultsRef(sourceCommit), commit);
  return commit;
};
