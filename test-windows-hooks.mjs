// Module hooks for test-windows.mjs: rules.ts gets Windows path rules and a Windows home and temp
// directory, so its Windows behaviour can be checked on any OS. Only rules.ts is redirected.
const shims = {
  path: `data:text/javascript,${encodeURIComponent(`
    import path from "node:path";
    export default path.win32;
  `)}`,
  os: `data:text/javascript,${encodeURIComponent(`
    import os from "node:os";
    export default { ...os, homedir: () => "C:\\\\Users\\\\tester", tmpdir: () => "C:\\\\Users\\\\tester\\\\AppData\\\\Local\\\\Temp" };
  `)}`,
};

export async function resolve(specifier, context, next) {
  const name = specifier.replace(/^node:/, "");
  if (context.parentURL?.endsWith("/rules.ts") && Object.hasOwn(shims, name)) return { url: shims[name], shortCircuit: true };
  return next(specifier, context);
}
