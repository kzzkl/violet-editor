#!/usr/bin/env node
/**
 * Zero-dependency RPC contract drift checker for violet-editor.
 *
 * Verifies synchronization across:
 *   1. docs/rpc_protocol.md (authoritative contract documentation)
 *   2. frontend/src/protocol/types.ts (PropertyKind schema union)
 *   3. frontend/src/protocol/mock_client.ts (MockTransport request handlers & emitted notifications)
 *   4. frontend/src/stores/editorStore.ts (invoked requests & subscribed notifications)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const DOC_PATH = path.join(REPO_ROOT, 'docs', 'rpc_protocol.md');
const TYPES_PATH = path.join(REPO_ROOT, 'frontend', 'src', 'protocol', 'types.ts');
const MOCK_PATH = path.join(REPO_ROOT, 'frontend', 'src', 'protocol', 'mock_client.ts');
const STORE_PATH = path.join(REPO_ROOT, 'frontend', 'src', 'stores', 'editorStore.ts');

const IGNORED_FILE_EXTENSIONS = new Set([
  'json',
  'ts',
  'tsx',
  'js',
  'mjs',
  'cjs',
  'md',
  'cpp',
  'hpp',
  'h',
  'hlsli',
  'hlsl',
  'ktx2',
  'gltf',
  'glb',
  'png',
  'ps1',
  'css',
]);

function readUtf8(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function parseDocMethods(markdown) {
  const methods = new Set();
  const section3Index = markdown.indexOf('## 3.');
  const targetText = section3Index >= 0 ? markdown.slice(section3Index) : markdown;

  const regex = /`([a-z][a-z0-9_]*\.[a-z][a-zA-Z0-9_]*)`/g;
  let match;
  while ((match = regex.exec(targetText)) !== null) {
    const candidate = match[1];
    const ext = candidate.split('.').pop()?.toLowerCase() ?? '';
    if (!IGNORED_FILE_EXTENSIONS.has(ext)) {
      methods.add(candidate);
    }
  }
  return methods;
}

function parseDocPropertyKinds(markdown) {
  const kinds = new Set();
  const section2Start = markdown.indexOf('## 2.');
  const section3Start = markdown.indexOf('## 3.');
  const section2 =
    section2Start >= 0
      ? markdown.slice(section2Start, section3Start > section2Start ? section3Start : undefined)
      : markdown;

  const rowRegex = /^\|\s*`([a-z][a-z0-9_]*)`\s*\|/gm;
  let match;
  while ((match = rowRegex.exec(section2)) !== null) {
    const kind = match[1];
    if (kind !== 'kind') {
      kinds.add(kind);
    }
  }
  return kinds;
}

function parseTypesPropertyKinds(typesSource) {
  const kinds = new Set();
  const blockMatch = /export\s+type\s+PropertyKind\s*=([\s\S]*?);/.exec(typesSource);
  if (!blockMatch) {
    return kinds;
  }
  const literalRegex = /['"]([a-z][a-z0-9_]*)['"]/g;
  let match;
  while ((match = literalRegex.exec(blockMatch[1])) !== null) {
    kinds.add(match[1]);
  }
  return kinds;
}

function parseMockMethods(mockSource) {
  const handled = new Set();
  const emitted = new Set();

  const caseRegex = /\bcase\s+['"]([a-z][a-z0-9_]*\.[a-zA-Z0-9_]+)['"]\s*:/g;
  let match;
  while ((match = caseRegex.exec(mockSource)) !== null) {
    handled.add(match[1]);
  }

  const emitRegex = /\bthis\.emit\s*\(\s*['"]([a-z][a-z0-9_]*\.[a-zA-Z0-9_]+)['"]/g;
  while ((match = emitRegex.exec(mockSource)) !== null) {
    emitted.add(match[1]);
  }

  return {
    handled,
    emitted,
    all: new Set([...handled, ...emitted]),
  };
}

function parseStoreMethods(storeSource) {
  const requested = new Set();
  const subscribed = new Set();

  const requestRegex = /\brequest(?:<[^()]*>)?\s*\(\s*['"]([a-z][a-z0-9_]*\.[a-zA-Z0-9_]+)['"]/g;
  let match;
  while ((match = requestRegex.exec(storeSource)) !== null) {
    requested.add(match[1]);
  }

  const notifyRegex = /\bonNotification\s*\(\s*['"]([a-z][a-z0-9_]*\.[a-zA-Z0-9_]+)['"]/g;
  while ((match = notifyRegex.exec(storeSource)) !== null) {
    subscribed.add(match[1]);
  }

  return {
    requested,
    subscribed,
    all: new Set([...requested, ...subscribed]),
  };
}

function diffSets(sourceSet, targetSet) {
  return [...sourceSet].filter((item) => !targetSet.has(item)).sort();
}

function main() {
  const docContent = readUtf8(DOC_PATH);
  const typesContent = readUtf8(TYPES_PATH);
  const mockContent = readUtf8(MOCK_PATH);
  const storeContent = readUtf8(STORE_PATH);

  const docMethods = parseDocMethods(docContent);
  const docKinds = parseDocPropertyKinds(docContent);
  const typeKinds = parseTypesPropertyKinds(typesContent);
  const mockMethods = parseMockMethods(mockContent);
  const storeMethods = parseStoreMethods(storeContent);

  const failures = [];

  if (docMethods.size === 0) {
    failures.push('No RPC methods were parsed from docs/rpc_protocol.md.');
  }
  if (mockMethods.all.size === 0) {
    failures.push('No RPC methods were parsed from frontend/src/protocol/mock_client.ts.');
  }
  if (storeMethods.all.size === 0) {
    failures.push('No RPC methods were parsed from frontend/src/stores/editorStore.ts.');
  }
  if (docKinds.size === 0 || typeKinds.size === 0) {
    failures.push('Failed to parse PropertyKind definitions from docs/rpc_protocol.md or types.ts.');
  }

  const storeMissingInDocs = diffSets(storeMethods.all, docMethods);
  if (storeMissingInDocs.length > 0) {
    failures.push(
      `editorStore.ts invokes/subscribes to RPC method(s) missing from docs/rpc_protocol.md: ${storeMissingInDocs.join(', ')}`,
    );
  }

  const storeMissingInMock = diffSets(storeMethods.all, mockMethods.all);
  if (storeMissingInMock.length > 0) {
    failures.push(
      `editorStore.ts invokes/subscribes to RPC method(s) not implemented in mock_client.ts: ${storeMissingInMock.join(', ')}`,
    );
  }

  const mockMissingInDocs = diffSets(mockMethods.all, docMethods);
  if (mockMissingInDocs.length > 0) {
    failures.push(
      `mock_client.ts handles/emits RPC method(s) missing from docs/rpc_protocol.md: ${mockMissingInDocs.join(', ')}`,
    );
  }

  const kindsMissingInDocs = diffSets(typeKinds, docKinds);
  if (kindsMissingInDocs.length > 0) {
    failures.push(
      `PropertyKind union in types.ts has kind(s) missing from docs/rpc_protocol.md: ${kindsMissingInDocs.join(', ')}`,
    );
  }

  const kindsMissingInTypes = diffSets(docKinds, typeKinds);
  if (kindsMissingInTypes.length > 0) {
    failures.push(
      `docs/rpc_protocol.md documents PropertyKind(s) missing from types.ts: ${kindsMissingInTypes.join(', ')}`,
    );
  }

  const docsMissingInMock = diffSets(docMethods, mockMethods.all);

  console.log('RPC Contract Drift Check Summary:');
  console.log(`  docs/rpc_protocol.md : ${docMethods.size} methods, ${docKinds.size} PropertyKinds`);
  console.log(
    `  mock_client.ts       : ${mockMethods.all.size} methods (${mockMethods.handled.size} handlers, ${mockMethods.emitted.size} notifications)`,
  );
  console.log(
    `  editorStore.ts       : ${storeMethods.all.size} methods (${storeMethods.requested.size} requests, ${storeMethods.subscribed.size} subscriptions)`,
  );
  console.log(`  types.ts             : ${typeKinds.size} PropertyKinds`);

  if (docsMissingInMock.length > 0) {
    console.log(
      `  [INFO] Documented methods not yet implemented in mock_client.ts: ${docsMissingInMock.join(', ')}`,
    );
  }

  if (failures.length > 0) {
    console.error('\n[FAIL] RPC contract drift detected:');
    for (const msg of failures) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log('\n[PASS] RPC contract is synchronized across docs, types, mock_client, and editorStore.');
  process.exit(0);
}

main();
