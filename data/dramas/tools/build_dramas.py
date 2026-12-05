"""Rebuild dramas/episodes.tsv from its five sources.

usage: python3 data/dramas/tools/build_dramas.py [--cache DIR]

Downloads each source with curl into the cache folder, parses it, checks every row against
the source text, and writes dramas/episodes.tsv. The reviewed choices live in tools/dramas/:
which Good Doctor conditions are real patient cases, which episode each Grey's Anatomy post
covers, and the Cells at Work! keywords. The build stops if any row fails its check.
"""
import argparse, html, json, os, re, subprocess, sys, tempfile, time, urllib.parse

# data/dramas/ holds the list; its tools/ folder holds this script and the reviewed TSV inputs.
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REVIEWED = os.path.join(ROOT, 'tools')
SHOWS = ['House M.D.', "Grey's Anatomy", 'The Good Doctor', 'Cells at Work!', 'Cells at Work! Code Black']
HOUSE_LIST = 'https://house.fandom.com/wiki/List_of_medical_diagnoses'
GOOD_DOCTOR_API = 'https://the-good-doctor.fandom.com/api.php'
WIKI_API = 'https://en.wikipedia.org/w/api.php'
CAW_PAGES = [('Cells at Work!', 'List_of_Cells_at_Work!_episodes'), ('Cells at Work! Code Black', 'Cells_at_Work!_Code_Black')]
SUMMARY_LIMIT = 280
WIKITEXT_TOKENS = ('[[', ']]', '{{', '}}', "''", '----')


def fetch(cache, name, url):
    path = os.path.join(cache, name)
    if not os.path.exists(path):
        subprocess.run(['curl', '-sS', '-L', '-m', '60', '-A', 'Mozilla/5.0 (lecture-handout-prompt)', '-o', path, url], check=True)
        time.sleep(1)
    return open(path, encoding='utf-8').read()


def api(base, **params):
    return base + '?' + urllib.parse.urlencode(dict(params, format='json'))


def wikitext(cache, name, base, page):
    return json.loads(fetch(cache, name, api(base, action='parse', page=page, prop='wikitext')))['parse']['wikitext']['*']


def strip(s):
    s = re.sub(r'<ref[^>]*/>', '', s)
    s = re.sub(r'<ref[^>]*>.*?</ref>', '', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', ' ', s)
    s = re.sub(r'<[^>]+>', '', s)
    while re.search(r'\{\{[^{}]*\}\}', s):
        s = re.sub(r'\{\{[^{}]*\}\}', '', s)
    s = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', s)
    s = re.sub(r'\[https?://\S+ ([^\]]*)\]', r'\1', s)
    s = html.unescape(s.replace("'''", '').replace("''", ''))
    return re.sub(r'\s+', ' ', s).strip()


def split_sentences(text):
    parts, start = [], 0
    for m in re.finditer(r'(?<=[.!?])\s+(?=[A-Z"“])', text):
        before = text[start:m.start()]
        tok = re.search(r'(?:^|[\s(\["“\'])([A-Za-z.]+)\.$', before)
        if tok:
            w = tok.group(1)
            if w in ('Dr', 'Drs', 'Mr', 'Mrs', 'Ms', 'St', 'Mt', 'Jr', 'Sr', 'U.S', 'No', 'vs', 'etc', 'a.m', 'p.m'):
                continue
            if len(w) == 1 and w.isupper():
                prev = re.search(r'\b([A-Za-z]+)\s+' + w + r'\.$', before)
                if not (prev and prev.group(1).lower() in ('hepatitis', 'vitamin', 'type', 'grade', 'stage', 'group', 'class')):
                    continue
        parts.append(text[start:m.start()].strip())
        start = m.end()
    tail = text[start:].strip()
    if tail:
        parts.append(tail)
    return parts


def trim_summary(text, limit=SUMMARY_LIMIT, focus=None):
    if len(text) <= limit:
        return text
    if focus and focus.lower() not in text[:limit - 1].lower() and focus.lower() in text[-(limit - 2):].lower():
        return '… ' + text[-(limit - 2):].split(' ', 1)[-1].lstrip(' ,;:-')
    return text[:limit - 1].rsplit(' ', 1)[0].rstrip(' ,;:-') + '…'


def summarize(text, limit=SUMMARY_LIMIT):
    sents = split_sentences(text)
    if not sents:
        return ''
    if len(sents[0]) > limit:
        return trim_summary(sents[0], limit)
    if len(sents) >= 2 and len(sents[0]) + 1 + len(sents[1]) <= limit:
        return sents[0] + ' ' + sents[1]
    return sents[0]


def table_rows(text):
    """Each data row of every wikitable in text, as raw cells, with rowspans filled in."""
    attr = re.compile(r'^\s*((?:rowspan|colspan|style|class|scope|align|width)\s*=[^|\[]*)\|(.*)$', re.S)
    for table in re.findall(r'\{\|(.*?)(?:\n\|\}|\Z)', text, re.S):
        rows, cur, carry = [], None, {}
        for line in table.split('\n'):
            if line.startswith('|-'):
                if cur is not None:
                    rows.append(cur)
                cur = []
            elif line.startswith('!'):
                cur = None
            elif line.startswith('|') and not line.startswith('|+') and cur is not None:
                cur += line[1:].split('||')
            elif cur:
                cur[-1] += '\n' + line
        if cur:
            rows.append(cur)
        for cells in rows:
            out, col = [], 0
            while cells or col in carry:
                if col in carry:
                    value, left = carry.pop(col)
                    out.append(value)
                    if left > 1:
                        carry[col] = (value, left - 1)
                else:
                    cell = cells.pop(0)
                    m = attr.match(cell)
                    if m:
                        span = re.search(r'rowspan\s*=\s*"?(\d+)', m.group(1))
                        cell = m.group(2)
                        if span and int(span.group(1)) > 1:
                            carry[col] = (cell, int(span.group(1)) - 1)
                    out.append(cell)
                col += 1
            yield out


def house_summaries(cache):
    summaries = {}
    for season in range(1, 9):
        page = f'House_season_{season}'
        src = wikitext(cache, page + '.json', WIKI_API, page)
        for block in re.findall(r'\{\{Episode list(.*?)\n[ \t]*\}\}', src, re.S):
            num = strip(template_field(block, 'EpisodeNumber2') or template_field(block, 'EpisodeNumber'))
            raw = template_field(block, 'ShortSummary')
            raw = re.split(r'(?:\n|^)\s*(?:----+|<hr|\'\'Final diagnosis)', raw, maxsplit=1, flags=re.I)[0]
            if num and raw:
                summaries[(str(season), num)] = summarize(strip(raw))
    return summaries


def house(cache, errors):
    summaries = house_summaries(cache)
    src = wikitext(cache, 'house.json', 'https://house.fandom.com/api.php', 'List_of_medical_diagnoses')
    parts = re.split(r'(?:<tabber>|\|-\|)\s*Season (\d+)=', src)
    rows = {}
    for i in range(1, len(parts), 2):
        for cells in table_rows(parts[i + 1]):
            num, title, patient, dx = (strip(c) for c in cells[:4])
            dx = dx.rstrip('.').strip()
            if not dx or dx == '?':
                continue
            row = rows.get((parts[i], num, dx))
            if row:
                if patient not in ('', '?') and patient not in row[5].split(', '):
                    row[5] += ', ' + patient
                continue
            summary = summaries.get((parts[i], num), '')
            if not summary:
                errors.append(f'House S{parts[i]}E{num} ({title}): no Wikipedia summary')
            target = re.search(r'\[\[([^\]|]+)', cells[1])
            link = 'https://house.fandom.com/wiki/' + urllib.parse.quote((target.group(1) if target else title).strip().replace(' ', '_'))
            rows[(parts[i], num, dx)] = ['House M.D.', parts[i], num, title, dx, patient, summary, link]
    return list(rows.values())


def template_field(block, name):
    m = re.search(r'(?:^|\n)[ \t]*\|\s*' + name + r'\s*=(.*?)(?=\n[ \t]*\|\s*\w+\s*=|\Z)', block, re.S)
    return m.group(1).strip() if m else ''


def cells_at_work(cache, errors):
    keywords = {tuple(r[:4]): r[4] for r in reviewed('cells-at-work-keywords.tsv')}
    rows = []
    for show, page in CAW_PAGES:
        src = wikitext(cache, page + '.json', WIKI_API, page)
        seasons = re.split(r'\n==\s*Season (\d+)\s*==', src)
        if len(seasons) == 1:
            seasons = ['', '1', src]
        for i in range(1, len(seasons), 2):
            for block in re.findall(r'\{\{Episode list(.*?)\n[ \t]*\}\}', seasons[i + 1], re.S):
                num = strip(template_field(block, 'EpisodeNumber2') or template_field(block, 'EpisodeNumber'))
                if not num:
                    pair = [strip(template_field(block, k + n)) for k in ('EpisodeNumber2_', 'EpisodeNumber_') for n in '12']
                    num = '-'.join(pair[:2]) if pair[0] else '-'.join(pair[2:])
                if '(ONA)' in num:
                    continue
                title = strip(template_field(block, 'Title'))
                topics = [title] if title else [strip(template_field(block, 'Title_' + n)) for n in '12']
                title = title or ' / '.join(topics)
                raw_summary = template_field(block, 'ShortSummary')
                text = (strip(raw_summary) + ' ' + title).lower()
                for topic in topics:
                    key = (show, seasons[i], num, topic)
                    if key not in keywords:
                        errors.append(f'{key}: no reviewed keywords')
                        continue
                    errors += [f'{key}: {w!r} not in its summary' for w in keywords[key].split(', ') if w.lower() not in text]
                    seg = raw_summary
                    if len(topics) > 1:
                        m = re.search(r'"' + re.escape(topic) + r'"\s*:\s*(.*?)(?:\n\s*"|\Z)', raw_summary, re.S)
                        if m:
                            seg = m.group(1)
                    rows.append([show, seasons[i], num, title, topic, keywords[key], summarize(strip(seg)), 'https://en.wikipedia.org/wiki/' + page])
    return rows


def good_doctor(cache, errors):
    members = json.loads(fetch(cache, 'gd-episodes.json', api(GOOD_DOCTOR_API, action='query', list='categorymembers',
                                                              cmtitle='Category:Episodes', cmlimit=500, cmnamespace=0)))
    titles = [p['title'] for p in members['query']['categorymembers']]
    pages = {}
    for n in range(0, len(titles), 40):
        batch = json.loads(fetch(cache, f'gd-batch-{n}.json', api(GOOD_DOCTOR_API, action='query', prop='revisions', rvprop='content',
                                                                  rvslots='main', titles='|'.join(titles[n:n + 40]), formatversion=2)))
        for p in batch['query']['pages']:
            pages[p['title']] = p['revisions'][0]['slots']['main']['content']
    episodes = {}
    for title, w in pages.items():
        s, e = re.search(r'partOfSeason\s*=\s*(\d+)', w), re.search(r'episodeNumber\s*=\s*(\d+)', w)
        sections = re.findall(r'\n==\s*(?:Synopsis|Plot|Summary|Full Summary|Plot Summary)\s*==\n(.*?)(?=\n==[^=]|\Z)', w, re.S)
        episodes[f'{s.group(1)}x{e.group(1)}'] = (s.group(1), e.group(1), title, strip(' '.join(sections)).replace('’', "'"))
    rows = []
    for key, term in reviewed('good-doctor-keep.tsv'):
        s, e, title, text = episodes[key]
        sents = split_sentences(text)
        idx = next((i for i, x in enumerate(sents) if term.lower() in x.lower()), None)
        if idx is None:
            errors.append(f'Good Doctor {key}: {term!r} not in its plot summary')
            continue
        sentence = sents[idx]
        words, at = sentence.split(), len(sentence[:sentence.lower().find(term.lower())].split())
        a, b = max(0, at - 15), min(len(words), at + 15)
        case = ('… ' if a else '') + ' '.join(words[a:b]) + (' …' if b < len(words) else '')
        summary = sentence
        if len(sentence) < 90 and idx > 0 and len(sents[idx - 1]) + 1 + len(sentence) <= SUMMARY_LIMIT:
            summary = sents[idx - 1] + ' ' + sentence
        summary = trim_summary(summary, focus=term)
        rows.append(['The Good Doctor', s, e, title, term, case, summary, 'https://the-good-doctor.fandom.com/wiki/' + urllib.parse.quote(title.replace(' ', '_'))])
    return rows


def greys(cache, errors):
    # The case line and summary are our own words, written from the post's facts; the post is fetched only to
    # confirm that it names the topic. tools/check_greys_wording.py confirms no wording is ABC's.
    rows = []
    for post, season, episode, title, topic, case, summary in reviewed('greys-posts.tsv'):
        url = f'https://abc.com/news/{post}/category/740480'
        page = html.unescape(fetch(cache, f'greys-{post[:8]}.html', url))
        if topic.lower() not in page.lower():
            errors.append(f"Grey's post {post}: {topic!r} not in the post")
        rows.append(["Grey's Anatomy", season, episode, title, topic, case, summary, url])
    return rows


def reviewed(name):
    return [l.rstrip('\n').split('\t') for l in open(os.path.join(REVIEWED, name), encoding='utf-8') if l.strip() and not l.startswith('#')]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--cache', help='folder for downloaded sources (default: a new temporary folder)')
    cache = ap.parse_args().cache or tempfile.mkdtemp(prefix='dramas-')
    os.makedirs(cache, exist_ok=True)
    errors = []
    rows = house(cache, errors) + greys(cache, errors) + good_doctor(cache, errors) + cells_at_work(cache, errors)
    errors += [f'bad row {r}' for r in rows if len(r) != 8 or any(not f.strip() or '\t' in f or '\n' in f for f in r)]
    for r in rows:
        if len(r) == 8:
            s = r[6]
            if len(s) < 20 or any(tok in s for tok in WIKITEXT_TOKENS) or re.search(r'&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);', s):
                errors.append(f'bad summary for {r[0]} S{r[1]}E{r[2]}: {s!r}')
    if errors:
        sys.exit('\n'.join(errors))
    number = lambda ep: int(re.match(r'\d+', ep).group(0)) if re.match(r'\d+', ep) else 999
    rows.sort(key=lambda r: (SHOWS.index(r[0]), int(r[1]), number(r[2]), r[2]))
    with open(os.path.join(ROOT, 'episodes.tsv'), 'w', encoding='utf-8') as f:
        f.write('show\tseason\tepisode\ttitle\ttopic\tcase\tsummary\tlink\n' + ''.join('\t'.join(r) + '\n' for r in rows))
    print(f'{len(rows)} rows written to data/dramas/episodes.tsv (sources cached in {cache})')
    for show in SHOWS:
        print(f'  {show}: {sum(r[0] == show for r in rows)}')


if __name__ == '__main__':
    main()
