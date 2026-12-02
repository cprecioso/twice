// oxlint-disable no-await-in-loop

import { message } from "@optique/core/message";
import { execa } from "execa";
import * as path from "node:path";
import type { Readable } from "node:stream";
import { CliError } from "../error";

/** A git object id, as printed by git. */
export type Oid = string;

export type TreeEntryType = "blob" | "tree" | "commit";

export interface TreeEntry {
  /** The octal mode as printed by `git ls-tree`, e.g. `100644`. */
  mode: string;
  type: TreeEntryType;
  oid: Oid;
  /**
   * The slash-separated path of the entry, relative to the tree it was read
   * from or will be written to.
   */
  path: string;
}

const treeMode = "040000";

/** The directory an entry path lives in; `""` for the root. */
const parentDir = (entryPath: string) => {
  const dir = path.posix.dirname(entryPath);
  return dir === "." ? "" : dir;
};

const depthOf = (dir: string) => (dir === "" ? 0 : dir.split("/").length);

const lines = (output: string) =>
  output.split("\n").filter((line) => line !== "");

/**
 * Thin wrappers around the git plumbing commands used to read and write
 * objects and refs in the repository at `cwd`.
 */
export const createGit = ({
  cwd,
  env = {},
}: {
  cwd: string;
  env?: Readonly<Record<string, string>>;
}) => {
  const $ = execa({ cwd, env, stdout: "pipe", stderr: "pipe" });

  /** Resolves a revision to an object id, or `null` if it doesn't resolve. */
  const revParse = async (rev: string): Promise<Oid | null> => {
    const result = await $({
      reject: false,
    })`git rev-parse --verify --quiet ${rev}`;
    return result.failed ? null : result.stdout.trim();
  };

  /** Writes a blob with the given content. */
  const hashObject = async (
    input: Readable | Uint8Array | string,
  ): Promise<Oid> =>
    (await $({ input })`git hash-object -w --stdin`).stdout.trim();

  /** Writes one blob per file, with the content of the file as is. */
  const hashObjectPaths = async (paths: readonly string[]): Promise<Oid[]> => {
    if (paths.length === 0) return [];

    const invalid = paths.find((p) => p.includes("\n"));
    if (invalid !== undefined) {
      throw new CliError(
        message`Cannot store ${invalid}: file names must not contain line breaks.`,
      );
    }

    const { stdout } = await $({
      input: paths.map((p) => `${p}\n`).join(""),
    })`git hash-object -w --no-filters --stdin-paths`;

    const oids = lines(stdout);
    if (oids.length !== paths.length) {
      throw new Error(
        `git hash-object returned ${oids.length} object ids for ${paths.length} paths`,
      );
    }
    return oids;
  };

  const emptyTree = async (): Promise<Oid> =>
    (await $({ input: "" })`git hash-object -t tree -w --stdin`).stdout.trim();

  /** Writes one tree per list of direct (non-nested) entries. */
  const mkTrees = async (
    trees: readonly (readonly TreeEntry[])[],
  ): Promise<Oid[]> => {
    if (trees.length === 0) return [];
    if (trees.some((tree) => tree.length === 0)) {
      throw new Error("git mktree cannot write empty trees in batch mode");
    }

    const input = trees
      .map((tree) =>
        tree.map((e) => `${e.mode} ${e.type} ${e.oid}\t${e.path}\0`).join(""),
      )
      .join("\0");
    const { stdout } = await $({ input })`git mktree --batch -z`;

    const oids = lines(stdout);
    if (oids.length !== trees.length) {
      throw new Error(
        `git mktree returned ${oids.length} trees for ${trees.length} inputs`,
      );
    }
    return oids;
  };

  /**
   * Writes a tree from a flat list of entries, whose paths may be nested.
   * Intermediate trees are created as needed, with one `git mktree` call per
   * depth level (deepest first).
   */
  const writeTree = async (entries: readonly TreeEntry[]): Promise<Oid> => {
    if (entries.length === 0) return emptyTree();

    const dirs = new Map<string, TreeEntry[]>([["", []]]);
    const ensureDir = (dir: string) => {
      if (dirs.has(dir)) return;
      dirs.set(dir, []);
      ensureDir(parentDir(dir));
    };

    for (const entry of entries) {
      const dir = parentDir(entry.path);
      ensureDir(dir);
      dirs.get(dir)!.push({ ...entry, path: path.posix.basename(entry.path) });
    }

    const byDepth = Map.groupBy(dirs.keys(), depthOf);
    let root: Oid | undefined;

    for (let depth = Math.max(...byDepth.keys()); depth >= 0; depth--) {
      const dirsAtDepth = byDepth.get(depth) ?? [];
      const oids = await mkTrees(dirsAtDepth.map((dir) => dirs.get(dir)!));

      for (const [i, dir] of dirsAtDepth.entries()) {
        const oid = oids[i]!;
        if (dir === "") {
          root = oid;
        } else {
          dirs.get(parentDir(dir))!.push({
            mode: treeMode,
            type: "tree",
            oid,
            path: path.posix.basename(dir),
          });
        }
      }
    }

    return root!;
  };

  /** Writes a parentless commit of `tree`. */
  const commitTree = async ({
    tree,
    message: commitMessage,
  }: {
    tree: Oid;
    message: string;
  }): Promise<Oid> => {
    const { stdout } = await $({
      input: commitMessage,
    })`git commit-tree --no-gpg-sign -F - ${tree}`;

    return stdout.trim();
  };

  /** Points `ref` at `newOid`, creating or overwriting it. */
  const updateRef = async (ref: string, newOid: Oid) => {
    await $`git update-ref ${ref} ${newOid}`;
  };

  const push = async (remote: string, refspecs: readonly string[]) => {
    await $`git push ${remote} ${refspecs}`;
  };

  return {
    revParse,
    hashObject,
    hashObjectPaths,
    writeTree,
    commitTree,
    updateRef,
    push,
  };
};

export type Git = ReturnType<typeof createGit>;
