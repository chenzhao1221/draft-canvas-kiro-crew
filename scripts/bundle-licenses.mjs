import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function copyBundleLicenses(root, destination, inputs) {
  const directories = new Set();
  for (const input of inputs) {
    const parts = input.split(/[\\/]/);
    const index = parts.lastIndexOf('node_modules');
    if (index < 0) continue;
    const depth = parts[index + 1].startsWith('@') ? 3 : 2;
    directories.add(parts.slice(0, index + depth).join('/'));
  }

  const licenses = [...directories].sort().map((directory) => {
    const manifestPath = join(root, directory, 'package.json');
    const { name, version } = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const licensePath = join(root, directory, 'LICENSE');
    if (!existsSync(licensePath)) throw new Error(`Missing license text for ${name}@${version}`);
    return `${name}@${version}\n\n${readFileSync(licensePath, 'utf8').trimEnd()}`;
  });
  for (const file of ['LICENSE', 'NOTICE']) cpSync(join(root, file), join(destination, file));
  writeFileSync(join(destination, 'THIRD_PARTY_LICENSES.txt'), `${licenses.join('\n\n--------\n\n')}\n`);
}
