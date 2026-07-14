export type {
  DocumentVersionStore,
  CreateVersionInput,
  DocumentVersionServiceConfig,
} from "./types.js";
export {
  createDocumentVersionService,
  isDuplicateOfCurrent,
} from "./version-service.js";
export type { DocumentVersionService } from "./version-service.js";
