"""Deterministic local matching. Only catalog terms are returned as explanations."""

import re
import unicodedata

# These rules may boost an existing manifest but never invent a skill.
HINTS = {
    "verification-loop": ("before pr", "before a pr", "before merge", "przed pr", "przed mergem", "przed scaleniem", "verify changes", "sprawdz zmiany"),
    "eval-harness": ("eval harness", "compare skills", "porownaj skills", "porownaj umiejetnosci", "pass k", "ocen skutecznosc"),
    "continuous-learning-v2": ("continuous learning", "ciagle uczenie", "uczenie ciagle", "project learning"),
    "mcp-server-patterns": ("mcp server", "serwer mcp", "serwera mcp", "serwerze mcp", "mcp tools", "narzedzia mcp"),
    "e2e-testing": ("playwright", "browser tests", "end to end", "testy przegladarkowe", "testy w przegladarce"),
    "python-testing": ("pytest", "unittest"),
    "postgres-patterns": ("postgresql", "postgres"),
    "frontend-a11y": ("wcag", "accessibility", "dostepnosc", "dostepnosci"),
    "deployment-patterns": ("deploy", "wdrozenie", "wdrozenia", "wdroz"),
    "tdd-workflow": ("test driven development", "tdd"),
    "docker-patterns": ("docker compose", "dockerfile"),
    "database-migrations": ("migracja bazy", "migracje bazy", "migracje danych", "database migration"),
    "browser-qa": ("odbior ui", "sprawdz interfejs", "browser qa"),
    "docs-governance": ("przeglad dokumentacji", "audyt dokumentacji", "docs audit"),
    "security-review": ("security audit", "audyt bezpieczenstwa", "przeglad bezpieczenstwa"),
}

ALIASES = {
    "test": "testing", "tests": "testing", "testy": "testing", "testow": "testing",
    "testowanie": "testing", "testuj": "testing",
    "pythona": "python", "pythonie": "python", "reacta": "react", "reakcie": "react",
    "dockera": "docker", "dockerze": "docker", "js": "javascript", "ts": "typescript",
    "postgresql": "postgres", "serwer": "server", "serwera": "server",
    "weryfikacja": "verification", "weryfikacji": "verification", "przeglad": "review",
    "bezpieczenstwa": "security", "wzorce": "patterns", "dokumentacja": "docs",
    "dokumentacji": "docs", "skilli": "skill", "skills": "skill",
    "serwerze": "server", "bazie": "database", "bazy": "database",
    "migracje": "migrations", "migracja": "migrations", "testami": "testing",
}

# A generic word alone should not recommend an arbitrary framework.
GENERIC = set("""
a an and the for from in of to on with using or do na w z i jak go x
check change add fix create build first new setup run help use next get make audit
agent agents ai api app code data design development documentation docs
framework guide integration management model patterns project review server
skill system testing tools tool verification workflow best practices quality
""".split())


def tokens(text):
    text = unicodedata.normalize("NFKD", text.casefold().replace("ł", "l"))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.replace("c++", "cpp").replace("c#", "csharp").replace("f#", "fsharp")
    return re.findall(r"[a-z0-9]+", text)


def canonical(words):
    return {ALIASES.get(word, word) for word in words}


def rank(task, names):
    phrase = " " + " ".join(tokens(task)) + " "
    words = canonical(phrase.split())
    matches = []
    for name in names:
        parts = tokens(name)
        terms = canonical(parts)
        overlap = words & terms
        exact = bool(parts) and " " + " ".join(parts) + " " in phrase
        hinted = any(" " + hint + " " in phrase for hint in HINTS.get(name, ()))
        if not (hinted or overlap - GENERIC or (exact and len(parts) > 1)):
            continue
        # Prefer specific terms over broad aliases, then fewer unmatched terms.
        score = 10 * exact + 6 * hinted + 3 * len(overlap - GENERIC) + len(overlap)
        matches.append((score, len(terms - overlap), name, sorted(overlap), hinted, exact))
    if not matches:
        return []
    # Remove weak one-word alternatives when there is a specific match.
    best = max(row[0] for row in matches)
    # A specific match already covers this term. Do not send a user looking
    # for Python tests to an installer just because both mention Python.
    covered = set()
    for score, _, _, overlap, hinted, exact in matches:
        if score == best and (len(overlap) > 1 or hinted or exact):
            covered.update(overlap)
    return sorted(
        (
            row for row in matches
            if row[0] * 2 >= best
            and not (row[0] < best and len(row[3]) == 1 and row[3][0] in covered and not row[4])
        ),
        key=lambda row: (-row[0], row[1], row[2]),
    )
