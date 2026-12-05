# Medical drama list

`episodes.tsv` lists episodes of five shows with the disease or medical topic each one features. The prompt reads it to write the Netflix-based learning line of a handout page, and it never takes an episode from memory.

## Columns

| Column | Content |
|---|---|
| `show` | House M.D., Grey's Anatomy, The Good Doctor, Cells at Work! or Cells at Work! Code Black |
| `season` | Season number |
| `episode` | Number within the season. A two-part episode is a range such as `12-13`. A special is `Special`. |
| `title` | Episode title |
| `topic` | The diagnosis or medical topic, as the source names it |
| `case` | The patient, a short case line, or keywords from the episode summary |
| `summary` | One or two sentences describing what happens in the episode, capped at 280 characters |
| `link` | The page to read about the episode |

## Sources

The list has 429 rows.

| Show | Rows | Source | How the rows were made |
|---|---|---|---|
| House M.D. | 182, covering 173 of 177 episodes | [House wiki, List of medical diagnoses](https://house.fandom.com/wiki/List_of_medical_diagnoses) and Wikipedia ([House season 1](https://en.wikipedia.org/wiki/House_season_1) through [House season 8](https://en.wikipedia.org/wiki/House_season_8)) | Every diagnosis in the season tables. The list gives none for S6E1, S6E2, S6E14, and S6E17. Patients who share a diagnosis share a row. The summary takes the first one or two sentences from the matching Wikipedia episode entry, with any `Final diagnosis` footer removed. The link opens the episode's page on the House wiki. |
| Grey's Anatomy | 78, from seasons 6 to 9 | [ABC, Grey's Anatomy Medical Case File](https://abc.com/show/b7d90f97-dbb2-4ab5-b141-f9cbeae53581/category/740480), all 78 posts | One row per post. The episode is the one the post names, or the one that aired on the post date, confirmed against the episode's Wikipedia summary or the Grey's Anatomy wiki. Two posts carry another post's title on ABC, so their rows follow the post's text. The case line and the summary are the Synapse team's own words, written from the facts in the post: the disease, how it presented or was diagnosed, and what happens to the patient. They reuse no wording from ABC. |
| The Good Doctor | 133, covering 80 of 126 episodes | [The Good Doctor wiki](https://the-good-doctor.fandom.com/wiki/The_Good_Doctor), episode pages | Named conditions in each episode's plot summary, kept after reading the sentence around them. Patient cases stay. Differentials the team ruled out, risks that never happened, family history, and later mentions of a running storyline were dropped. The summary uses the complete sentence naming the condition, plus the preceding sentence when the matched sentence is under 90 characters and both fit within 280 characters. |
| Cells at Work! | 23, seasons 1 and 2 | [Wikipedia, List of Cells at Work! episodes](https://en.wikipedia.org/wiki/List_of_Cells_at_Work!_episodes) | One row per episode, or per segment when an episode has two. The keywords and the one- or two-sentence summary come from the episode or segment summary on Wikipedia. The Pocari Sweat web episode, an advert version of episode 11, is left out. |
| Cells at Work! Code Black | 13 | [Wikipedia, Cells at Work! Code Black](https://en.wikipedia.org/wiki/Cells_at_Work!_Code_Black) | Same method as Cells at Work! |

## Checks

The build stops when any of these fails:

- Every House M.D. row matches a Wikipedia episode summary from `House_season_1` through `House_season_8`.
- Every Grey's Anatomy topic appears in the text of its ABC post.
- Run separately, `tools/check_greys_wording.py --cache <dir>` fails if a Grey's Anatomy case line or summary shares a run of six or more words with its ABC post, or does not name its topic. At the rewrite (5 Dec 2026) the longest shared run was five words.
- Every Good Doctor condition appears in its own episode's plot summary, and the `case` column quotes that sentence.
- Every Cells at Work! keyword appears in its episode's summary.
- Every row has all eight fields.
- Every `summary` is at least 20 characters long and contains no leftover wikitext tokens (`[[`, `]]`, `{{`, `}}`, `''`, `----`) or HTML entities.

Every House link was also checked against the wiki on 2 December 2026, and each opened an existing episode page.

## Known gaps

- Grey's Anatomy: the Medical Case File ran from season 6 to the end of season 9, so other seasons have no rows.
- The Good Doctor: an episode whose plot summary names no specific condition has no row.

## Rebuild

Run this from the repository root:

```
python3 tools/build_dramas.py
```

The script downloads the sources with curl, applies the reviewed choices, runs the checks and rewrites `episodes.tsv`. It needs only Python 3 and curl. The reviewed choices are three files in `tools/`:

- `good-doctor-keep.tsv` lists the conditions kept for each episode. To add one, add a line with the episode (`3x16`), a tab, and the condition exactly as the plot summary writes it.
- `greys-posts.tsv` maps each ABC post to its episode and gives its topic, our case line and our summary. The first column is the post's ID in its abc.com link.
- `cells-at-work-keywords.tsv` gives the keywords for each Cells at Work! episode.
