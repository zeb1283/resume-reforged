import { LocalStorage } from "./local";
import { dataDir } from "./paths";
import type { Storage } from "./types";

export {
  baseDocumentRef,
  resumeDocumentRef,
  SOURCE_DOCUMENT_REF,
} from "./types";
export type {
  ApplicationMeta,
  CreateApplicationInput,
  DocumentKind,
  GroupMeta,
  RevisionMeta,
  RevisionWithSnapshot,
  SaveYamlResult,
  SettingsUpdate,
  Storage,
} from "./types";

// Cached on globalThis so Next dev hot reloads reuse the SQLite connection.
const globalCache = globalThis as unknown as {
  __resumeReforgedStorage?: Promise<Storage>;
};

export function getStorage(): Promise<Storage> {
  globalCache.__resumeReforgedStorage ??= LocalStorage.open(dataDir());
  return globalCache.__resumeReforgedStorage;
}
