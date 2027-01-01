import type {
  CreateMenuDocumentType,
  CreateRule,
  CreateRuleTreeNode,
  DocTypePathEntriesResponse,
} from '../models/doc-type-permission.models.js';
import * as Sdk from './generated/sdk.gen.js';

// Reads for the Create Menu Filter Editor and Viewer. Saving goes through `saveDocTypePermissionsBatch`.

/**
 * Reads every create rule of a user group at once, default behaviours included.
 * @param roleAlias The user group.
 * @param signal Aborts the read.
 * @returns The rules.
 */
export async function getCreateRules(roleAlias: string, signal?: AbortSignal): Promise<CreateRule[]> {
  const { data } = await Sdk.getCreateRules({ throwOnError: true, query: { roleAlias }, ...(signal ? { signal } : {}) });
  return data as CreateRule[];
}

/**
 * Reads the pages a user group has create rules on, with the pages above them.
 * @param roleAlias The user group.
 * @param includeKeys Pages to return in any case.
 * @param signal Aborts the read.
 * @returns The pages, parents before children.
 */
export async function getNodesWithCreateRules(
  roleAlias: string,
  includeKeys: ReadonlyArray<string>,
  signal?: AbortSignal,
): Promise<CreateRuleTreeNode[]> {
  const { data } = await Sdk.postGetNodesWithCreateRules({
    throwOnError: true,
    body: { roleAlias, includeNodeKeys: [...includeKeys] },
    ...(signal ? { signal } : {}),
  });
  return data as CreateRuleTreeNode[];
}

/**
 * Lists the document types, with whether a page of it can be created anywhere.
 * @param signal Aborts the read.
 * @returns The document types, by name.
 */
export async function getCreateMenuDocumentTypes(signal?: AbortSignal): Promise<CreateMenuDocumentType[]> {
  const { data } = await Sdk.getCreateMenuDocumentTypes({ throwOnError: true, ...(signal ? { signal } : {}) });
  return data as CreateMenuDocumentType[];
}

/**
 * Reads the path to a page with the rules for a document type and the default behaviours on it, of every user
 * group.
 * @param nodeKey The page, or the virtual root for the top level.
 * @param contentTypeKey The document type.
 * @param signal Aborts the read.
 * @returns The path and the rules.
 */
export async function getCreateMenuPathEntries(
  nodeKey: string,
  contentTypeKey: string,
  signal?: AbortSignal,
): Promise<DocTypePathEntriesResponse> {
  const { data } = await Sdk.getCreateMenuPathEntries({
    throwOnError: true,
    query: { nodeKey, contentTypeKey },
    ...(signal ? { signal } : {}),
  });
  return data as DocTypePathEntriesResponse;
}
