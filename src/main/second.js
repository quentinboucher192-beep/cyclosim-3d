// A second window of the application with an account apart: its own profile, rides,
// plan and clan. For whoever keeps the server, to see what the others see.
const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const WORD = '--compte-essai';
const here = process.argv.includes(WORD), own = app.getPath('userData');
const dir = here ? `${own} - compte de test` : own, other = `${own} - compte de test`;
const file = (name) => path.join(other, name);
const read = (name) => {
  try {
    return fs.readFileSync(file(name), 'utf8').trim();
  } catch {
    return '';
  }
};

// Before anything reads or writes the data. « effacer »: asked for by the test account.
function settle() {
  if (!here) return;
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(file('effacer'))) for (const f of fs.readdirSync(dir)) {
    if (f === 'invitation.txt') continue;
    try {
      fs.rmSync(path.join(dir, f), { recursive: true, force: true, maxRetries: 3 });
    } catch (e) {
      console.warn('second', f, e.message);
    }
  }
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

const joined = (yes) => {
  if (!here) return;
  if (yes) {
    fs.writeFileSync(file('compte.txt'), 'oui');
    fs.rmSync(file('invitation.txt'), { force: true });
  } else fs.rmSync(file('compte.txt'), { force: true });
};
const invitation = () => (here ? read('invitation.txt') : '');
// (an invitation lasts seven days)
const wants = () => {
  if (read('compte.txt')) return false;
  try {
    return Date.now() - fs.statSync(file('invitation.txt')).mtimeMs > 6 * 864e5;
  } catch {
    return true;
  }
};

/** Opens it; line: the invitation it may use */
function open(line) {
  if (here) throw new Error('Vous êtes déjà dans la fenêtre de test.');
  fs.mkdirSync(other, { recursive: true });
  if (line) fs.writeFileSync(file('invitation.txt'), line);
  const args = app.isPackaged ? [WORD] : [...process.argv.slice(1).filter((a) => !a.startsWith('--remote-debugging') && !a.startsWith('--inspect')), WORD];
  const p = spawn(process.execPath, args, { detached: true, stdio: 'ignore' });
  p.on('error', (e) => console.warn('second', e.message));
  p.unref();
}

/** The test account starts again from nothing the next time it is opened */
function forget() {
  if (!here) throw new Error('Seul le compte de test peut être effacé ainsi.');
  fs.writeFileSync(file('effacer'), '');
  setTimeout(() => app.quit(), 300);
}

module.exports = { here, settle, joined, invitation, wants, open, forget, name: here ? ' (compte de test)' : '' };
