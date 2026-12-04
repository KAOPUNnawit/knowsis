# The AI writes data; engines render it

Models produce structured data validated against Zod schemas, and fixed Engines (the handout template, the ns-peer-tutoring deck, the case site) render it. Models never write the code of a handout, deck or case. This keeps the look and the checks the same whichever model is used, lets smaller local models take part, makes every page checkable by code, and costs fewer output tokens. Playground is the one exception: there the model writes the app, which runs only in a sandboxed frame.
