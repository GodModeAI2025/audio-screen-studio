// Produce notices from the exact npm tarballs used for this build. Do not fetch
// external texts while building or when the signed application is opened.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function notices(bundles) {
  const read = (file) => readFile(file, 'utf8');
  const lock = JSON.parse(await read('package-lock.json'));
  const root = 'AufnahmeStudio · Mac und eigener Studiodienst\n\n' + (await read('../LICENSE'));
  const marked = '\nGitHub und das verlinkte Logo sind Marken von GitHub, Inc. · https://brand.github.com/\n';
  const notice = new Map();
  const packages = Object.entries(lock.packages).filter(([path]) => path);
  for (const [path, entry] of packages) {
    const files = await readdir(path).catch((error) => {
      if (error.code === 'ENOENT' && entry.optional) return null;
      throw error;
    });
    if (!files) continue;
    const info = JSON.parse(await read(join(path, 'package.json')));
    if (info.version !== entry.version || info.license !== entry.license) throw Error('Lockdatei prüfen · ' + path);
    const file = files.find((n) => /^licen[cs]e(\..+)?$/i.test(n));
    let terms;
    if (file) terms = await read(join(path, file));
    if (info.name === 'data-uri-to-buffer')
      terms = (await read(join(path, 'README.md'))).split(/\nLicense\n-+\n/)[1];
    if (!terms && info.name.startsWith('@esbuild/')) terms = await read('node_modules/esbuild/LICENSE.md');
    if (!terms?.trim()) throw Error('Fehlender Lizenztext · ' + path);
    notice.set(
      path.replace(/^node_modules\//, ''),
      '\n\n' +
        info.name +
        ' ' +
        info.version +
        ' · ' +
        info.license +
        ' · https://www.npmjs.com/package/' +
        info.name +
        '/v/' +
        info.version +
        '\n\n' +
        terms.trimEnd() +
        '\n',
    );
  }
  const texts = (names) =>
    [...names]
      .sort()
      .map((name) => {
        if (!notice.has(name)) throw Error('Unbekanntes Modul · ' + name);
        return notice.get(name);
      })
      .join('');
  const web = root + marked + '\nDrittanbieter des Medienfensters und Gästezugangs\n' + texts(bundles);
  for (const name of ['dist/Bridge/Lizenzen.txt', 'dist/Lizenzen.txt']) await writeFile(name, web);
  await writeFile(
    'dist/Service-Lizenzen.txt',
    root +
      marked +
      '\nInstallierte npm-Pakete des Studiodienstes einschließlich der Bauwerkzeuge\n' +
      texts(notice.keys()),
  );
  console.log(
    'Lizenzen · ' +
      bundles.size +
      ' Pakete im Medienfenster, ' +
      notice.size +
      ' installierte Pakete einschließlich Build.',
  );
}
