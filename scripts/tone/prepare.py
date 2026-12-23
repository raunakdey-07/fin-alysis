"""Turn SEntFiN 1.0 into training, tuning and test headlines.

    git clone https://github.com/pyRis/SEntFiN
    python3 scripts/tone/prepare.py SEntFiN/SEntFiN.csv tone-data.json

Each row is one headline read for one company, because "ITC gains as Godfrey
Phillips falls" is good news for one and bad for the other. Companies are split,
not headlines: a company in the test set never appears in training.
"""
import ast
import hashlib
import json
import pathlib
import re
import subprocess
import sys

import pandas as pd

LABELS = ("positive", "negative", "neutral")


def decisions(text):
    # Most rows are JSON. Some names with an apostrophe are Python literals.
    for parse in (json.loads, ast.literal_eval):
        try:
            return parse(text)
        except (ValueError, SyntaxError):
            continue
    return {}


def bucket(entity):
    """0-99, the same for "HDFC Bank" and "HDFC Ltd", so a group stays together."""
    key = re.sub(r"[^a-z0-9]", "", entity.lower())[:6]
    return int(hashlib.sha256(("v1" + key).encode()).hexdigest(), 16) % 100


def main(source, target):
    rows = []
    for index, row in pd.read_csv(source).iterrows():
        found = decisions(str(row["Decisions"]))
        for entity, label in found.items():
            if label in LABELS:
                rows.append(dict(i=index, title=str(row["Title"]).strip(), entity=entity.strip(), label=label, n=len(found)))
    data = pd.DataFrame(rows)

    data["b"] = data.entity.map(bucket)
    lowest = data.groupby("i").b.transform("min")
    data["split"] = "train"
    data.loc[lowest < 28, "split"] = "dev"
    data.loc[lowest < 20, "split"] = "test"
    data = data[~((data.split == "test") & (data.b >= 20)) & ~((data.split == "dev") & (data.b >= 28))]

    # The same wording must not sit on both sides of the split.
    plain = data.title.map(lambda title: re.sub(r"[^a-z ]", "", title.lower()))
    trained = set(plain[data.split == "train"])
    data = data[~((data.split != "train") & plain.isin(trained))]

    # Names are masked by the app's own function, so training reads what it reads.
    here = pathlib.Path(__file__).parent
    pairs = data[["title", "entity"]].to_dict("records")
    masked = subprocess.run(
        ["node", "--no-warnings", str(here / "mask.mjs")], input=json.dumps(pairs), capture_output=True, text=True, check=True
    )
    data["masked"] = json.loads(masked.stdout)

    data.to_json(target, orient="records")
    print(data.split.value_counts().to_dict())


if __name__ == "__main__":
    main(*sys.argv[1:3])
