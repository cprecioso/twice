import { formatMessage } from "@optique/core/message";
// src/cli/error.ts
var CliError = class extends Error {
	constructor(cliMessage, { plainError = formatMessage(cliMessage), ...options } = {}) {
		super(plainError, options);
		this.cliMessage = cliMessage;
		Object.defineProperties(this, {
			cliMessage: { enumerable: false },
			exitCode: { enumerable: false }
		});
	}
	cliMessage;
	exitCode = 1;
};
export { CliError as t };

//# sourceMappingURL=error-Bn218fAL.mjs.map