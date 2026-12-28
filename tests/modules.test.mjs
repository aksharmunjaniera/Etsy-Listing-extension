// The panel has no build step, so a missing import would only show when that code runs. This finds it before.
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
test("every name used in a panel module is declared or imported",()=>{
  const run=spawnSync(process.execPath,["--expose-internals",fileURLToPath(new URL("./scope-check.cjs",import.meta.url)),fileURLToPath(new URL("../extension/",import.meta.url))],{encoding:"utf8"});
  assert.equal(run.stdout.trim(),"0 problems",run.stdout+run.stderr);
});
