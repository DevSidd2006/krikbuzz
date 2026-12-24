const { spawnSync } = require("child_process");
const fs = require("fs");
const run = (cmd, args, cwd, file) => {
  const res = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 100 * 1024 * 1024, cwd, shell: true });
  const out = (res.stdout || "") + (res.stderr || "") + (res.status ? `\nEXIT ${res.status}\n` : "");
  fs.writeFileSync(file, out, "utf8");
  console.log(cmd, args.join(" "), "->", file, "status", res.status);
};
run("npm", ["run", "typecheck"], "C:/Users/Sid/krikbuzz/frontend/web", "C:/Users/Sid/krikbuzz/frontend/web/test-results/typecheck.log");
run("npm", ["run", "build"], "C:/Users/Sid/krikbuzz/frontend/web", "C:/Users/Sid/krikbuzz/frontend/web/test-results/build.log");
run("node", ["scripts/check-contrast.mjs"], "C:/Users/Sid/krikbuzz/frontend/web", "C:/Users/Sid/krikbuzz/frontend/web/test-results/contrast.log");
console.log("done");
