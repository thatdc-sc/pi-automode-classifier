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
const { bashVerdict, fileVerdict, makeScope, readVerdict } = await import("./rules.ts");

const project = "C:\\Code\\project";
const scope = () => makeScope(project, ["C:\\Users\\tester\\.pi\\agent\\settings.json"], { piDirs: ["C:\\Users\\tester\\.pi\\agent"] });

let failures = 0;
const check = (want, got, label) => {
  if (got.action !== want) failures++;
  console.log(`${got.action === want ? "PASS" : "FAIL"}: [${want}] ${label}${got.action === want ? "" : ` -> ${got.action} (${got.reason})`}`);
};
const bash = (want, command) => check(want, bashVerdict(command, scope()), command);
const file = (want, tool, target) => check(want, fileVerdict(tool, target, scope()), `${tool} ${target}`);
const read = (want, target) => check(want, readVerdict("read", target, scope()) ?? { action: "allow", reason: "" }, `read ${target}`);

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

// Credential places, also when the read tool gets a Windows path with backslashes.
read("ask", "C:\\Users\\tester\\.azure\\msal_token_cache.json");
read("ask", "C:\\Users\\tester\\.kube\\config");
read("ask", "C:\\Users\\tester\\.config\\gh\\hosts.yml");
read("ask", "C:\\Users\\tester\\.docker\\config.json");
read("ask", "C:/Users/tester/.azure/msal_token_cache.json");
read("allow", "C:\\Users\\tester\\.ssh\\known_hosts");
read("allow", "C:\\Users\\tester\\.aws\\config");
bash("ask", "cat /c/Users/tester/.kube/config");

// Unchanged: ordinary work inside the project.
file("allow", "write", "src\\notes.txt");
bash("allow", "rm -rf bin obj");

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
