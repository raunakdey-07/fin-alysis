# Headline tone model

Reads one headline for one company and says whether it is good news, bad news or
neither. `tone.onnx` is the model, `vocab.txt` is its word pieces.

- **Base:** [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2),
  22.7 million weights, Apache 2.0.
- **Trained on:** [SEntFiN 1.0](https://github.com/pyRis/SEntFiN) (MIT), 10,753 Indian
  financial headlines from 2002 to 2017, labelled by people for each company they name.
  Also about 500 invented headlines (`scripts/tone/extra-headlines.txt`) for news those
  years hardly had, such as drug-regulator letters, block deals and "results date" guides.
- **Changed:** fine-tuned with a three-way output, then stored with 8-bit weights.
- **Runs on:** the server's CPU, through WebAssembly. Nothing is sent to another service.

## Scores

| Test | Headlines | Reader | Macro F1 | Accuracy | Flips |
| --- | --- | --- | --- | --- | --- |
| SEntFiN test | 2,450 | Word list | 0.568 | 57.8% | 2.4% |
| SEntFiN test | 2,450 | **This model** | **0.825** | **82.4%** | 2.2% |
| December 2026 | 185 | Word list | 0.628 | 65.4% | 3.2% |
| December 2026 | 185 | **This model** | **0.764** | **76.2%** | 1.1% |

The gain in macro F1 is 0.23 to 0.28 on the first test and 0.05 to 0.23 on the second
(95% intervals). The word list gives 42% of the good and bad news in the SEntFiN test
its right direction. The model gives 82%.

*Macro F1* is the average over good, bad and neutral, so a common class cannot hide a
weak one. *Flips* are headlines read as the opposite of what they say.

- **SEntFiN test:** companies that never appear in training. Earlier versions of the model
  were scored on it too. The version and its cut-off were chosen on other headlines.
- **December 2026:** headlines the app itself retrieved for 10 companies that were not used
  in tuning. They were labelled before any model read them, but by an AI assistant, so treat
  this row as provisional until people have labelled a set. It was scored at two cut-offs,
  and the lower score is the one given here.

## Limits

- It reads the headline, not the article.
- It says which way a headline points, not how strongly, and nothing about what the
  share price will do.
- Most of its training headlines are from 2002 to 2017, and all are in English.
- It still makes plain mistakes. It reads "bags Rs 900 crore order from railways" as
  neutral. The page shows how each headline was read, so a reader can disagree.

## Rebuild it

```bash
git clone https://github.com/pyRis/SEntFiN
python3 scripts/tone/prepare.py SEntFiN/SEntFiN.csv tone-data.json
python3 scripts/tone/train.py tone-data.json lib/sentiment/model
TONE_DATA=tone-data.json pnpm run check:tone
```
