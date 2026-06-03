# ScholarVerse Fine-Tuning

ScholarVerse now supports a concrete supervised fine-tuning workflow on top of the live RAG stack.

## What this adds

1. Export high-quality assistant turns from the current InsForge corpus/chat data into a training-ready JSONL file.
2. Train a ScholarVerse-specific model with the same evidence-first answer contract used in production.
3. Serve the tuned model behind ScholarVerse by pointing `SELF_HOSTED_CHAT_MODEL` at the tuned checkpoint.

## 1. Export a training dataset

From `/Users/syedfatikislam/Documents/ScholarVerse/scholarverse-web`:

```bash
node scripts/export-fine-tuning-dataset.mjs \
  --output training/datasets/scholarverse-sft.jsonl \
  --min-citations 1 \
  --min-assistant-chars 240
```

The local exporter expects these credentials in either the repo-root or `scholarverse-web` env files:

```env
NEXT_PUBLIC_INSFORGE_URL=...
NEXT_PUBLIC_INSFORGE_ANON_KEY=...
INSFORGE_API_KEY=...
```

Optional flags:

- `--workspace-slug scholarverse-global-corpus`
- `--max-examples 500`
- `--include-insufficient`

The exporter writes:

- `training/datasets/scholarverse-sft.jsonl`
- `training/datasets/scholarverse-sft.jsonl.stats.json`

Each JSONL row contains:

- `messages`
  - `system`: ScholarVerse’s academic system prompt
  - `user`: question + answer contract + evidence packet + quotation bank
  - `assistant`: the saved answer
- `metadata`
  - mode
  - task
  - answer template
  - source titles
  - citation count
  - grounding scores when available

This keeps tuning focused on:

- academic tone
- evidence-bounded reasoning
- citation-conscious answer behavior
- disciplined abstention patterns

## 2. Train a ScholarVerse SFT model

The training script is at:

- `/Users/syedfatikislam/Documents/ScholarVerse/scholarverse-web/training/train_scholarverse_sft.py`

Run it with `uv`:

```bash
uv run training/train_scholarverse_sft.py \
  --dataset training/datasets/scholarverse-sft.jsonl \
  --model Qwen/Qwen2.5-32B-Instruct \
  --output-dir training/output/scholarverse-qwen-sft
```

Recommended starting target:

- base model: `Qwen/Qwen2.5-32B-Instruct`
- method: `LoRA SFT`
- objective: tone, format discipline, and evidence-bounded style

## 3. Serve the tuned model in ScholarVerse

Once training finishes, serve the tuned checkpoint behind your production inference layer and update:

```env
SELF_HOSTED_CHAT_MODEL=<your tuned model id>
```

If you use `SCHOLARVERSE_MODEL_CATALOG`, add the tuned model there as the primary chat model.

## Important deployment note

OpenRouter is useful for hosted base-model inference, but it does not host your private custom tuned weights for you. A ScholarVerse-specific fine-tuned model needs to be served from infrastructure you control, such as:

- `vLLM`
- `Ollama`
- `Hugging Face Inference Endpoints`
- another private inference server you manage

## What fine-tuning should and should not do

Fine-tuning is the second layer, not the first one.

It should improve:

- scholarly tone consistency
- less casual phrasing
- steadier direct-answer behavior
- better discipline-specific stylistic control

It should not replace:

- retrieval quality
- citation validation
- answerability checks
- quote verification

ScholarVerse should still treat RAG as the source of truth and use the tuned model to improve presentation and reasoning style inside that evidence boundary.
