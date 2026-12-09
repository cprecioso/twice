import { constant, dependency, message, object, option } from "@optique/core";
import { path } from "@optique/run";

export const projectDirDependency = dependency(
  path({ type: "directory", mustExist: true }),
);
const configFilePathDependency = dependency(
  path({ type: "file", mustExist: true }),
);

export const projectDirOption = option(
  "-p",
  "--project",
  projectDirDependency,
  { description: message`The path to the project directory.` },
).withDefault(".");

export const configFilePathOption = option(
  "-c",
  "--config",
  configFilePathDependency,
  { description: message`The path to the configuration file.` },
).optional();

export const refOption = constant("HEAD");

export const ignoreDirtyOption = option("--ignore-dirty", {
  description: message`Run even if the working directory is dirty.`,
}).withDefault(false);

export const configOptions = object({
  projectDir: projectDirOption,
  configFilePath: configFilePathOption,
});

export const repoOptions = object({
  ref: refOption,
  ignoreDirty: ignoreDirtyOption,
});
