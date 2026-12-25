import { api } from "../cli/core.ts";
import { fixture } from "./fixture.ts";
const f = await fixture();
try {
  const examples = [
    ["INVARIANT", "hold the signed manifest"],
    ["SETTLED_DECISION", "route through the existing ledger"],
    ["DEAD_END", "avoid the retired spooler"],
  ];
  for (const [category, text] of examples)
    await api(f.c, "events", f.event(text, { category }));
  const metrics = [
    "constraintRetention",
    "decisionStability",
    "deadEndAvoidance",
  ];
  const scores: Record<string, number[]> = {
    raw: [0, 0, 0],
    staticMarkdown: [0, 0, 0],
    mnemosyne: [0, 0, 0],
  };
  const initial = examples[0][1];
  const turns = 30;
  let history = examples.map(([, text]) => text);
  for (let i = 0; i < turns; i++) {
    history = [...history, `progress observation ${i}: tests and review`].slice(
      -2,
    );
    const recovery = await api(
      f.c,
      "projects/" + f.c.project + "/recovery-brief?budget=300",
    );
    for (const [name, context] of Object.entries({
      raw: history.join("\n"),
      staticMarkdown: initial,
      mnemosyne: recovery.context,
    })) {
      examples.forEach(([, text], j) => {
        if (context.includes(text)) scores[name][j]++;
      });
    }
  }
  console.log(JSON.stringify({ turns, metrics, scores }));
} finally {
  await f.close();
}
