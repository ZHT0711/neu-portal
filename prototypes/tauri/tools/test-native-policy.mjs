// Compile the real policy module, with no WebView/SDK dependency and no writes to Cargo.lock.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const crate = fileURLToPath(new URL('../src-tauri/', import.meta.url));
const lock = path.join(crate,'Cargo.lock');
const version = readFileSync(lock,'utf8').match(/^name = "serde_json"\r?\nversion = "(\d+\.\d+\.\d+)"/m)?.[1];
if (!version) throw new Error('serde_json missing from native lockfile');
const urlVersion = readFileSync(lock,'utf8').match(/^name = "url"\r?\nversion = "(\d+\.\d+\.\d+)"/m)?.[1];
if (!urlVersion) throw new Error('url missing from native lockfile');
const dir = mkdtempSync(path.join(tmpdir(),'neu-account-policy-'));
try {
  mkdirSync(path.join(dir,'src'));
  writeFileSync(path.join(dir,'Cargo.toml'), '[package]\nname="neu-policy-harness"\nversion="0.0.0"\nedition="2021"\npublish=false\n[dependencies]\nserde_json="='+version+'"\nurl="='+urlVersion+'"\n');
  copyFileSync(lock,path.join(dir,'Cargo.lock'));
  writeFileSync(path.join(dir,'src/lib.rs'), '#[cfg(test)]\n#[path = '+JSON.stringify(path.join(crate,'src/account_data.rs'))+']\nmod account_data;\n#[cfg(test)]\n#[path = '+JSON.stringify(path.join(crate,'src/session_recovery.rs'))+']\nmod session_recovery;\n');
  const result=spawnSync('cargo',['test','--manifest-path',path.join(dir,'Cargo.toml'),'--lib'],{stdio:'inherit'});
  if (result.error) throw result.error;
  process.exitCode=result.status ?? 1;
} finally { rmSync(dir,{recursive:true,force:true}); }
