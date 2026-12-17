import { randomUUID, createHash, randomBytes } from "node:crypto";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function project(name = "sample") {
  const project = randomUUID(),
    repo = randomUUID(),
    key = randomBytes(32).toString("hex");
  async function call(
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
    token = key,
  ) {
    const r = await fetch(
      (process.env.MNEMOSYNE_URL || "http://127.0.0.1:8787") +
        "/api/v1/" +
        path,
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!r.ok) throw Error(path + " " + r.status);
    return r.json() as Promise<any>;
  }
  await call(
    "projects",
    { name, project, repo, tokenHash: hash(key) },
    "POST",
    process.env.MNEMOSYNE_TOKEN,
  );
  const event = (payload: string, extra: object = {}) => ({
    payload,
    id: randomUUID(),
    project,
    repo,
    session: "s1",
    agent: "generic",
    timestamp: new Date(),
    type: "result",
    branch: "main",
    commit: "abc123",
    ...extra,
  });
  return { call, event, repo, project, key };
}
