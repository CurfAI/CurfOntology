/** Programmatic use of the CLI's pieces: open a database, load and write ontology folders, draft, check, serve. */
export * from "./db/index.js";
export * from "./files.js";
export { draftOntology, type DraftOptions, type DraftReport } from "./draft.js";
export { checkOntology, type CheckResult } from "./check.js";
export { modelConfig, openAiCompatible, extractJson, ModelError, type Generate, type ModelConfig, type Usage } from "./model.js";
export { buildTools, cachedLoader, createMcpServer, serveStdio, visible, type ToolDef } from "./mcp.js";
export { profileTable, SENSITIVE_NAME, type TableProfile } from "./profile.js";
