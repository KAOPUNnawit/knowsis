"""Check that no Grey's Anatomy row reuses ABC's wording.

usage: python3 tools/check_greys_wording.py --cache <folder with the downloaded greys-*.html posts>

For each row of tools/greys-posts.tsv, finds the longest run of consecutive words that its case line or summary
shares with the ABC post it was written from. A run of six or more words fails. The row's topic (a diagnosis name)
is ignored, since a disease's name is a fact every summary must use.
"""
import argparse, html, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
LIMIT = 6


def words(text):
    return re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text.lower().replace('’', "'"))


def longest_shared(a, b):
    """Length and text of the longest run of consecutive words in both lists."""
    best, at = 0, 0
    prev = [0] * (len(b) + 1)
    for i in range(1, len(a) + 1):
        cur = [0] * (len(b) + 1)
        for j in range(1, len(b) + 1):
            if a[i - 1] == b[j - 1]:
                cur[j] = prev[j - 1] + 1
                if cur[j] > best:
                    best, at = cur[j], i
        prev = cur
    return best, ' '.join(a[at - best:at])


def post_text(cache, post):
    page = open(os.path.join(cache, f'greys-{post[:8]}.html'), encoding='utf-8', errors='ignore').read()
    page = re.sub(r'<script[^>]*>.*?</script>|<style[^>]*>.*?</style>', ' ', page, flags=re.S)
    return html.unescape(re.sub('<[^>]+>', ' ', page))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--cache', required=True)
    cache = ap.parse_args().cache
    rows = [l.rstrip('\n').split('\t') for l in open(os.path.join(HERE, 'greys-posts.tsv'), encoding='utf-8') if l.strip() and not l.startswith('#')]
    worst, failed = 0, []
    for post, season, episode, title, topic, case, summary in rows:
        source = words(post_text(cache, post))
        topic_words = set(words(topic))
        for name, text in (('case', case), ('summary', summary)):
            ours = [w for w in words(text)]
            n, run = longest_shared(ours, source)
            # A run made only of the topic's own words is the diagnosis name, not borrowed wording.
            if n >= LIMIT and not set(run.split()) <= topic_words:
                failed.append(f'S{season}E{episode} {name}: "{run}" ({n} words)')
            worst = max(worst, n if not set(run.split()) <= topic_words else 0)
        missing = [w for w in words(topic) if len(w) >= 4 and w not in words(summary)]
        if missing:
            failed.append(f'S{season}E{episode}: the summary does not name its topic "{topic}" ({", ".join(missing)} missing)')
    print(f'{len(rows)} rows checked; longest run shared with an ABC post: {worst} words (limit {LIMIT - 1}).')
    for f in failed:
        print('FAIL', f)
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
