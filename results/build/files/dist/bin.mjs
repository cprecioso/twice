#!/usr/bin/env node
import { a as bugs, i as author, o as description, r as loadConfig, s as version, t as binaryName } from "./config-Ckrdlk4X.mjs";
import { commandLine, message, text, url } from "@optique/core/message";
import { commandsFromModules, defineCommand, runProgram } from "@optique/discover";
import { path as path$1, printError } from "@optique/run";
import { inspect, styleText } from "node:util";
import * as optique from "@optique/core";
import { choice, dependency, flag, map, merge, message as message$1, multiple, object, option, optionNames, optional, or, string, text as text$1, values as values$1, withDefault } from "@optique/core";
import { execa } from "execa";
import { t as CliError } from "./error-Bn218fAL.mjs";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Transform } from "node:stream";
import path$2, * as path from "node:path";
import * as z from "zod";
import * as fs from "node:fs/promises";
import { gitRemote } from "@optique/git";
// src/cli/global.ts
const projectDirOptionNames = ["-p", "--project"];
const configFilePathOptionNames = ["-c", "--config"];
const projectDirDependency = dependency(path$1({
	type: "directory",
	mustExist: true
}));
const configFilePathDependency = dependency(path$1({
	type: "file",
	mustExist: true
}));
const globalOptions = object({
	projectDir: withDefault(option(...projectDirOptionNames, projectDirDependency, { description: message$1`The path to the project directory.` }), "."),
	configFilePath: optional(option(...configFilePathOptionNames, configFilePathDependency, { description: message$1`The path to the configuration file.` }))
});
// src/cli/lib/digest.ts
/**
* Passes `input` through unchanged while computing its SHA-256. Call `digest`
* once the returned stream has been fully consumed.
*/
const sha256Tap = (input) => {
	const hasher = createHash("sha256");
	return {
		stream: input.pipe(new Transform({ transform(chunk, _encoding, callback) {
			hasher.update(chunk);
			callback(null, chunk);
		} })),
		digest: () => hasher.digest("hex")
	};
};
const sha256Bytes = (data) => createHash("sha256").update(data).digest("hex");
const sha256File = async (filePath) => {
	const hasher = createHash("sha256");
	for await (const chunk of createReadStream(filePath)) hasher.update(chunk);
	return hasher.digest("hex");
};
// src/cli/lib/files.ts
const toPosix = (p) => p.split(path.sep).join(path.posix.sep);
/**
* The regular files matched by `globs` (relative to `cwd`), sorted by path.
* Matched directories are included recursively. Symlinks are followed.
*/
const collectFiles = async (cwd, globs) => {
	const files = /* @__PURE__ */ new Map();
	const visit = async (relPath, { recurse }) => {
		const absPath = path.join(cwd, relPath);
		const stat = await fs.stat(absPath);
		if (stat.isFile()) {
			const posixPath = toPosix(relPath);
			files.set(posixPath, {
				path: posixPath,
				mode: stat.mode & 73 ? "100755" : "100644"
			});
		} else if (stat.isDirectory() && recurse) {
			const entries = await fs.readdir(absPath, {
				recursive: true,
				withFileTypes: true
			});
			for (const entry of entries) {
				if (!entry.isFile() && !entry.isSymbolicLink()) continue;
				const entryPath = path.join(entry.parentPath, entry.name);
				await visit(path.relative(cwd, entryPath), { recurse: false });
			}
		}
	};
	for await (const match of fs.glob([...globs], { cwd })) await visit(match, { recurse: true });
	return [...files.values()].toSorted((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
};
// src/cli/lib/format.ts
const messageOptions = {
	colors: process.stderr.isTTY,
	quotes: !process.stderr.isTTY
};
const formatMessage = (msg) => optique.formatMessage(msg, messageOptions);
/** Prints an informational message to stderr. */
const printMessage = (msg) => {
	console.error(formatMessage(msg));
};
// src/cli/lib/git.ts
const treeMode = "040000";
/** The directory an entry path lives in; `""` for the root. */
const parentDir = (entryPath) => {
	const dir = path.posix.dirname(entryPath);
	return dir === "." ? "" : dir;
};
const depthOf = (dir) => dir === "" ? 0 : dir.split("/").length;
const lines = (output) => output.split("\n").filter((line) => line !== "");
/**
* Thin wrappers around the git plumbing commands used to read and write
* objects and refs in the repository at `cwd`.
*/
const createGit = ({ cwd, env = {} }) => {
	const $ = execa({
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe"
	});
	/** Resolves a revision to an object id, or `null` if it doesn't resolve. */
	const revParse = async (rev) => {
		const result = await $({ reject: false })`git rev-parse --verify --quiet ${rev}`;
		return result.failed ? null : result.stdout.trim();
	};
	/** Writes a blob with the given content. */
	const hashObject = async (input) => (await $({ input })`git hash-object -w --stdin`).stdout.trim();
	/** Writes one blob per file, with the content of the file as is. */
	const hashObjectPaths = async (paths) => {
		if (paths.length === 0) return [];
		const invalid = paths.find((p) => p.includes("\n"));
		if (invalid !== void 0) throw new CliError(message`Cannot store ${invalid}: file names must not contain line breaks.`);
		const { stdout } = await $({ input: paths.map((p) => `${p}\n`).join("") })`git hash-object -w --no-filters --stdin-paths`;
		const oids = lines(stdout);
		if (oids.length !== paths.length) throw new Error(`git hash-object returned ${oids.length} object ids for ${paths.length} paths`);
		return oids;
	};
	const emptyTree = async () => (await $({ input: "" })`git hash-object -t tree -w --stdin`).stdout.trim();
	/** Writes one tree per list of direct (non-nested) entries. */
	const mkTrees = async (trees) => {
		if (trees.length === 0) return [];
		if (trees.some((tree) => tree.length === 0)) throw new Error("git mktree cannot write empty trees in batch mode");
		const input = trees.map((tree) => tree.map((e) => `${e.mode} ${e.type} ${e.oid}\t${e.path}\0`).join("")).join("\0");
		const { stdout } = await $({ input })`git mktree --batch -z`;
		const oids = lines(stdout);
		if (oids.length !== trees.length) throw new Error(`git mktree returned ${oids.length} trees for ${trees.length} inputs`);
		return oids;
	};
	/**
	* Writes a tree from a flat list of entries, whose paths may be nested.
	* Intermediate trees are created as needed, with one `git mktree` call per
	* depth level (deepest first).
	*/
	const writeTree = async (entries) => {
		if (entries.length === 0) return emptyTree();
		const dirs = /* @__PURE__ */ new Map([["", []]]);
		const ensureDir = (dir) => {
			if (dirs.has(dir)) return;
			dirs.set(dir, []);
			ensureDir(parentDir(dir));
		};
		for (const entry of entries) {
			const dir = parentDir(entry.path);
			ensureDir(dir);
			dirs.get(dir).push({
				...entry,
				path: path.posix.basename(entry.path)
			});
		}
		const byDepth = Map.groupBy(dirs.keys(), depthOf);
		let root;
		for (let depth = Math.max(...byDepth.keys()); depth >= 0; depth--) {
			const dirsAtDepth = byDepth.get(depth) ?? [];
			const oids = await mkTrees(dirsAtDepth.map((dir) => dirs.get(dir)));
			for (const [i, dir] of dirsAtDepth.entries()) {
				const oid = oids[i];
				if (dir === "") root = oid;
				else dirs.get(parentDir(dir)).push({
					mode: treeMode,
					type: "tree",
					oid,
					path: path.posix.basename(dir)
				});
			}
		}
		return root;
	};
	/** Writes a parentless commit of `tree`. */
	const commitTree = async ({ tree, message: commitMessage }) => {
		const { stdout } = await $({ input: commitMessage })`git commit-tree --no-gpg-sign -F - ${tree}`;
		return stdout.trim();
	};
	/** Points `ref` at `newOid`, creating or overwriting it. */
	const updateRef = async (ref, newOid) => {
		await $`git update-ref ${ref} ${newOid}`;
	};
	const push = async (remote, refspecs) => {
		await $`git push ${remote} ${refspecs}`;
	};
	return {
		revParse,
		hashObject,
		hashObjectPaths,
		writeTree,
		commitTree,
		updateRef,
		push
	};
};
// src/cli/lib/git-identity.ts
const fallbackName = "twice";
const fallbackEmail = "twice@todone.run";
/**
* Environment variables that give git a committer/author identity when the
* repository or user has none configured. Any identity that is already set
* (through config or environment) is left untouched.
*/
const gitIdentityEnv = async (cwd) => {
	const $ = execa({ cwd });
	const configured = (key) => $`git config --get ${key}`.then(({ stdout }) => stdout.trim() !== "", () => false);
	const [hasName, hasEmail] = await Promise.all([configured("user.name"), configured("user.email")]);
	const env = {};
	if (!hasName) {
		env.GIT_AUTHOR_NAME = process.env.GIT_AUTHOR_NAME ?? fallbackName;
		env.GIT_COMMITTER_NAME = process.env.GIT_COMMITTER_NAME ?? fallbackName;
	}
	if (!hasEmail) {
		env.GIT_AUTHOR_EMAIL = process.env.GIT_AUTHOR_EMAIL ?? fallbackEmail;
		env.GIT_COMMITTER_EMAIL = process.env.GIT_COMMITTER_EMAIL ?? fallbackEmail;
	}
	return env;
};
// src/cli/lib/provenance/base.ts
const subjectSchema = z.object({
	name: z.string(),
	sha256: z.hash("sha256")
});
const enableSchema = z.function({
	input: z.tuple([]),
	output: z.boolean()
});
const generateProvenanceSchema = z.function({
	input: z.tuple([z.array(subjectSchema).min(1)]),
	output: z.promise(z.instanceof(Uint8Array))
});
const providerSchema = z.object({
	enable: enableSchema,
	generateProvenance: generateProvenanceSchema
});
// src/cli/lib/provenance/providers.ts
const allProviders = /* #__PURE__ */ Object.assign({ "./providers/github.ts": () => import("./github-CBCGosri.mjs") });
const providerIds = Object.keys(allProviders).map((key) => path$2.basename(key, ".ts"));
const getProvider = async (id) => {
	const lazyProvider = allProviders[`./providers/${id}.ts`];
	if (!lazyProvider) throw new CliError(message`Provider with id ${id} not found`);
	return providerSchema.parse(await lazyProvider());
};
const getGenerateProvenance = async (id) => {
	const provider = await getProvider(id);
	return provider.generateProvenance.bind(provider);
};
const NOT_ENABLED = Symbol("Not enabled");
const getFirstEnabledProvider = async () => {
	try {
		return await Promise.any(providerIds.map(async (id) => {
			const provider = await getProvider(id);
			if (provider.enable()) return {
				id,
				provider
			};
			else throw NOT_ENABLED;
		}));
	} catch (error) {
		if (error instanceof AggregateError) {
			error.errors = error.errors.filter((e) => e !== NOT_ENABLED);
			if (error.errors.length === 0) return null;
		}
		throw error;
	}
};
// src/cli/lib/provenance/index.ts
const provenanceOption = optional(or(option("--provenance", choice(providerIds, { metavar: "PROVIDER" }), { description: message`The provenance provider to use. By default, it's disabled locally, and enabled if a supported platform is detected.` }), map(flag("--no-provenance", { description: message`Always disable provenance.` }), () => false)));
// src/cli/lib/store.ts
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
const resultsRef = (sourceCommit) => `refs/twice/commit/${sourceCommit}`;
const resultsDir = "results";
/** The directory of the results tree that holds a task's results. */
const taskDir = (taskId) => `${resultsDir}/${taskId}`;
/** The path of a task's result within the results tree. */
const resultPath = (taskId, resultId) => `${taskDir(taskId)}/${resultId}`;
/** The name of a result's provenance file, which sits next to the result. */
const provenanceFileName = (resultId) => `${resultId}.provenance.json`;
/** The commit holding the results stored for `sourceCommit`, or `null`. */
const readResults = (git, sourceCommit) => git.revParse(`${resultsRef(sourceCommit)}^{commit}`);
/** Writes a results tree from a map of task id → tree of its results. */
const writeResultsTree = (git, taskTrees) => git.writeTree([...taskTrees].map(([taskId, oid]) => ({
	mode: "040000",
	type: "tree",
	oid,
	path: taskDir(taskId)
})));
/**
* Commits a results tree and points the source commit's results ref at it,
* replacing any results stored before.
*/
const commitResults = async (git, { sourceCommit, tree }) => {
	const commit = await git.commitTree({
		tree,
		message: `Results for ${sourceCommit}\n`
	});
	await git.updateRef(resultsRef(sourceCommit), commit);
	return commit;
};
// src/cli/commands/attach.ts
const ignoreDirtyOptionNames = ["--ignore-dirty"];
var attach_default = defineCommand({
	parser: merge(globalOptions, object({
		ignoreDirty: withDefault(option(...ignoreDirtyOptionNames, { description: message$1`Run even if the working directory is dirty.` }), false),
		provenance: provenanceOption
	})),
	metadata: { description: message$1`Run the configured tasks and store their results for the HEAD commit.` },
	handler: async ({ projectDir, configFilePath, ignoreDirty, provenance: provenanceArg }) => {
		const $ = execa({
			cwd: projectDir,
			stdout: "pipe",
			stdin: "inherit"
		});
		if (!ignoreDirty) {
			if (await $`git diff --quiet HEAD`.then(() => false, () => true)) throw new CliError(message$1`Working directory ${projectDir} is dirty. Use ${optionNames(ignoreDirtyOptionNames)} to override.`);
		}
		const config = await loadConfig(projectDir, configFilePath);
		const git = createGit({
			cwd: projectDir,
			env: await gitIdentityEnv(projectDir)
		});
		const sourceCommit = await git.revParse("HEAD^{commit}");
		if (sourceCommit === null) throw new CliError(message$1`HEAD does not point to a commit.`);
		const generateProvenance = await discoverProvenanceProvider(provenanceArg);
		const taskTrees = /* @__PURE__ */ new Map();
		for (const [taskId, taskDef] of Object.entries(config.tasks)) {
			const store = makeResultStore({
				git,
				taskId,
				generateProvenance
			});
			const taskProc = $(taskDef.run, {
				shell: true,
				reject: false
			});
			const storePromises = [];
			if (taskDef.store.stdout) storePromises.push(store.stream("stdout", taskProc.stdout));
			if (taskDef.store.stderr) storePromises.push(store.stream("stderr", taskProc.stderr));
			const [result] = await Promise.all([taskProc, ...storePromises]);
			if (result.exitCode === void 0) throw new CliError(message$1`Task ${taskId} did not exit normally.`, { cause: result });
			if (!taskDef.store.exitCode && result.exitCode !== 0) throw new CliError(message$1`Task ${taskId} failed with exit code ${text$1(String(result.exitCode))}.`, { cause: result });
			if (taskDef.store.exitCode) await store.bytes("exitCode", new TextEncoder().encode(JSON.stringify(result.exitCode)));
			if (taskDef.store.files) await store.files("files", taskDef.store.files.glob, projectDir);
			const taskTree = await store.writeTree();
			if (taskTree !== null) taskTrees.set(taskId, taskTree);
		}
		const tree = await writeResultsTree(git, taskTrees);
		await commitResults(git, {
			sourceCommit,
			tree
		});
		printMessage(message$1`Stored the results for ${sourceCommit} in ${resultsRef(sourceCommit)}.`);
	}
});
/**
* Collects a task's results as tree entries, relative to the task's
* directory in the results tree, generating provenance for each of them.
*/
const makeResultStore = ({ git, taskId, generateProvenance }) => {
	const entries = [];
	const addBlob = (entryPath, oid, mode = "100644") => {
		entries.push({
			mode,
			type: "blob",
			oid,
			path: entryPath
		});
	};
	const addProvenance = async (resultId, subjects) => {
		if (generateProvenance === null || subjects.length === 0) return;
		const provenance = await generateProvenance(subjects);
		addBlob(provenanceFileName(resultId), await git.hashObject(provenance));
	};
	return {
		/** Stores a result as a file with the content of a stream. */
		stream: async (resultId, input) => {
			const { stream, digest } = sha256Tap(input);
			addBlob(resultId, await git.hashObject(stream));
			await addProvenance(resultId, [{
				name: resultPath(taskId, resultId),
				sha256: digest()
			}]);
		},
		/** Stores a result as a file with the given content. */
		bytes: async (resultId, data) => {
			addBlob(resultId, await git.hashObject(data));
			await addProvenance(resultId, [{
				name: resultPath(taskId, resultId),
				sha256: sha256Bytes(data)
			}]);
		},
		/**
		* Stores a result as a directory with the files matched by `globs` at
		* their original paths. Their provenance covers every file.
		*/
		files: async (resultId, globs, cwd) => {
			const files = await collectFiles(cwd, globs);
			if (files.length === 0) {
				printMessage(message$1`Task ${taskId}: no files matched ${values$1(globs)}; nothing stored.`);
				return;
			}
			const oids = await git.hashObjectPaths(files.map((file) => file.path));
			const subjects = [];
			for (const [i, file] of files.entries()) {
				addBlob(`${resultId}/${file.path}`, oids[i], file.mode);
				if (generateProvenance) subjects.push({
					name: `${resultPath(taskId, resultId)}/${file.path}`,
					sha256: await sha256File(path.join(cwd, file.path))
				});
			}
			await addProvenance(resultId, subjects);
		},
		/** Writes the task's results tree, or `null` if nothing was stored. */
		writeTree: async () => entries.length === 0 ? null : await git.writeTree(entries)
	};
};
const discoverProvenanceProvider = async (arg) => {
	if (arg === false) return null;
	const providerId = typeof arg === "string" ? arg : (await getFirstEnabledProvider())?.id;
	if (!providerId) {
		if (arg === true) throw new CliError(message$1`No provider found`);
		else return null;
	}
	return await getGenerateProvenance(providerId);
};
// src/cli/commands/push.ts
const remoteOptionNames = ["-r", "--remote"];
const remoteOptionValue = projectDirDependency.deriveAsync({
	metavar: "REMOTE",
	factory: (projectDir) => gitRemote({ dir: projectDir }),
	defaultValue: () => "origin"
});
var push_default = defineCommand({
	parser: merge(globalOptions, object({
		remote: withDefault(option(...remoteOptionNames, remoteOptionValue, { description: message$1`The remote to push the results to.` }), "origin"),
		commits: multiple(option("--commit", string({ metavar: "COMMIT" }), { description: message$1`The commit(s) whose results to push. Defaults to HEAD. (can be specified multiple times)` }))
	})),
	metadata: { description: message$1`Push the stored results for one or more commits to a remote.` },
	handler: async ({ projectDir, remote, commits: commitArgs }) => {
		const git = createGit({ cwd: projectDir });
		const refspecs = /* @__PURE__ */ new Set();
		for (const rev of commitArgs.length > 0 ? commitArgs : ["HEAD"]) {
			const sourceCommit = await git.revParse(`${rev}^{commit}`);
			if (sourceCommit === null) throw new CliError(message$1`${rev} is not a commit.`);
			if (await readResults(git, sourceCommit) === null) throw new CliError(message$1`There are no results stored for ${sourceCommit}. Run ${commandLine(`${binaryName} attach`)} on it first.`);
			const ref = resultsRef(sourceCommit);
			refspecs.add(`+${ref}:${ref}`);
		}
		await git.push(remote, [...refspecs]).catch((cause) => {
			throw new CliError(message$1`Could not push the results to ${remote}.`, { cause });
		});
		printMessage(message$1`Pushed the results for ${text(String(refspecs.size))} commit(s) to ${remote}.`);
	}
});
// src/cli/commands.ts
var commands_default = commandsFromModules(/* #__PURE__ */ Object.assign({
	"./commands/attach.ts": attach_default,
	"./commands/push.ts": push_default
}), {
	base: "./commands/",
	extensions: [".ts"]
});
// src/bin.entry.ts
try {
	await runProgram({
		commands: commands_default,
		metadata: {
			name: binaryName,
			version,
			description: message`${text(description)}`,
			author: message`${text(author.name)} (${url(author.url)})`,
			bugs: message`${url(bugs.url)}`
		},
		help: { option: { names: ["-h", "--help"] } },
		version: {
			value: version,
			option: {
				names: ["-v", "--version"],
				hidden: "usage"
			}
		},
		completion: { command: { hidden: "usage" } },
		showDefault: true,
		showChoices: true
	});
} catch (err) {
	const { cliMessage, exitCode } = err instanceof CliError ? err : {
		cliMessage: message`An unexpected error occurred.`,
		exitCode: 1
	};
	printError(cliMessage);
	console.error("\n" + styleText("dim", inspect(err)));
	process.exitCode = exitCode;
}
export {};

//# sourceMappingURL=bin.mjs.map