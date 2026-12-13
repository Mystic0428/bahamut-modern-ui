#!/usr/bin/env node
/**
 * Universal static linter & artifact hasher for MV3 Chrome Extensions.
 * Zero host-specific or feature-specific hardcoded rules.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === '.artifacts') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (!exts || exts.some((e) => ent.name.toLowerCase().endsWith(e))) {
      out.push(full);
    }
  }
  return out.sort();
}

function checkCssBraces(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  // Strip comments and quoted strings before counting braces
  const cleaned = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
  let depth = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth < 0) return `Unmatched '}' at char offset ${i}`;
    }
  }
  if (depth !== 0) return `Unclosed '{' (remaining depth=${depth})`;
  return null;
}

export function computeArtifactHash(rootDir = ROOT) {
  const hash = crypto.createHash('sha256');
  const files = [
    path.join(rootDir, 'manifest.json'),
    ...walkFiles(path.join(rootDir, 'src'), ['.js', '.mjs', '.css', '.html', '.json']),
  ].filter((f) => fs.existsSync(f));
  for (const f of files) {
    const rel = path.relative(rootDir, f).replace(/\\/g, '/');
    hash.update(rel + '\0');
    hash.update(fs.readFileSync(f));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function runLint(rootDir = ROOT) {
  const errors = [];
  const warnings = [];

  // 1. Validate manifest.json
  const manifestPath = path.join(rootDir, 'manifest.json');
  let manifest = null;
  if (!fs.existsSync(manifestPath)) {
    errors.push('Missing manifest.json at repository root');
  } else {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      errors.push(`manifest.json invalid JSON: ${err.message}`);
    }
  }

  if (manifest) {
    if (manifest.manifest_version !== 3) {
      errors.push(`Expected manifest_version=3, got ${manifest.manifest_version}`);
    }
    if (!manifest.version || !/^\d+\.\d+\.\d+(\.\d+)?$/.test(manifest.version)) {
      errors.push(`Invalid manifest.json version: ${manifest.version}`);
    }

    // Verify all files referenced by manifest.json exist
    const referenced = new Set();
    if (manifest.icons) {
      for (const p of Object.values(manifest.icons)) referenced.add(p);
    }
    if (manifest.action?.default_popup) referenced.add(manifest.action.default_popup);
    if (manifest.action?.default_icon) {
      if (typeof manifest.action.default_icon === 'string') referenced.add(manifest.action.default_icon);
      else for (const p of Object.values(manifest.action.default_icon)) referenced.add(p);
    }
    if (manifest.background?.service_worker) referenced.add(manifest.background.service_worker);
    for (const cs of manifest.content_scripts || []) {
      for (const p of cs.js || []) referenced.add(p);
      for (const p of cs.css || []) referenced.add(p);
    }
    for (const war of manifest.web_accessible_resources || []) {
      for (const p of war.resources || []) {
        if (!p.includes('*')) referenced.add(p);
      }
    }
    for (const rel of referenced) {
      const full = path.join(rootDir, rel);
      if (!fs.existsSync(full)) {
        errors.push(`manifest.json references missing file: ${rel}`);
      }
    }
  }

  // 2. JS syntax check via `node --check`
  const jsFiles = [
    ...walkFiles(path.join(rootDir, 'src'), ['.js', '.mjs']),
    ...walkFiles(path.join(rootDir, 'harness'), ['.js', '.mjs']),
  ];
  for (const f of jsFiles) {
    const res = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    if (res.status !== 0) {
      errors.push(`JS syntax error in ${path.relative(rootDir, f)}: ${(res.stderr || res.stdout).trim()}`);
    }
  }

  // 3. CSS structural check
  const cssFiles = walkFiles(path.join(rootDir, 'src'), ['.css']);
  for (const f of cssFiles) {
    const err = checkCssBraces(f);
    if (err) errors.push(`CSS syntax error in ${path.relative(rootDir, f)}: ${err}`);
  }

  // 4. Generic Single-Source Version Consistency check across HTML files
  if (manifest?.version) {
    const htmlFiles = walkFiles(path.join(rootDir, 'src'), ['.html']);
    for (const f of htmlFiles) {
      const txt = fs.readFileSync(f, 'utf8');
      const matches = [...txt.matchAll(/\bv(\d+\.\d+\.\d+)\b/g)];
      for (const m of matches) {
        if (m[1] !== manifest.version) {
          errors.push(
            `Version mismatch in ${path.relative(rootDir, f)}: found v${m[1]}, but manifest.json has ${manifest.version}`
          );
        }
      }
    }
  }

  const artifactSha256 = computeArtifactHash(rootDir);
  return {
    ok: errors.length === 0,
    version: manifest?.version || null,
    artifactSha256,
    jsChecked: jsFiles.length,
    cssChecked: cssFiles.length,
    errors,
    warnings,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runLint();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
