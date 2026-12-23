"""Fine-tune the headline tone model and write the two files the app reads.

    pip install torch transformers tokenizers onnx onnxruntime pandas scikit-learn
    python3 scripts/tone/train.py tone-data.json lib/sentiment/model --seed 1

About ten minutes on two CPU cores. The test headlines are never opened here:
the epoch is chosen on the tuning set, and scoring the test set is a separate step
(`pnpm run check:tone`).
"""
import argparse
import os
import pathlib
import random
import re
import tempfile

import numpy as np
import pandas as pd
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.quantization.shape_inference import quant_pre_process
from sklearn.metrics import f1_score
from transformers import AutoModel, AutoTokenizer

BASE = "sentence-transformers/all-MiniLM-L6-v2"  # Apache 2.0
LABELS = ["negative", "neutral", "positive"]
MAX_TOKENS = 48
BATCH = 32
CUTOFFS = np.arange(0.30, 0.95, 0.05)
# As many tuning headlines as the word list reads backwards, and no more.
MOST_FLIPS = 17 / 708


def invented_headlines(versions, seed):
    """A few versions of every pattern in extra-headlines.txt."""
    draw = random.Random(seed)
    found = []
    for line in (pathlib.Path(__file__).parent / "extra-headlines.txt").read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        label, pattern = line.split(" | ", 1)
        made = {
            " ".join(re.sub(r"\{([^{}]*)\}", lambda choice: draw.choice(choice[1].split("|")), pattern).split())
            for _ in range(versions)
        }
        found += [(label, text) for text in sorted(made)]
    return found


class ToneNet(torch.nn.Module):
    def __init__(self, base):
        super().__init__()
        self.base = base
        self.drop = torch.nn.Dropout(0.1)
        self.head = torch.nn.Linear(base.config.hidden_size, len(LABELS))

    def forward(self, input_ids, attention_mask):
        words = self.base(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        mask = attention_mask.unsqueeze(-1).to(words.dtype)
        return self.head(self.drop((words * mask).sum(1) / mask.sum(1)))


def pad(ids):
    width = max(map(len, ids))
    tokens = torch.zeros(len(ids), width, dtype=torch.long)
    mask = torch.zeros(len(ids), width, dtype=torch.long)
    for row, values in enumerate(ids):
        tokens[row, : len(values)] = torch.tensor(values)
        mask[row, : len(values)] = 1
    return tokens, mask


@torch.no_grad()
def predict(net, ids):
    net.eval()
    return np.concatenate([torch.softmax(net(*pad(ids[i : i + 64])), 1).numpy() for i in range(0, len(ids), 64)])


def choose_cutoff(chances, truth):
    """The lowest cut-off that reads at most MOST_FLIPS of the headlines backwards."""
    lean = chances[:, 2] - chances[:, 0]
    sign = np.array([LABELS.index(label) - 1 for label in truth])
    for cutoff in CUTOFFS:
        read = np.where(lean > cutoff, 1, np.where(lean < -cutoff, -1, 0))
        flips = np.mean(read * sign == -1)
        print(f"cut-off {cutoff:.2f}  macro F1 {f1_score(sign, read, average='macro'):.3f}  flips {flips:.3f}")
        if flips <= MOST_FLIPS:
            return cutoff
    return CUTOFFS[-1]


def main():
    args = argparse.ArgumentParser()
    args.add_argument("data")
    args.add_argument("out")
    args.add_argument("--base", default=BASE)
    args.add_argument("--seed", type=int, default=1)
    args.add_argument("--rate", type=float, default=1e-4)
    args.add_argument("--epochs", type=int, default=4)
    args.add_argument("--versions", type=int, default=6, help="versions of each invented headline; 0 for none")
    args = args.parse_args()
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)

    tokenizer = AutoTokenizer.from_pretrained(args.base)
    encode = lambda texts: tokenizer(list(texts), truncation=True, max_length=MAX_TOKENS)["input_ids"]
    data = pd.read_json(args.data)
    train, dev = data[data.split == "train"], data[data.split == "dev"]

    # Market headlines name no company, so headlines about one company are
    # also seen with the name left in, at half weight.
    alone = train[train.n == 1]
    extra = invented_headlines(args.versions, args.seed)
    ids = encode(train.masked) + encode(alone.title) + encode(text for _, text in extra)
    labels = np.array([LABELS.index(label) for label in [*train.label, *alone.label, *(label for label, _ in extra)]])
    weights = np.array([1.0] * len(train) + [0.5] * len(alone) + [1.0] * len(extra))
    dev_ids = encode(dev.masked)

    net = ToneNet(AutoModel.from_pretrained(args.base, add_pooling_layer=False))
    plain = [p for n, p in net.named_parameters() if "bias" in n or "LayerNorm" in n]
    decayed = [p for n, p in net.named_parameters() if not ("bias" in n or "LayerNorm" in n)]
    optimizer = torch.optim.AdamW(
        [{"params": decayed, "weight_decay": 0.01}, {"params": plain, "weight_decay": 0}], lr=args.rate
    )
    steps = args.epochs * (len(ids) // BATCH)
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda step: min((step + 1) / (steps * 0.1), max(0, (steps - step) / (steps * 0.9)))
    )

    best, kept = 0, None
    for epoch in range(args.epochs):
        net.train()
        # Similar lengths together, so little of a batch is padding.
        order = np.random.permutation(len(ids))
        order = np.concatenate(
            [sorted(order[i : i + BATCH * 20], key=lambda k: len(ids[k])) for i in range(0, len(order), BATCH * 20)]
        ).astype(int)
        batches = [order[i : i + BATCH] for i in range(0, len(order) - BATCH + 1, BATCH)]
        np.random.shuffle(batches)
        for batch in batches:
            loss = torch.nn.functional.cross_entropy(
                net(*pad([ids[k] for k in batch])), torch.tensor(labels[batch]), reduction="none", label_smoothing=0.05
            )
            optimizer.zero_grad()
            (loss * torch.tensor(weights[batch], dtype=torch.float)).mean().backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            optimizer.step()
            schedule.step()
        read = np.array(LABELS)[predict(net, dev_ids).argmax(1)]
        score = f1_score(dev.label, read, average="macro")
        print(f"epoch {epoch + 1}  tuning macro F1 {score:.3f}", flush=True)
        if score > best:
            best, kept = score, {name: value.clone() for name, value in net.state_dict().items()}

    net.load_state_dict(kept)
    print(f"DIRECTION_CUTOFF for lib/sentiment/tone-model.ts: {choose_cutoff(predict(net, dev_ids), dev.label):.2f}")

    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    net.eval()
    sample = torch.ones(1, 12, dtype=torch.long)
    with tempfile.TemporaryDirectory() as scratch:
        full, ready = os.path.join(scratch, "full.onnx"), os.path.join(scratch, "ready.onnx")
        torch.onnx.export(
            net, (sample, sample), full, input_names=["input_ids", "attention_mask"], output_names=["logits"],
            dynamic_axes={"input_ids": {0: "b", 1: "s"}, "attention_mask": {0: "b", 1: "s"}, "logits": {0: "b"}},
            opset_version=17, dynamo=False,
        )
        quant_pre_process(full, ready, skip_symbolic_shape=True)
        # 8-bit weights: a quarter of the size.
        quantize_dynamic(ready, str(out / "tone.onnx"), weight_type=QuantType.QInt8, per_channel=True)
    vocab = sorted(tokenizer.get_vocab().items(), key=lambda item: item[1])
    (out / "vocab.txt").write_text("\n".join(token for token, _ in vocab) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
