// Automated isolated NSIS test for the CyberClock Start with Windows hook.
//
// Compiles a small MUI2 installer that includes the real
// `src-tauri/installer.nsh` with its registry keys redirected to a per-run HKCU
// subtree, then drives the real Finish-page checkbox on a private desktop. It
// verifies fresh installs, existing registrations, silent/passive and update
// paths, plus normal and update uninstall cleanup without touching the user's
// own Run entry or installed copy.
//
// Usage: npm run test:installer
// Needs Windows and a local NSIS toolchain (Tauri's cache, a system install or
// MAKENSIS pointing at makensis.exe). CI installs NSIS before running it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN_VALUE = 'CyberClock';
const HELPER = path.join(root, 'scripts', 'drive-nsis-page.ps1');
const INSTALLER_HOOK = path.join(root, 'src-tauri', 'installer.nsh');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function findMakensis() {
  const candidates = [];
  if (process.env.MAKENSIS) candidates.push(process.env.MAKENSIS);
  const local = process.env.LOCALAPPDATA;
  if (local) {
    candidates.push(path.join(local, 'tauri', 'NSIS', 'makensis.exe'));
    candidates.push(path.join(local, 'tauri', 'NSIS', 'Bin', 'makensis.exe'));
  }
  candidates.push(
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NSIS', 'makensis.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NSIS', 'Bin', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'NSIS', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'NSIS', 'Bin', 'makensis.exe'),
  );
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, 'makensis.exe'));
  }
  const makensis = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!makensis) {
    throw new Error(
      'makensis.exe not found. Set MAKENSIS or install NSIS (Tauri cache or system install).',
    );
  }
  const parent = path.dirname(makensis);
  const nsisDir = fs.existsSync(path.join(parent, 'Include')) ? parent : path.dirname(parent);
  return fs.existsSync(path.join(nsisDir, 'Include')) ? { makensis, nsisDir } : { makensis, nsisDir: null };
}

function setupRegistryHelpers(testRoot) {
  const keys = {
    run: `${testRoot}\\Run`,
    uninstall: `${testRoot}\\Uninstall`,
    manufacturer: `${testRoot}\\Manufacturer`,
  };
  const reg = (args) => spawnSync('reg.exe', args, { encoding: 'utf8', windowsHide: true });
  const get = (key, value) => {
    const result = reg(['query', `HKCU\\${key}`, '/v', value]);
    if (result.status !== 0) return null;
    const line = result.stdout
      .split(/\r?\n/)
      .find((candidate) => candidate.includes(value) && /\bREG_\w+\b/.test(candidate));
    if (!line) return null;
    return line.replace(/^.*?\bREG_\w+\s+/, '').trim();
  };
  const has = (key, value) => reg(['query', `HKCU\\${key}`, '/v', value]).status === 0;
  const set = (key, value, data) => {
    const result = reg(['add', `HKCU\\${key}`, '/v', value, '/t', 'REG_SZ', '/d', data, '/f']);
    assert(result.status === 0, `reg add failed for ${key}\\${value}: ${result.stderr}`);
  };
  const reset = () => {
    reg(['delete', `HKCU\\${testRoot}`, '/f']);
  };
  return { keys, get, has, set, reset, cleanup: reset };
}

function writeHarnessScript(file, { keys }) {
  const q = (value) => value.replace(/\//g, '\\');
  const script = `Unicode true
!include LogicLib.nsh
!include FileFunc.nsh
!include nsDialogs.nsh
!include MUI2.nsh

!define PRODUCTNAME "CyberClock"
!define MAINBINARYNAME "CyberClock"
!define UNINSTKEY "${q(keys.uninstall)}"
!define MANUPRODUCTKEY "${q(keys.manufacturer)}"
!define SHCTX HKCU
!define CC_RUN_KEY "${q(keys.run)}"
!define CC_RUN_VALUE "${RUN_VALUE}"
!define CC_UNINSTALL_KEY "${q(keys.uninstall)}"

Var PassiveMode
Var UpdateMode

Name "CyberClock"
OutFile "harness.exe"
InstallDir "$LOCALAPPDATA\\CyberClockStartupHarness"
RequestExecutionLevel user
ShowInstDetails nevershow

!include "${q(INSTALLER_HOOK)}"

Function .onInit
  ClearErrors
  \${GetOptions} $CMDLINE "/P" $R0
  \${IfNot} \${Errors}
    StrCpy $PassiveMode 1
  \${EndIf}
  ClearErrors
  \${GetOptions} $CMDLINE "/UPDATE" $R0
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
FunctionEnd

Function un.onInit
  ClearErrors
  \${GetOptions} $CMDLINE "/UPDATE" $R0
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
FunctionEnd

Function SkipIfPassive
  \${If} $PassiveMode = 1
    Abort
  \${EndIf}
FunctionEnd

!insertmacro MUI_PAGE_INSTFILES
!insertmacro NSIS_HOOK_PREFINISHPAGE
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "Install"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\\uninstall.exe"
  !insertmacro NSIS_HOOK_PREINSTALL
  !insertmacro NSIS_HOOK_POSTINSTALL
SectionEnd

Section "Uninstall"
  !insertmacro NSIS_HOOK_PREUNINSTALL
  !insertmacro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\\uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
`;
  fs.writeFileSync(file, script);
}

function compileHarness({ makensis, nsisDir }, nsi, workDir) {
  const env = { ...process.env };
  if (nsisDir) env.NSISDIR = nsisDir;
  const result = spawnSync(makensis, ['/V2', '/WX', '/NOCONFIG', nsi], {
    cwd: workDir,
    env,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  assert(
    result.status === 0,
    `makensis failed compiling the startup harness:\n${result.stdout}\n${result.stderr}`,
  );
  return path.join(workDir, 'harness.exe');
}

function runPowerShellPage(harness, installDir, checkbox) {
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      HELPER,
      '-Exe',
      harness,
      '-InstallDir',
      installDir,
      '-Checkbox',
      checkbox,
    ],
    { encoding: 'utf8', timeout: 45000, windowsHide: true },
  );
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  assert(result.status === 0, `installer page automation failed for ${checkbox}:\n${output}`);
  const value = (name) => {
    const match = output.match(new RegExp(`^${name}=(\\d+)$`, 'm'));
    assert(match, `missing ${name} in page automation output:\n${output}`);
    return Number(match[1]);
  };
  return { initial: value('INITIAL'), after: value('AFTER') };
}

function runInstaller(exe, args, label) {
  const result = spawnSync(exe, args, {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert(
    result.status === 0,
    `${label} exited ${result.status}:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, label, timeoutMs = 12000) {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${label}`);
    await delay(100);
  }
}

async function main() {
  if (process.platform !== 'win32') {
    console.log('SKIP installer startup test (Windows only)');
    return;
  }
  assert(fs.existsSync(INSTALLER_HOOK), `missing installer hook at ${INSTALLER_HOOK}`);
  assert(fs.existsSync(HELPER), `missing page automation helper at ${HELPER}`);
  const toolchain = findMakensis();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberclock-nsis-'));
  const testRoot = `Software\\CyberGems\\InstallerTest\\CyberClock-${process.pid}-${Date.now()}`;
  const registry = setupRegistryHelpers(testRoot);
  const { keys } = registry;
  const expected = (installDir) => `"${path.win32.join(installDir, 'CyberClock.exe')}" --startup`;
  const results = [];
  const record = (name) => {
    results.push(name);
    console.log(`PASS ${name}`);
  };

  try {
    const nsi = path.join(workDir, 'harness.nsi');
    writeHarnessScript(nsi, { keys });
    const harness = compileHarness(toolchain, nsi, workDir);
    registry.reset();

    // 1. Fresh install: a checked Finish page writes the app's --startup
    //    command. The fresh default is ON for CyberClock (recorded exception).
    {
      registry.reset();
      const dir = path.join(workDir, 'install-checked');
      const states = runPowerShellPage(harness, dir, 'keep');
      assert(states.initial === 1, `fresh checkbox should start checked, got ${states.initial}`);
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'checked install should write Run');
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'installer should write the uninstaller');
      record('fresh install default checked writes the startup Run entry');
    }

    // 2. Leaving the fresh checkbox unchecked removes any registration.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-unchecked');
      const states = runPowerShellPage(harness, dir, 'unchecked');
      assert(states.initial === 1 && states.after === 0, `unchecking failed: ${JSON.stringify(states)}`);
      assert(!registry.has(keys.run, RUN_VALUE), 'unchecked install must not write Run');
      record('fresh install unchecked leaves startup off');
    }

    // 3. An interactive update with an existing Run entry prechecks the box
    //    and rewrites the command for the new install folder.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-existing-on');
      registry.set(keys.uninstall, 'DisplayVersion', '1.17.0');
      registry.set(keys.run, RUN_VALUE, '"C:\\Old\\CyberClock.exe" --startup');
      const states = runPowerShellPage(harness, dir, 'keep');
      assert(states.initial === 1, `existing Run entry should precheck, got ${states.initial}`);
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'upgrade should update the Run path');
      record('existing Run entry prechecks and updates the command');
    }

    // 4. An interactive update with startup off keeps the box unchecked.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-existing-off');
      registry.set(keys.uninstall, 'DisplayVersion', '1.17.0');
      const states = runPowerShellPage(harness, dir, 'keep');
      assert(states.initial === 0, `existing off state should uncheck, got ${states.initial}`);
      assert(!registry.has(keys.run, RUN_VALUE), 'existing off state must stay off');
      record('interactive update preserves startup off');
    }

    // 5. Silent fresh installs skip the page and apply the documented fresh
    //    default (ON for CyberClock).
    {
      registry.reset();
      const dir = path.join(workDir, 'install-silent-fresh');
      runInstaller(harness, ['/S', `/D=${dir}`], 'silent fresh install');
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'silent install should complete');
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'silent fresh install should write Run');
      record('silent fresh install applies the ON default');
    }

    // 6. Silent updates preserve an existing registration and update its path.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-silent-update-on');
      registry.set(keys.uninstall, 'DisplayVersion', '1.17.0');
      registry.set(keys.run, RUN_VALUE, '"C:\\Old\\CyberClock.exe" --startup');
      runInstaller(harness, ['/S', `/D=${dir}`], 'silent update install');
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'silent update should preserve Run');
      record('silent update preserves startup on');
    }

    // 7. Silent updates preserve an existing off state.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-silent-update-off');
      registry.set(keys.uninstall, 'DisplayVersion', '1.17.0');
      runInstaller(harness, ['/S', `/D=${dir}`], 'silent update install');
      assert(!registry.has(keys.run, RUN_VALUE), 'silent update must preserve startup off');
      record('silent update preserves startup off');
    }

    // 8. Passive updates skip the Finish page and preserve the current state.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-passive-update');
      registry.set(keys.uninstall, 'DisplayVersion', '1.17.0');
      registry.set(keys.run, RUN_VALUE, '"C:\\Old\\CyberClock.exe" --startup');
      runInstaller(harness, ['/S', '/P', `/D=${dir}`], 'passive update install');
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'passive update should preserve Run');
      record('passive update skips the page and preserves startup');
    }

    // 9. Normal uninstall removes the registration.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-uninstall');
      runPowerShellPage(harness, dir, 'keep');
      assert(registry.has(keys.run, RUN_VALUE), 'checked install should seed Run');
      const uninstaller = path.join(dir, 'uninstall.exe');
      const runner = path.join(workDir, 'uninstall-runner-normal.exe');
      fs.copyFileSync(uninstaller, runner);
      runInstaller(runner, ['/S', `_?=${dir}`], 'normal uninstall');
      await waitFor(() => !fs.existsSync(dir), 'normal uninstall to finish');
      assert(!registry.has(keys.run, RUN_VALUE), 'normal uninstall must remove Run');
      record('normal uninstall removes the startup registration');
    }

    // 10. Update-mode uninstall leaves the existing registration intact.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-update-uninstall');
      runPowerShellPage(harness, dir, 'keep');
      const existing = registry.get(keys.run, RUN_VALUE);
      const uninstaller = path.join(dir, 'uninstall.exe');
      const runner = path.join(workDir, 'uninstall-runner-updated.exe');
      fs.copyFileSync(uninstaller, runner);
      runInstaller(runner, ['/S', '/UPDATE', `_?=${dir}`], 'updated uninstall');
      await waitFor(() => !fs.existsSync(dir), 'updated uninstall to finish', 20000);
      assert(registry.get(keys.run, RUN_VALUE) === existing, 'updated uninstall must preserve Run');
      record('updated uninstall preserves the startup registration');
    }

    console.log(`INSTALLER PASS: ${results.length} isolated Start with Windows scenarios`);
  } finally {
    registry.cleanup();
    const started = Date.now();
    for (;;) {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
        break;
      } catch (error) {
        if (Date.now() - started > 10000) {
          console.warn(`Could not remove temp folder ${workDir}: ${error.message}`);
          break;
        }
        await delay(200);
      }
    }
  }
}

main().catch((error) => {
  console.error('INSTALLER FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
