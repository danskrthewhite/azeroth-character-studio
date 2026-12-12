import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyGlb } from '../src/asset-integrity.js';
import { MAX_MANIFEST_BYTES, MAX_MODEL_BYTES, parseManifest } from '../src/assets.js';

const [destination, ...packPaths] = process.argv.slice(2);
try {
  if (!destination || !packPaths.length) {
    throw new Error('Usage: npm run catalog:assemble -- OUTPUT_DIR PACK.json [PACK.json ...]');
  }

  const catalog = { version: 1, races: [] };
  const sources = new Map();
  for (const path of packPaths) {
    const file = pathToFileURL(resolve(path));
    const pack = JSON.parse(await readFile(file, 'utf8'));
    parseManifest(pack, file.href);
    for (const race of pack.races) {
      if (sources.has(race.id)) {
        throw new Error(`Character ID ${race.id} is defined in both ${sources.get(race.id)} and ${path}`);
      }
      sources.set(race.id, path);
      catalog.races.push(race);
    }
  }
  if (!catalog.races.length) throw new Error('The input packs contain no characters');

  const output = resolve(destination);
  await mkdir(join(output, 'models'), { recursive: true });
  const staging = await mkdtemp(join(output, '.catalog-'));
  try {
    const modelDigests = new Map();
    const modelFiles = new Set();
    for (const race of catalog.races) {
      const pack = pathToFileURL(resolve(sources.get(race.id)));
      for (const body of race.bodies) {
        for (const appearance of body.appearances) {
          const asset = new URL(appearance.url, pack);
          if (asset.protocol === 'https:') continue;
          // Source files are explicitly mapped by the maintainer. Only publish validated GLB bytes.
          let digest = modelDigests.get(asset.href);
          if (!digest) {
            const info = await stat(asset);
            if (!info.isFile() || info.size > MAX_MODEL_BYTES) throw new Error(`Invalid model file: ${asset.href}`);
            const bytes = await readFile(asset);
            const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
              ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            await verifyGlb(buffer);
            const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
            const resources = [...(json.buffers ?? []), ...(json.images ?? [])];
            if (resources.some(({ uri }) => uri && !uri.startsWith('data:'))) {
              throw new Error(`GLB has external dependencies: ${asset.href}`);
            }
            digest = createHash('sha256').update(bytes).digest('hex');
            modelDigests.set(asset.href, digest);
            const filename = `${digest}.glb`;
            if (!modelFiles.has(filename)) {
              await writeFile(join(staging, filename), bytes);
              modelFiles.add(filename);
            }
          }
          if (appearance.sha256 && appearance.sha256.toLowerCase() !== digest) {
            throw new Error(`SHA-256 mismatch for ${appearance.url} in ${sources.get(race.id)}`);
          }
          appearance.url = `models/${digest}.glb`;
          appearance.sha256 = digest;
        }
      }
    }

    parseManifest(catalog, 'https://catalog.invalid/manifest.json');
    const json = JSON.stringify(catalog) + '\n';
    if (Buffer.byteLength(json) > MAX_MANIFEST_BYTES) throw new Error('Catalog exceeds the app’s manifest size limit');
    await writeFile(join(staging, 'manifest.json'), json);
    for (const filename of modelFiles) await rename(join(staging, filename), join(output, 'models', filename));
    await rename(join(staging, 'manifest.json'), join(output, 'manifest.json'));
    console.log(`Assembled ${catalog.races.length} character entries and ${modelFiles.size} local GLBs in ${output}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
