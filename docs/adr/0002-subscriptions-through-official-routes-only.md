# Subscriptions only through official routes

Knowsis never uses Claude Free/Pro/Max or Google AI Pro/Ultra logins. Anthropic's consumer terms (updated 20 Feb 2026) forbid those tokens in any other product, the Agent SDK included, and Google disables accounts that use Gemini CLI or Antigravity logins in third-party tools. Knowsis reaches models through API keys, local model servers and OpenAI's official Sign in with ChatGPT, which covers open-source, locally hosted apps (the Knowsis App only). Claude and Gemini subscribers run the same pipelines through the Skill Pack inside their vendor's own tools. Accepted on 4 Dec 2026.

Do not add a "log in with Claude" or "log in with Google AI" path, and do not drive a vendor's CLI with a user's subscription from inside Knowsis, even if it seems to work.
