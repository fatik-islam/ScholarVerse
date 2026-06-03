#!/usr/bin/env python3
# /// script
# dependencies = [
#   "accelerate>=1.10.0",
#   "datasets>=4.3.0",
#   "peft>=0.17.1",
#   "torch>=2.8.0",
#   "transformers>=4.56.1",
#   "trl>=0.23.0",
# ]
# ///

from __future__ import annotations

import argparse
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fine-tune a ScholarVerse chat model from exported JSONL data.",
    )
    parser.add_argument("--dataset", required=True, help="Path to the exported JSONL dataset.")
    parser.add_argument(
        "--model",
        default="Qwen/Qwen2.5-32B-Instruct",
        help="Base model checkpoint.",
    )
    parser.add_argument(
        "--output-dir",
        default="training/output/scholarverse-qwen-sft",
        help="Directory to save the trained adapter or model.",
    )
    parser.add_argument("--epochs", type=float, default=2.0)
    parser.add_argument("--learning-rate", type=float, default=2e-4)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--gradient-accumulation-steps", type=int, default=8)
    parser.add_argument("--eval-size", type=float, default=0.1)
    parser.add_argument("--max-length", type=int, default=4096)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--lora-dropout", type=float, default=0.05)
    parser.add_argument("--hub-model-id")
    parser.add_argument(
        "--no-lora",
        action="store_true",
        help="Disable LoRA and fine-tune the base model directly.",
    )
    return parser.parse_args()


def import_training_stack():
    try:
        from datasets import load_dataset
        from peft import LoraConfig
        from transformers import AutoModelForCausalLM, AutoTokenizer
        from trl import SFTConfig, SFTTrainer
    except ImportError as exc:  # pragma: no cover - dependency guidance
        raise SystemExit(
            "Missing training dependencies. Run this script with `uv run` or install "
            "`datasets`, `transformers`, `trl`, `peft`, `accelerate`, and `torch`."
        ) from exc

    return load_dataset, LoraConfig, AutoModelForCausalLM, AutoTokenizer, SFTConfig, SFTTrainer


def render_messages(messages: list[dict[str, str]], tokenizer) -> str:
    if hasattr(tokenizer, "apply_chat_template") and tokenizer.chat_template:
        return tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=False,
        )

    blocks: list[str] = []
    for message in messages:
        role = str(message.get("role", "user")).upper()
        content = str(message.get("content", "")).strip()
        blocks.append(f"{role}:\n{content}")
    return "\n\n".join(blocks)


def main() -> None:
    args = parse_args()
    dataset_path = Path(args.dataset).resolve()

    if not dataset_path.exists():
        raise SystemExit(f"Dataset not found: {dataset_path}")

    (
        load_dataset,
        LoraConfig,
        AutoModelForCausalLM,
        AutoTokenizer,
        SFTConfig,
        SFTTrainer,
    ) = import_training_stack()

    raw_dataset = load_dataset("json", data_files=str(dataset_path), split="train")

    if len(raw_dataset) < 8:
        raise SystemExit(
            "The dataset is too small for a meaningful fine-tuning run. Export more high-quality examples first."
        )

    tokenizer = AutoTokenizer.from_pretrained(args.model, use_fast=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token or tokenizer.unk_token

    def apply_template(example: dict) -> dict[str, str]:
        return {"text": render_messages(example["messages"], tokenizer)}

    formatted = raw_dataset.map(
        apply_template,
        remove_columns=raw_dataset.column_names,
    )

    if 0 < args.eval_size < 1 and len(formatted) >= 20:
        split = formatted.train_test_split(test_size=args.eval_size, seed=args.seed)
        train_dataset = split["train"]
        eval_dataset = split["test"]
    else:
        train_dataset = formatted
        eval_dataset = None

    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        torch_dtype="auto",
    )

    peft_config = None
    if not args.no_lora:
        peft_config = LoraConfig(
            bias="none",
            lora_alpha=args.lora_alpha,
            lora_dropout=args.lora_dropout,
            r=args.lora_r,
            target_modules="all-linear",
            task_type="CAUSAL_LM",
        )

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    trainer = SFTTrainer(
        model=model,
        train_dataset=train_dataset,
        eval_dataset=eval_dataset,
        peft_config=peft_config,
        processing_class=tokenizer,
        args=SFTConfig(
            output_dir=str(output_dir),
            dataset_text_field="text",
            eval_strategy="steps" if eval_dataset is not None else "no",
            eval_steps=50 if eval_dataset is not None else None,
            gradient_accumulation_steps=args.gradient_accumulation_steps,
            learning_rate=args.learning_rate,
            logging_steps=10,
            max_length=args.max_length,
            num_train_epochs=args.epochs,
            per_device_train_batch_size=args.batch_size,
            report_to=[],
            save_strategy="epoch",
            seed=args.seed,
            warmup_ratio=0.03,
        ),
    )

    trainer.train()
    trainer.save_model(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))

    if args.hub_model_id:
        trainer.push_to_hub(args.hub_model_id)


if __name__ == "__main__":
    main()
