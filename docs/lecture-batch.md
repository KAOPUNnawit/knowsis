# Lecture command and batch recipe

One command turns a lecture link or file into a Lecture Format file. A short shell loop does it for a whole course, on a server too, and a stopped run resumes without paying for the same work twice.

The command runs the same Lecture Pipeline as the Lecture screen. No Stage is written twice.

## One lecture

1. Run `pnpm install`, then put the keys in `.env` at the repo root (`bash scripts/wizard-keys.sh` writes it). `.env.example` names the variables. A YouTube link needs `GEMINI_API_KEY` for the transcriber, plus the key of the Preset's writer.
2. Run it from the repo root.

```sh
pnpm lecture https://youtu.be/QYNaUkXtS-E --duration 1:38:05 --out lectures/cvs
```

It writes two files into `--out`, named after the video id, the file name followed by a short code made from its full path, or for another link a short code made from the link:

- `QYNaUkXtS-E.lecture.json`, the Lecture Format file, checked against its schema before it is written.
- `QYNaUkXtS-E.job.json`, the Job. It is the resume file.

| Input | What happens |
| --- | --- |
| A public YouTube link | Gemini reads the video in 15-minute windows. `--duration` is required, because the command line has no player to read the length from. |
| A media file | The Companion transcribes it on this computer, and a model only analyses the transcript. |
| Another link (Google Drive, MDCU E-Learning, HLS) | The Companion fetches and transcribes it. Add `--browser chrome` to let it use that browser's sign-in. |

The Companion must be running for the last two (`cd companion && uv run knowsis-companion serve`). The command says so when it is not. `--preset` picks a Preset (`best` by default, `balanced`, `budget`, `openai`, `local`), the same choice as in AI connections.

The file is a draft. Its Flags are the model's, and no person has reviewed them (ADR 0004).

## Resume without paying twice

The Job is saved after every 15-minute window and after the analysis, so a stopped run loses at most the window in flight. Run the same command again and it continues from the Job. A file's Job is tied to its full path, so moving or renaming the file or its folder starts that lecture again. A finished Job makes no model call and no network request, and writes the same file again.

If the Companion transcribes a file or link, the Job is saved as soon as the transcript arrives, so a stop during the analysis does not repeat the transcription. A stop during the Companion's own transcription restarts it, which costs time and no money.

A Job file the command cannot read stops the run with a message. Delete it to start that lecture again.

## A whole course

Write one line per lecture, with the link and, for YouTube, its length. A file path must have no spaces: the loop splits each line at its first space. Give a file with spaces in its name to `pnpm lecture` directly, in quotes.

```text
https://youtu.be/QYNaUkXtS-E 1:38:05
https://youtu.be/XXXXXXXXXXX 58:20
```

```sh
#!/bin/sh
# ./course.sh links.txt lectures/cvs
mkdir -p "$2"
: > "$2/failed.txt"
while read -r link length || [ -n "$link" ]; do
  [ -n "$link" ] || continue
  pnpm lecture "$link" ${length:+--duration "$length"} --preset balanced --out "$2" \
    || echo "$link" >> "$2/failed.txt"
done < "$1"
```

Stop it whenever you like and run it again. Finished lectures cost nothing, the one that was running resumes, and the lectures that failed in the last run (listed in `failed.txt`) are tried again. On a server, start it under `nohup`, `tmux` or a systemd unit.

Run one loop per links file. Two loops on the same lecture would both pay for it.

## How this differs from FlickMan

[FlickMan](https://github.com/docchula/FlickMan) transcribes whole courses in production (`app/Transcription/TranscriptionPipeline.php`, read at commit `46a1225`). It gave this recipe its shape: one queue per course, and progress saved per video so a stopped run continues instead of starting over. The recipe keeps less.

| | FlickMan | This recipe |
| --- | --- | --- |
| Queue | A database row per video, with a status | A links file |
| Saved progress | The row's `state`: audio pieces, attempts and results | The Job file: windows done and their segments |
| Two runners | A lease on the row (`locked_until`, `locked_by`) | None. Run one loop per links file |
| Failure | Gives up on a video after 5 failures in a row | Records it in `failed.txt` and goes on. The next run tries it again |
| Model calls | Vertex AI and Claude batch jobs, which are slower and cheaper | Direct calls, so a lecture finishes in minutes at the full price |
| Result | An article stored on the video | A Lecture Format file |

Batch prices are not used here. Add them only if a course is large enough to need them.
