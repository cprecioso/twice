import * as z from "zod";

export const runnableSchema = z.compile(z.string().brand<"Runnable">());

export type RunnableInput = z.input<typeof runnableSchema>;
export type Runnable = z.infer<typeof runnableSchema>;

/** The outputs of running a task that can be stored as results. */
export type RunnableResult = "stdout" | "stderr" | "exitCode";
