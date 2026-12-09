import { choice, flag, map, option, or, type InferValue } from "@optique/core";
import { message } from "@optique/core/message";
import {
  ALL_PROVIDERS,
  getFirstEnabledProvider,
  getProviderFactory,
} from "./providers";

export const provenanceOption = or(
  option(
    "--provenance",
    choice(Object.keys(ALL_PROVIDERS), { metavar: "PROVIDER" }),
    {
      description: message`The provenance provider to use. By default, it's disabled locally, and enabled if a supported platform is detected.`,
    },
  ),
  map(
    flag("--no-provenance", {
      description: message`Always disable provenance.`,
    }),
    () => false as const,
  ),
).withDefault(() => getFirstEnabledProvider() ?? (false as const));

export type Provenance = InferValue<typeof provenanceOption>;

export const getProvider = (value: Provenance) => {
  if (value === false) return null;
  const name = value;
  const factory = getProviderFactory(name);
  return factory.make();
};
