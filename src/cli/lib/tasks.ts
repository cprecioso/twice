import { message, multiple, option, string } from "@optique/core";
import { binaryName, type Config } from "../config";
import { CliError } from "../error";

export const enabledTasksOption = multiple(
  option("-t", "--task", string({ metavar: "TASK_NAME" }), {
    description: message`Select only the specified task(s). (can be specified multiple times)`,
  }),
).map((tasks) =>
  tasks.length > 0 ? (new Set(tasks) as ReadonlySet<string>) : null,
);

export const assertTasksDefined = (
  config: Config,
  enabledTasks: ReadonlySet<string> | null,
) => {
  if (!enabledTasks) return;
  for (const taskId of enabledTasks) {
    if (!(taskId in config.tasks)) {
      throw new CliError(message`Task ${taskId} is not defined`);
    }
  }
};

export const isTaskEnabled = (
  enabledTasks: ReadonlySet<string> | null,
  taskId: string,
) => !enabledTasks || enabledTasks.has(taskId);

/**
 * The ref holding a task's results for a given commit.
 *
 * Every commit gets its own `refs/<binaryName>/<sha>/` prefix, so its results
 * can be listed and fetched without downloading those of any other commit.
 */
export const taskResultRef = (commitSha: string, taskId: string) =>
  `refs/${binaryName}/${commitSha}/${taskId}`;
