import { attestProvenance } from "@actions/attest";
import { envVar, message } from "@optique/core/message";
import { provider } from "std-env";
import { CliError } from "../../../error";
import { defineProvenanceProviderFactory } from "../base";

export default defineProvenanceProviderFactory({
  enable() {
    return provider === "github_actions";
  },

  make() {
    const token = process.env.GITHUB_TOKEN;
    if (!token)
      throw new CliError(
        message`The ${envVar("GITHUB_TOKEN")} environment variable is required to generate provenance.`,
      );

    return {
      async generateProvenance(subject) {
        try {
          const attestation = await attestProvenance({
            subjects: [
              { name: subject.name, digest: { sha256: subject.sha256 } },
            ],
            token,
          });
          return new TextEncoder().encode(JSON.stringify(attestation.bundle));
        } catch (cause) {
          throw new CliError(
            message`Failed to generate provenance for ${subject.name}`,
            { cause },
          );
        }
      },
    };
  },
});
