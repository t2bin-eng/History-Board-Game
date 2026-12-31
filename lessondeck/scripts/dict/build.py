"""영어사전 자료 만들기 (v1.12, SPEC 5장 "영어사전 자료").

받아 둔 원본으로 public/dict/ 의 파일을 만든다. 앱을 빌드할 때는 돌리지 않는다 (만든 파일을 저장소에 둔다).

  pip install wordfreq lemminflect
  python -I scripts/dict/build.py <krdict XML 폴더> <kengdic.tsv> <WordNet dict 폴더> <ipa-dict en_US.txt> <scripts/dict/own.tsv> <public/dict>

원본과 이용 조건은 public/dict/LICENSE.txt
"""

import collections, csv, glob, json, math, multiprocessing, os, re, sys, xml.etree.ElementTree as ET

BAD = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")
VAL = re.compile(r'^(.* val=")(.*)(" ?/>\s*)$')
AMP = re.compile(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)")
KPOS = {"명사": "n", "의존 명사": "n", "대명사": "o", "수사": "o", "동사": "v", "보조 동사": "v", "형용사": "a", "보조 형용사": "a", "관형사": "a", "부사": "r", "감탄사": "o"}
LEVEL = {"초급": 3.0, "중급": 2.0, "고급": 0.9}
# 수업 화면에 비치므로 욕설·음란한 말은 넣지 않는다
DROP = set("fuck fucking fucked fucker motherfucker shit shitty bullshit bitch cunt cock dick pussy whore slut porn porno pornographic pornography nigger nigga faggot fag asshole ass arse dildo blowjob cum jizz tits boobs wank wanker twat gonna wanna gotta kinda coon coitus copulate copulation lovemaking bitch-girl call-girl".split())
DROP_KO = set("깜둥이 검둥이 껌둥이 흰둥이 튀기 병신 반병신 계집 계집애 계집아이 계집종 허튼계집 성교 성교하다 성행위 교접 방사 밤일 화냥년 창녀 갈보 잡놈 잡년 개새끼 쪽발이 되놈 왜놈 절름발이 벙어리 귀머거리 소경 언청이 곰보 난쟁이 불구자 정신병자 미치광이 쪼다 등신 바보천치 콜걸".split())


def feats(e):
    return {x.get("att"): x.get("val") for x in e.findall("feat")}


def read_krdict(path):
    """한국어기초사전 XML 한 파일 → (표제어, 품사, 등급, 뜻 차례, 영어 대역, 우리말 풀이)"""
    out, p = [], ET.XMLPullParser(["end"])
    for line in open(path, encoding="utf-8", errors="replace"):
        line = BAD.sub("", line)
        m = VAL.match(line)
        if m:  # 값 안의 < 와 " 를 바로잡는다 (원본의 잘못된 자리)
            line = m[1] + AMP.sub("&amp;", m[2]).replace("<", "&lt;").replace('"', "&quot;") + m[3]
        p.feed(line)
        for _, e in p.read_events():
            if e.tag != "LexicalEntry":
                continue
            g, lemma = feats(e), e.find("Lemma")
            pos = KPOS.get(g.get("partOfSpeech"))
            if lemma is not None and pos and g.get("lexicalUnit") == "단어":
                head = feats(lemma).get("writtenForm")
                for i, s in enumerate(e.findall("Sense")):
                    for q in s.findall("Equivalent"):
                        f = feats(q)
                        if f.get("language") == "영어" and f.get("lemma"):
                            out.append((head, pos, g.get("vocabularyLevel"), i, f["lemma"], feats(s).get("definition") or ""))
            e.clear()
    return out


def norm(t):
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", t).replace("’", "'")
    t = re.sub(r"\s+", " ", t).strip(" .!?~·")
    return re.sub(r"^(to|a|an|the) (?=\S)", "", t, flags=re.I)


def glosses(text):
    for part in text.split(";"):
        bits = part.split(",")
        yield from (norm(b) for b in (bits if all(len(b.split()) <= 2 for b in bits) else [part]))


def root(h):
    """꼴만 다른 말의 뿌리: 싱글거리다 · 싱글대다 · 싱글싱글하다 → 싱글"""
    r = re.sub(r"(거리다|대다|하다|되다|이다|히|이)$", "", h)
    half = len(r) // 2
    return r[:half] if len(r) >= 4 and len(r) % 2 == 0 and r[:half] == r[half:] else r or h


def read_wordnet(folder):
    """낱말 → [(품사, 풀이, 예문, 비슷한 말)] (자주 쓰는 뜻부터), 품사마다 쓰인 횟수"""
    syn = {}
    names = {"noun": "n", "verb": "v", "adj": "a", "adv": "r"}
    for name, pos in names.items():
        for line in open(f"{folder}/data.{name}", encoding="utf-8"):
            if line.startswith("  "):
                continue
            head, _, gloss = line.partition("|")
            f = head.split()
            n = int(f[3], 16)
            words = [re.sub(r"\((a|p|ip)\)$", "", f[4 + 2 * k]).replace("_", " ") for k in range(n)]
            defs = re.split(r';\s*(?=")', gloss.strip())
            ex = [x.strip().strip('"').strip() for x in defs[1:]]
            syn[pos + f[0]] = (words, defs[0].strip().rstrip(";"), [x for x in ex if x and "--" not in x])
    count = {}
    for line in open(f"{folder}/index.sense", encoding="utf-8"):
        key, off, _num, tag = line.split()
        lemma, rest = key.split("%", 1)
        pos = {"1": "n", "2": "v", "3": "a", "4": "r", "5": "a"}[rest[0]]
        count[(lemma.replace("_", " "), pos + off)] = int(tag)
    senses, use, case = collections.defaultdict(list), collections.defaultdict(collections.Counter), {}
    for name, pos in names.items():
        for line in open(f"{folder}/index.{name}", encoding="utf-8"):
            if line.startswith("  "):
                continue
            f = line.split()
            lemma, n = f[0].replace("_", " "), int(f[2])
            for off in f[-n:]:
                words, d, ex = syn[pos + off]
                tag = count.get((lemma, pos + off), 0)
                me = next((w for w in words if w.lower() == lemma), lemma)
                case.setdefault(lemma, collections.Counter())[me] += tag + 1
                own = next((x for x in ex if re.search(r"\b" + re.escape(lemma[: max(3, len(lemma) - 2)]), x, re.I)), "")
                senses[lemma].append((pos, d, own, [w for w in words if w.lower() != lemma][:4], tag))
                use[lemma][pos] += tag + 0.2
    return senses, use, {k: c.most_common(1)[0][0] for k, c in case.items()}


def read_ipa(path):
    out = {}
    for line in open(path, encoding="utf-8"):
        w, _, v = line.rstrip("\n").partition("\t")
        # 사전에서 흔히 쓰는 꼴로: 강세 있는 ə → ʌ, ɝ → ɜr(강세)·ər, 한 음절 낱말의 강세표는 뺀다
        first = v.split(",")[0].strip().strip("/")
        for a, b in (("ɫ", "l"), ("ɹ", "r"), ("ɡ", "g")):
            first = first.replace(a, b)
        first = re.sub(r"([ˈˌ][^ˈˌaeiouæɑɔəɛɪʊʌɝ]*)ə", r"\1ʌ", first)
        first = re.sub(r"([ˈˌ][^ˈˌaeiouæɑɔəɛɪʊʌɝ]*)ɝ", r"\1ɜr", first).replace("ɝ", "ər")
        if len(re.findall(r"(?:aɪ|aʊ|ɔɪ|eɪ|oʊ|[aeiouæɑɔəɛɪʊʌɜ])", first)) == 1:
            first = first.replace("ˈ", "")
        out[w] = first
    return out


KEEP_S = set("means goods glasses customs arms clothes news politics economics physics mathematics ethics thanks series species headquarters scissors trousers pants jeans shoes stairs savings manners basics morals humanities aesthetics leftovers dynamics graphics classics spectacles reserves outskirts surroundings remains riches earnings features electronics gymnastics athletics statistics ashes".split())

KEEP_ING = set("manufacturing smoking boring swimming annoying publishing programming nursing disgusting caring ranking threatening boxing bowling casting coaching entertaining shocking bombing bleeding blessing aging inspiring disappointing broadcasting confusing betting saying crying engaging riding belonging editing".split())


def attributive(h):
    """형용사 자리의 말을 꾸미는 꼴로: 중요하다 → 중요한, 정치적 → 정치적인, 가볍다 → 가벼운"""
    if h.endswith("적") and len(h) > 2:
        return h + "인"
    if not h.endswith("다") or len(h) < 2:
        return h
    if re.search(r"(있|없)다$", h):
        return h[:-1] + "는"
    stem = h[:-1]
    code = ord(stem[-1]) - 0xAC00
    if not 0 <= code < 11172:
        return h
    cho, jung, jong = code // 588, code // 28 % 21, code % 28
    put = lambda j, v=jung: stem[:-1] + chr(0xAC00 + cho * 588 + v * 28 + j)
    if jong in (0, 8):  # 받침 없음 · ㄹ
        return put(4)
    if jong == 17 and not re.search(r"(좁|굽|잡|입|집|씹|줍|뽑|접|수줍)$", stem):  # ㅂ
        return put(0) + "운"
    if jong == 27 and not stem.endswith("좋") and len(stem) > 1:  # ㅎ
        return put(4)
    if jong == 19 and stem.endswith("낫"):
        return put(0) + "은"
    return stem + "은"


RUDE = re.compile(r"낮잡아|얕잡아|낮추어 이르|욕으로|욕하여|비하|깔보|성교|성관계|성행위|흑인|백인")


def main(krdict, kengdic, wordnet, ipa_file, own_file, out_dir):
    from lemminflect import getAllInflections
    from wordfreq import get_frequency_dict, zipf_frequency

    zipf = lambda w: zipf_frequency(w, "en")
    kofreq = get_frequency_dict("ko")

    def ko_zipf(h):
        f = max((kofreq.get(x, 0) for x in (h, re.sub(r"(하|되)?다$", "", h), re.sub(r"다$", "", h)) if x), default=0)
        return math.log10(f) + 9 if f else 0

    with multiprocessing.Pool() as pool:
        rows = [r for part in pool.map(read_krdict, sorted(glob.glob(krdict + "/*.xml"))) for r in part]
    senses, use, case = read_wordnet(wordnet)
    ipa = read_ipa(ipa_file)
    heads = collections.defaultdict(set)
    for h, pos, *_ in rows:
        heads[h].add(pos)

    # kengdic: 영어 → 우리말 (우리말이 짧고 온전한 말인 것만)
    more = collections.defaultdict(collections.Counter)
    for r in csv.DictReader(open(kengdic, encoding="utf-8"), delimiter="\t"):
        ko = re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", "", r["surface"] or "")).strip(" .,;~-")
        if not r["gloss"] or not re.fullmatch(r"[가-힣][가-힣 ]*", ko) or len(ko) > 12 or ko.count(" ") > 2 or DROP_KO & set(ko.split()):
            continue
        if re.match(r"(을|를|에|에서|에게|로|으로|와|과|의|이|가|은|는|등|등을|한) ", ko):
            continue
        for j, t in enumerate(re.split(r"[;,]", r["gloss"])):
            t = norm(t)
            if t:
                more[t.lower()][ko] = max(more[t.lower()][ko], 1 if j else 2)

    cand = collections.defaultdict(dict)
    shown = {}
    for h, pos, level, i, text, d in rows:
        # 사람을 얕잡는 말·욕은 뜻으로 쓰지 않는다 (수업 화면에 비친다)
        if not re.fullmatch(r"[가-힣]+(-[가-힣]+)*", h) or h in DROP_KO or RUDE.search(d):
            continue
        for j, g in enumerate(glosses(text)):
            forms = {g}
            if g.lower().startswith("be "):
                forms.add(g[3:])
            for w in forms:
                key = w.lower()
                n = len(key.split())
                if not re.fullmatch(r"[A-Za-z][A-Za-z' .\-]*", w) or n > 4 or len(key) > 40:
                    continue
                if key.startswith(("being ", "having ", "not ", "one's ")) or (n > 1 and key.split()[0] in ("a", "the")):
                    continue
                if n > 1 and key not in senses and not (pos == "n" and j == 0 and n <= 3):
                    continue
                if n == 1 and key not in senses and zipf(key) < 1.5 and key not in ipa:
                    continue
                # 흔한 낱말로 풀어 적은 말(another house, end of war)은 표제어가 아니다
                if n > 1 and key not in senses and pos != "r" and (key.startswith("something ") or min(zipf(p) for p in key.split()) >= 5):
                    continue
                if key.startswith("be "):
                    continue
                shown.setdefault(key, w)
                s = LEVEL.get(level, 0) + max(1.5 - 0.75 * j, 0) + max(1.6 - 0.6 * i, -1.5) + max(0, ko_zipf(h) - 3) * 0.7
                if h in more.get(key, ()):
                    s += 1.8
                # 영어 낱말에 없는 품사로 옮긴 것(명사로 푼 동사 등)은 뒤로
                u = use.get(key)
                if u and pos in "nvar":
                    s += 1.2 * (u.get(pos, 0) / max(1e-9, sum(u.values()))) - (1.6 if pos not in u else 0)
                old = cand[key].get((h, pos))
                if old is None or s > old[0]:
                    cand[key][(h, pos)] = (s, d)

    own = {}
    for line in open(own_file, encoding="utf-8"):
        if line.strip() and not line.startswith("#"):
            w, _, v = line.rstrip("\n").partition("\t")
            own[w.lower()] = (w, v)

    # 태어난 표제어들
    words = {}
    for key, c in cand.items():
        ranked = sorted(c.items(), key=lambda x: -x[1][0])
        top = ranked[0][1][0]
        kept = [x for x in ranked if x[1][0] > top - 5.5][:10]
        by, seen_root, u = collections.OrderedDict(), set(), use.get(key, {})
        share = {p: v / max(1e-9, sum(u.values())) for p, v in u.items()}
        for (h, pos), (s, d) in kept:
            # 우리말의 품사가 아니라 영어 낱말의 품사로 (absent → 결석하다는 형용사 칸에)
            other = {"v": "a", "a": "v"}.get(pos)
            if other and share.get(pos, 0) < 0.08 and share.get(other, 0) >= 0.5:
                pos = other
            if (pos, root(h)) in seen_root:
                continue
            seen_root.add((pos, root(h)))
            h2 = attributive(h) if pos == "a" else h
            if h2 not in [x[0] for x in by.get(pos, [])]:
                by.setdefault(pos, []).append((h2, d, s, h))
        words[key] = by
    # 규칙으로 만든 활용형인데 우리말이 '…되다'·입음꼴뿐이면 원형에서 찾게 한다 (added → add)
    def base_of(w):
        for cut, tails in (("ied", "y"), ("ed", ("", "e")), ("ing", ("", "e"))):
            if w.endswith(cut):
                stem = w[: -len(cut)]
                more_stems = [stem[:-1]] if len(stem) > 2 and stem[-1] == stem[-2] else []
                return next((b for b in [stem + t for t in tails] + more_stems if len(b) > 1 and b in words and "v" in use.get(b, {})), None)
        return None

    irregular = {}
    for key in words:
        if key in use and key.isalpha():
            for tag, fs in getAllInflections(key).items():
                if tag in ("VBD", "VBN", "NNS"):
                    for f in fs:
                        if f != key and not f.endswith(("ed", "s") if tag == "NNS" else "ed") and (tag != "NNS" or zipf(key) > zipf(f) - 1):
                            irregular.setdefault(f.lower(), key)
    dropped, plural, ings = [], [], []
    for key in list(words):
        if key in own or " " in key:
            continue
        # 한두 글자 줄임말(CO · DE · Al)과 여럿꼴(books → book)
        if len(key) == 1 or (len(key) == 2 and key not in ("ox", "ax", "pi", "id", "tv", "pc", "cd", "ad", "pr", "ok", "oh", "hi", "ah", "ha", "ma", "pa", "uh", "ow", "ho")):
            del words[key]
            continue
        if key.endswith("s") and not key.endswith("ss") and key not in KEEP_S:
            sing = next((b for b in (key[:-1], key[:-2] if key.endswith("es") else "", key[:-3] + "y" if key.endswith("ies") else "") if b in words and use.get(b, {}).get("n")), None)
            if sing and key not in senses:
                del words[key]
                continue
            if sing and zipf(sing) >= zipf(key) - 0.3 and sum(use.get(key, {}).values()) < 6:
                plural.append(key)
                del words[key]
                continue
        # 이름꼴(giving · taking)은 낱말로 굳은 것만
        if key.endswith("ing") and key not in KEEP_ING and base_of(key) and sum(v for p, v in use.get(key, {}).items() if p != "v") < 3:
            ings.append(key)
            del words[key]
            continue
        hs = [(p, h) for p, l in words[key].items() for *_, h in l]
        passive = sum(bool(re.search(r"(되다|당하다|히다|리다|기다|지다|이다|하다)$", h)) for p, h in hs)
        if (base_of(key) and (all(p == "v" for p, _ in hs) or (key.endswith("ed") and passive * 2 >= len(hs)))) or (key in irregular and zipf(key) >= 3):
            dropped.append(key)
            del words[key]
    print("여럿꼴", len(plural), "이름꼴", len(ings))
    print("활용형이라 원형으로 돌린 것", len(dropped))
    extra = {}
    for key, c in more.items():
        n = len(key.split())
        if not re.fullmatch(r"[a-z][a-z' .\-]*", key) or n > 3 or (key not in senses and (n > 1 or zipf(key) < 2.5)) or (key not in words and min(zipf(p) for p in key.split()) < 1.7):
            continue
        have = {h for h, _ in cand.get(key, ())}
        good = []
        for ko, w in c.items():
            if ko in have:
                continue
            known = ko in heads
            # 영어에서 거의 쓰지 않는 품사의 말은 보태지 않는다 (abandon → 나락)
            if key in words and key in use and not any(use[key].get(p, 0) >= 0.12 * sum(use[key].values()) for p in heads.get(ko, ())):
                continue
            # 기초사전에 이미 뜻이 있는 낱말에는 기초사전에도 실린 말만 보탠다
            if key in words and not known:
                continue
            good.append((w + (2 if known else 0) + max(0, ko_zipf(ko) - 3) - 0.12 * len(ko), ko))
        good.sort(key=lambda x: (-x[0], x[1]))
        n_more = 2 if key in words else 5
        if good:
            extra[key] = [ko for _, ko in good[:n_more]]

    names = set(words) | set(extra) | set(own)
    names = {w for w in names if w not in DROP and not DROP & set(w.split())}

    def display(key):
        if key in own:
            return own[key][0]
        return case.get(key) or shown.get(key) or key

    def pron(key):
        if key in ipa:
            return ipa[key]
        parts = key.replace("-", " ").split()
        return " ".join(ipa[p] for p in parts) if len(parts) > 1 and all(p in ipa for p in parts) else ""

    # 낱말마다 등급: 자주 쓰는 정도 (zipf × 10)
    def rank(key):
        parts = key.split()
        return round(10 * min(zipf(p) for p in parts)) if len(parts) > 1 else round(10 * zipf(key))

    os.makedirs(out_dir + "/en", exist_ok=True)
    main_lines, more_lines, stats = [], [], collections.Counter()
    order = "nvaro"
    for key in sorted(names):
        by = words.get(key, {})
        if key in own:
            # 직접 적은 뜻을 앞에, 같은 품사의 기초사전 말을 뒤에
            text = own[key][1]
            groups = collections.OrderedDict((g[0], g[2:].split(",")) for g in text.lstrip("=").split(";"))
            for p, list_ in by.items():
                # 앞토씨·이음말·대이름씨, "="로 시작하는 줄은 적은 그대로 (기초사전의 말이 엉뚱하다)
                if text[0] == "=" or set(groups) & set("pco"):
                    break
                have = groups.setdefault(p, []) if p in "nvar" and use.get(key, {}).get(p, 0) >= 1 else groups.get(p)
                if have is not None:
                    have.extend([h for h, *_ in list_ if h not in have][: max(0, 5 - len(have))])
            text = ";".join(p + ":" + ",".join(v) for p, v in groups.items() if v)
        else:
            # 품사 차례: 영어에서 많이 쓰는 품사부터, 다음은 점수
            u = use.get(key, {})
            seq = sorted(by, key=lambda p: (-(u.get(p, 0) / max(1e-9, sum(u.values() or [1]))) * 6 - by[p][0][2], order.index(p)))
            text = ";".join(p + ":" + ",".join(h for h, *_ in by[p][:6]) for p in seq)
        if text:
            main_lines.append("\t".join([display(key), str(rank(key)), pron(key), text]))
            stats["main"] += 1
        if key in extra and key not in own:
            more_lines.append("\t".join([key if text else display(key), str(rank(key)), pron(key), ",".join(extra[key])]))
            stats["more"] += 1
    open(out_dir + "/ko.txt", "w", encoding="utf-8").write("\n".join(main_lines) + "\n")
    open(out_dir + "/more.txt", "w", encoding="utf-8").write("\n".join(more_lines) + "\n")

    # 활용형 → 원형 (규칙으로 알 수 없는 것만)
    def regular(w):
        out = {w + "s", w + "es", w + "ed", w + "ing", w + "er", w + "est", w + "d", w + "r", w + "st"}
        if w.endswith("e"):
            out |= {w[:-1] + "ing"}
        if w.endswith("y"):
            out |= {w[:-1] + "ies", w[:-1] + "ied", w[:-1] + "ier", w[:-1] + "iest"}
        out |= {w + w[-1] + x for x in ("ed", "ing", "er", "est")}
        return out

    forms = {}
    for key in sorted(names, key=lambda k: -rank(k)):
        if " " in key or "-" in key or not key.isalpha() or key not in use:
            continue
        reg = regular(key)
        for tag, fs in getAllInflections(key).items():
            for f in fs:
                f = f.lower()
                if f != key and f not in reg and f.isalpha() and zipf(f) >= 1.5:
                    forms.setdefault(f, key)
    open(out_dir + "/forms.txt", "w", encoding="utf-8").write("\n".join(f"{a}\t{b}" for a, b in sorted(forms.items())) + "\n")

    # 영어 풀이 · 예문 · 비슷한 말, 우리말 풀이 (첫 글자마다 나눈 파일)
    shard = collections.defaultdict(list)
    for key in sorted(names):
        s = sorted(enumerate(senses.get(key, [])), key=lambda x: (-x[1][4], x[0]))
        picked, seen = [], collections.Counter()
        for _, (pos, d, ex, syn, tag) in s:
            if seen[pos] < 2 and len(picked) < (4 if rank(key) >= 22 else 1):
                seen[pos] += 1
                picked.append("|".join([pos, d.replace("|", "/"), ex.replace("|", "/") if len(ex) < 110 and rank(key) >= 22 else "", ", ".join(syn[:3])]))
        kd = []
        for p, list_ in words.get(key, {}).items():
            for _, d, _, h in list_[:4]:
                if d:
                    kd.append(h + "|" + d[:60].replace("|", "/"))
        if picked or kd:
            shard[key[0] if "a" <= key[0] <= "z" else "_"].append("\t".join([key, "¦".join(picked), "¦".join(kd)]))
    for old in glob.glob(out_dir + "/en/*.txt"):
        os.remove(old)
    for k, lines in shard.items():
        open(f"{out_dir}/en/{k}.txt", "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(dict(stats), "forms", len(forms), "names", len(names))


if __name__ == "__main__":
    main(*sys.argv[1:])
