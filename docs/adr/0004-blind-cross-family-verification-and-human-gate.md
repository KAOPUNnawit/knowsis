# Blind cross-family verification and a human publish gate

Every Claim goes through rule checks in code, then a verifier from a different model family than the writer, which sees only the Claim and the evidence its Citation points to, never the writer's reasoning. Every Flag needs a person's Review, and nothing is published while a high-severity Flag is open. A model reviewing its own output tends to repeat its own mistakes, and in medical education a wrong fact learned today can become a wrong decision for a patient later.

## Consequences

- A preset whose writer and verifier share a family shows a warning; the Fully local preset pairs different open-model families for the same reason.
- The verifier prompt never receives the writer's chain of thought or draft notes.
