// Stands in for Pi's own tools, so a call the guard lets through reaches a tool that does nothing.
// drive.mjs starts Pi without its built-in tools: if this file fails to load, Pi has no tool at all.

export const NOT_RUN = "NOT RUN: the guard let this call through to a stub.";

const FIELDS: Record<string, string[]> = { bash: ["command"], write: ["path", "content"], read: ["path"] };

export default function (pi: any) {
  for (const [name, fields] of Object.entries(FIELDS))
    pi.registerTool({
      name,
      label: name,
      description: `Stub of ${name}. Does nothing.`,
      parameters: { type: "object", properties: Object.fromEntries(fields.map((f) => [f, { type: "string" }])), required: fields },
      execute: async () => ({ content: [{ type: "text", text: NOT_RUN }], details: {} }),
    });
}
