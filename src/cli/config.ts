import pkg from "#/package.json" with { type: "json" };
import { lineBreak, message, text } from "@optique/core/message";
import * as c12 from "c12";
import type { UnionToTuple } from "type-fest";
import * as z from "zod";
import { CliError } from "./error";
import { runnableSchema, type RunnableResult } from "./lib/runnable";

export const binaryName = pkg.name.split("/").at(-1)!;

const maybeArraySchema = <S extends z.ZodType>(schema: S) =>
  z.union([schema.transform((value) => [value]), z.array(schema).min(1)]);

export const globSchema = maybeArraySchema(z.string());

export type GlobInput = z.input<typeof globSchema>;
export type Glob = z.infer<typeof globSchema>;

export const configSchema = z.object({
  tasks: z.record(
    z.string(),
    z.object({
      run: runnableSchema,
      store: z
        .object({
          files: z
            .object({
              glob: globSchema,
              compress: z.boolean().default(true),
            })
            .optional(),
        })
        .and(
          z.record(
            z.enum([
              "exitCode",
              "stderr",
              "stdout",
            ] satisfies UnionToTuple<RunnableResult>),
            z.boolean().default(false),
          ),
        ),
    }),
  ),
});

export type ConfigInput = z.input<typeof configSchema>;
export type Config = z.infer<typeof configSchema>;

export const defineConfig = c12.createDefineConfig<ConfigInput>();

export const loadConfig = async (projectDir: string, configFile?: string) => {
  const { config } = await c12.loadConfig({
    name: binaryName,
    globalRc: false,
    ...(configFile ? { configFile } : {}),
    cwd: projectDir,
  });

  const result = configSchema.safeParse(config);
  if (result.success) {
    return result.data;
  } else {
    throw new CliError(
      message`Couldn't parse config:${lineBreak()}${z
        .prettifyError(result.error)
        .split("\n")
        .flatMap((line, i) => {
          const parts = [text("\t"), text(line)];
          if (i !== 0) parts.unshift(lineBreak());
          return parts;
        })}`,
      { cause: result.error },
    );
  }
};
