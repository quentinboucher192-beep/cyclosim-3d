// Builds the Windows installer (NSIS, x64) with electron-builder.
// On Windows this is a plain build. On Linux/macOS, electron-builder normally
// runs the NSIS uninstaller stub under Wine; instead we use its built-in
// JavaScript reader (the path it already uses on recent macOS) to extract
// the uninstaller, so no Wine installation is needed.
//
// Every build also writes release/latest.yml + the .blockmap: together with the
// installer they are what the auto-updater downloads. "--publish" uploads the
// three files to a GitHub release (needs a GH_TOKEN environment variable).
const builder = require('electron-builder');

const publish = process.argv.includes('--publish') ? 'always' : 'never';
if (publish === 'always' && !process.env.GH_TOKEN) {
  console.error('GH_TOKEN manquant : créez un jeton GitHub (droit "repo") pour publier la release.');
  process.exit(1);
}

if (process.platform !== 'win32') {
  const macosVersion = require('app-builder-lib/out/util/macosVersion');
  macosVersion.isMacOsCatalina = () => true;
}

builder
  .build({ targets: builder.Platform.WINDOWS.createTarget('nsis', builder.Arch.x64), publish })
  .then((files) => console.log('Installer:', files.filter((f) => f.endsWith('.exe')).join(', ')))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
