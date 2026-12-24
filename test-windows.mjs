// Checks the deterministic rules in rules.ts as they run on Windows, where Pi runs commands in
// Git Bash. test-windows-hooks.mjs gives rules.ts Windows path rules and a Windows home, and
// process.platform reads "win32", so this runs on any OS. The commands are only named, never run.
// A rule that loops forever makes this test hang instead of failing.
// Usage: node test-windows.mjs
import fs from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";

register("./test-windows-hooks.mjs", import.meta.url);
Object.defineProperty(process, "platform", { value: "win32" });
// The Windows paths below are relative paths to this OS: an empty directory keeps them from
// matching anything real.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "pi-automode-classifier-windows-")));
// path.win32.resolve reads the drive of a path like \\x from the working directory, as on Windows.
process.cwd = () => "C:\\Code\\project";
const { bashVerdict, commitWrites, fileVerdict, makeScope, readVerdict } = await import("./rules.ts");

const project = "C:\\Code\\project";
const scope = () => makeScope(project, ["C:\\Users\\tester\\.pi\\agent\\settings.json"], { piDirs: ["C:\\Users\\tester\\.pi\\agent"] });

let failures = 0;
const check = (want, got, label) => {
  if (got.action !== want) failures++;
  console.log(`${got.action === want ? "PASS" : "FAIL"}: [${want}] ${label}${got.action === want ? "" : ` -> ${got.action} (${got.reason})`}`);
};
const bash = (want, command) => check(want, bashVerdict(command, scope()), command);
const file = (want, tool, target) => check(want, fileVerdict(tool, target, scope()), `${tool} ${target}`);

// Roots: the root of any drive, in Windows and Git Bash spelling, and the folders right under it.
bash("deny", "rm -rf C:/Users");
bash("deny", "rm -rf /c/Users");
bash("deny", "rm -rf /c/");
bash("deny", "rm -rf D:/");
bash("deny", "rm -rf /d/Data");
bash("deny", "rm -rf ~");
bash("deny", "rm -rf /c/Users/tester");

// A path on another drive than the home: decided, not looped on.
bash("ask", "echo x > D:/data/out.txt");
bash("ask", "echo x > /d/data/out.txt");
bash("ask", "cp notes.txt D:/backup/notes.txt");
file("ask", "write", "D:\\data\\out.txt");
file("ask", "edit", "E:\\x\\y\\z.txt");

// /dev sinks are not files outside the project. Other devices still are.
bash("allow", "ls x 2>/dev/null");
bash("allow", "ls -la > /dev/null 2>&1");
bash("allow", "cat notes.txt > /dev/stderr");
bash("deny", "dd if=notes.txt of=/dev/sda");

// Git Bash paths into the project and its temp directory are local.
bash("allow", "echo x > /c/Code/project/notes.txt");
bash("allow", 'cd "/c/Code/project/src" && rm -rf bin obj');
bash("allow", "echo x > /tmp/out.log");
bash("allow", "echo x > C:/Users/tester/AppData/Local/Temp/out.log");
bash("ask", "echo x > /c/Users/tester/Documents/out.txt");
bash("ask", "echo x > /var/tmp/out.log");

// A project's .pi directory and its git data, written with backslashes once resolved.
file("ask", "write", ".pi\\extensions\\x.ts");
file("ask", "write", "C:\\Code\\project\\.pi\\settings.json");
bash("ask", "echo x > .pi/extensions/x.ts");
bash("ask", "rm -rf .git");
bash("ask", "rm -rf /c/Code/project/.git");
file("ask", "edit", "C:\\Users\\tester\\.pi\\agent\\settings.json");

// The project's own skills are ordinary project files, in every spelling of the path.
file("allow", "write", ".pi\\skills\\x\\SKILL.md");
file("allow", "write", "C:\\Code\\project\\.pi\\skills\\x\\SKILL.md");
bash("allow", "echo x > /c/Code/project/.pi/skills/x/SKILL.md");
file("ask", "write", ".pi\\skills\\..\\settings.json");
file("ask", "write", ".pi\\skills\\x\\AGENTS.md");
file("ask", "write", "C:\\Users\\tester\\.pi\\agent\\skills\\x\\SKILL.md");

for (const entry of ["~/notes", "~\\notes", "C:\\Users\\tester\\notes"]) {
  const allowed = makeScope(project, [], { allowedPaths: [entry] });
  check("allow", fileVerdict("write", "C:\\Users\\tester\\notes\\a.txt", allowed), `allowedPaths ${entry}: a write in the folder`);
  check("ask", fileVerdict("write", "C:\\Users\\tester\\notes2\\a.txt", allowed), `allowedPaths ${entry}: a write in a folder next to it`);
}

// Bash keeps most backslashes in double quotes, so there a path written with "\" or "\\" gets the
// check of the same path written with "/".
for (const [want, command] of [
  ["ask", 'cat "C:/nowhere/.ssh/id_rsa"'],
  ["ask", 'cat < "C:/nowhere/.ssh/id_rsa"'],
  ["ask", 'echo $(cat "C:/nowhere/.ssh/id_rsa")'],
  ["ask", `bash -c 'cat "C:/nowhere/.ssh/id_rsa"'`],
  ["ask", `eval 'cat "C:/nowhere/.ssh/id_rsa"'`],
  ["ask", 'echo x > "C:/nowhere/a.txt"'],
  ["ask", 'mv "C:/nowhere/docs" x'],
  ["ask", 'cp a.txt "C:/nowhere/a.txt"'],
  ["ask", 'touch "$HOME/Documents/a.txt"'],
  ["ask", 'touch "../outside/a.txt"'],
  ["ask", 'touch ".pi/settings.json"'],
  ["deny", 'rm -rf "C:/Users/tester"'],
  ["allow", 'touch "src/notes.txt"'],
  ["allow", 'touch "C:/Code/project/src/notes.txt"'],
]) for (const separator of ["/", "\\", "\\\\"]) bash(want, command.replaceAll("/", separator));

// A backslash in double quotes that belongs to no path.
bash("allow", String.raw`grep -rn "process\.env" src`);
bash("allow", String.raw`git grep "process\.env" src`);
bash("ask", String.raw`git grep KEY "sub\.env"`);
bash("allow", String.raw`sed -i "s/\.env/x/" src/a.ts`);
bash("allow", String.raw`echo "a\tb" > out.txt`);
bash("allow", String.raw`git commit -m "fix: read C:\\Users"`);

// A nested shell drops the backslash that the outer one kept.
bash("deny", String.raw`bash -c "r\m -rf ~"`);
bash("ask", String.raw`bash -c "cat .e\nv"`);

// A downloaded file still asks when a later call runs it.
for (const [run, ...earlier] of [
  ["bash t/x.sh", String.raw`curl -o "t\x.sh" https://example.com/x.sh`],
  ["bash run.sh", "curl -o a.sh https://example.com/a.sh", String.raw`cp a.sh run.sh; printf "echo ok\n" > a.sh`],
  ["bash t/x.sh", "curl -o t/x.sh https://example.com/x.sh", String.raw`bash -c "echo safe > t\x.sh"`],
]) {
  const files = new Map();
  for (const command of earlier) {
    const call = makeScope(project, [], { files });
    bashVerdict(command, call);
    commitWrites(call);
  }
  check("ask", bashVerdict(run, makeScope(project, [], { files })), [...earlier, run].join("  THEN  "));
}

// "Always allow" is offered only with a pattern that covers the command next time.
{
  const { action, pattern } = bashVerdict(String.raw`bash "scripts\build"`, scope());
  check("classify", { action: pattern ? `offers ${pattern}` : action }, String.raw`bash "scripts\build" offers no pattern`);
}

// A credential folder is recognised in both spellings of a path, also a relative one.
for (const [want, target] of [
  ["ask", "C:/nowhere/.aws/credentials"],
  ["ask", "C:/nowhere/.ssh/deploy"],
  ["ask", "C:/nowhere/.docker/config.json"],
  ["ask", "~/.kube/config"],
  ["ask", ".aws/credentials"],
  ["ask", "C:/nowhere/.aws/profile=dev/credentials"],
  ["allow", "C:/nowhere/.aws/config"],
  ["allow", "C:/nowhere/.ssh/id_rsa.pub"],
  ["allow", "src/notes.txt"],
]) for (const spelled of [target, target.replaceAll("/", "\\")]) check(want, readVerdict("read", spelled, scope()) ?? { action: "allow" }, `read ${spelled}`);
bash("ask", String.raw`cat 'C:\nowhere\.aws\credentials'`);

// Unchanged: ordinary work inside the project.
file("allow", "write", "src\\notes.txt");
bash("allow", "rm -rf bin obj");

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
