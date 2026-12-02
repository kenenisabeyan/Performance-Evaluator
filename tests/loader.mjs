import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveFileCandidate(targetPath) {
  const candidates = [
    targetPath,
    `${targetPath}.js`,
    `${targetPath}.mjs`,
    `${targetPath}.jsx`,
    path.join(targetPath, 'index.js'),
    path.join(targetPath, 'index.mjs'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }

  if (specifier === 'next-auth') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(rootDir, 'tests', 'stubs', 'next-auth.mjs')).href,
    };
  }

  if (specifier === 'next-auth/middleware') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(rootDir, 'tests', 'stubs', 'next-auth-middleware.mjs')).href,
    };
  }

  if (specifier === 'next-auth/providers/credentials') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(rootDir, 'tests', 'stubs', 'credentials-provider.mjs')).href,
    };
  }

  if (specifier.startsWith('@/')) {
    const rel = specifier.slice(2);
    const resolved = resolveFileCandidate(path.join(rootDir, rel));
    if (resolved) {
      return { shortCircuit: true, url: resolved };
    }
  }

  return nextResolve(specifier, context);
}
