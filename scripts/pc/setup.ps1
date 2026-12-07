# Knowsis: set up the Windows PC (RX 9070 XT) for development, local models and speech-to-text.
# Run in PowerShell as your normal user:  powershell -ExecutionPolicy Bypass -File scripts\pc\setup.ps1
# Safe to run again: winget skips what is already installed.

$ErrorActionPreference = 'Continue'

$packages = @(
  @{ Id = 'Git.Git';            Why = 'git and Git Bash (the key wizard runs in Git Bash)' },
  @{ Id = 'GitHub.cli';         Why = 'gh, for issues and PRs' },
  @{ Id = 'OpenJS.NodeJS.LTS';  Why = 'Node 24 for Knowsis Studio' },
  @{ Id = 'pnpm.pnpm';          Why = 'pnpm, the workspace package manager' },
  @{ Id = 'astral-sh.uv';       Why = 'uv, which installs Python 3.12 for the Companion' },
  @{ Id = 'DenoLand.Deno';      Why = 'Deno, which yt-dlp needs for YouTube downloads' },
  @{ Id = 'Ollama.Ollama';      Why = 'Ollama, the local model server' }
)

foreach ($p in $packages) {
  Write-Host "`n==> $($p.Id): $($p.Why)" -ForegroundColor Cyan
  winget install --id $p.Id -e --silent --accept-source-agreements --accept-package-agreements
}

# Ollama reads 4,096 tokens at a time by default and silently drops the rest, and it answers no website. Knowsis needs both changed.
[Environment]::SetEnvironmentVariable('OLLAMA_CONTEXT_LENGTH', '32768', 'User')
[Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', 'https://knowsis.vercel.app,https://kaopunnawit.github.io', 'User')

Write-Host @"

Done with installs. Quit Ollama from the tray and start it again, so it reads its new settings. Open a NEW terminal so PATH updates, then:

  1. AMD driver: keep AMD Software (Adrenalin) current; whisper.cpp's Vulkan build uses it.
  2. gh auth login
  3. gh repo clone KAOPUNnawit/knowsis; cd knowsis
  4. bash scripts/wizard-keys.sh          (in Git Bash: writes .env)
  5. pnpm install; pnpm check
  6. cd companion; uv sync --extra asr --extra dev; uv run pytest
  7. uv run python scripts/setup_whisper_cpp.py --variant vulkan --model large-v3
  8. uv run knowsis-companion doctor
  9. ollama pull gpt-oss:20b; ollama pull gemma4:12b

Training (PyTorch on ROCm 7.2.1, Python 3.12) is a separate step: see docs/handoff/ for the test run.
"@
