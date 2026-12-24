const { spawnSync } = require("child_process");
const fs = require("fs");
const run = (cmd, args, cwd, env, file) => {
  const mergedEnv = { ...process.env, ...env };
  const res = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 100 * 1024 * 1024, cwd, shell: true, env: mergedEnv });
  const out = (res.stdout || "") + (res.stderr || "") + (res.status ? `\nEXIT ${res.status}\n` : "");
  fs.writeFileSync(file, out, "utf8");
  console.log(cmd, args.join(" "), "->", file, "status", res.status);
};
run("npm", ["run", "typecheck"], "C:/Users/Sid/krikbuzz/backend/api", {}, "C:/Users/Sid/krikbuzz/backend/api/test-results/typecheck.log");
run("npm", ["test"], "C:/Users/Sid/krikbuzz/backend/api", {}, "C:/Users/Sid/krikbuzz/backend/api/test-results/vitest.log");
run("npm", ["run", "build"], "C:/Users/Sid/krikbuzz/backend/api", {}, "C:/Users/Sid/krikbuzz/backend/api/test-results/build.log");
const integrationEnv = { DATABASE_URL: "postgresql://postgres:krikbuzz-local-test@localhost:55432/krikbuzz", REDIS_URL: "redis://localhost:56379" };
run("node", ["scripts/local-integration.mjs"], "C:/Users/Sid/krikbuzz/backend/api", integrationEnv, "C:/Users/Sid/krikbuzz/backend/api/test-results/integration.log");
console.log("done");
