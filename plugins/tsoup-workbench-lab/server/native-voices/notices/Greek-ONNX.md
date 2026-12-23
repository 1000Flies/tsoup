---
language:
- el
license: cc-by-4.0
library_name: onnxruntime
base_model: myned-ai/pocket-tts-greek
base_model_relation: quantized
pipeline_tag: text-to-speech
tags:
- text-to-speech
- tts
- greek
- onnx
- on-device
- offline
- pocket-tts
---

# Pocket TTS Greek — FP32 ONNX pack (voice: Athina)

An **ONNX conversion** of [`myned-ai/pocket-tts-greek`](https://huggingface.co/myned-ai/pocket-tts-greek) (6-layer Greek model, ~110 M parameters) with one pre-computed voice, **Athina**, packaged for fully **offline, on-device** speech synthesis on Android with ONNX Runtime. Nothing is sent anywhere at synthesis time.

- **Pack version:** `pocket-tts-greek-fp32-onnx-v2`
- **Language:** Greek (el)
- **Voice:** Athina (female, young adult, clear and professional; see *Voice* below)
- **Precision:** FP32 (no quantisation)
- **Intended use:** offline speech synthesis of Greek text, in the open-source mobile app this pack was made for (a personal voice assistant that reads back search answers). It can be used with any ONNX Runtime host that implements the loop described below.

## Attribution and licence

This pack is an adaptation of the model **Pocket TTS — Greek (6 layers)** by *myned-ai* ([`myned-ai/pocket-tts-greek`](https://huggingface.co/myned-ai/pocket-tts-greek), revision `dec427fbd4f092faba503dff4d36771db2a54afe`), itself a fine-tune/distillation of [`kyutai/pocket-tts`](https://huggingface.co/kyutai/pocket-tts) by Kyutai. The weights are licensed under **[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)**, and so is this pack.

**Changes made (as CC BY 4.0 requires us to indicate):** the PyTorch weights were written *unchanged* into five FP32 ONNX graphs (re-expressed with explicit key/value-cache inputs and streaming-convolution state so that the graphs can be traced); the Mimi *encoder* (voice cloning) is not included; the voice `athina` was converted once into a precomputed key/value state. No retraining, no fine-tuning, no quantisation.

The Kyutai Pocket TTS code (MIT) was used to load the checkpoint and to produce the voice state; the conversion wrappers are independent code.

The voice prompt of *Athina* is a short recording cut from [Mozilla Common Voice](https://commonvoice.mozilla.org/) (CC0) speech and processed by the upstream authors (loudness levelling, Resemble Enhance); see upstream [`voices/voices.md`](https://huggingface.co/myned-ai/pocket-tts-greek/blob/main/voices/voices.md). Please do not attempt to identify the contributors.

## Prohibited use

As upstream and the base model ask: use must comply with all applicable laws and must not involve or facilitate illegal, harmful, deceptive, fraudulent or unauthorised activity. This includes **voice impersonation or cloning without explicit and lawful consent**, misinformation or disinformation, and **presenting generated audio as genuine recordings of real people or events**. Generated speech should be disclosed as synthetic where it could be mistaken for a person.

## Files

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `flow_lm_main.onnx` | 302,229,830 | `4ce2e2f501d19adae8a2760287bf04f61ecb6fcb3b3a8fb39c362e13ab5bf127` |
| `flow_net.onnx` | 39,090,738 | `779de8503d1f1cde48811e1c89bf2a33aac3a080828c47200b77edf6ff96f964` |
| `mimi_decoder.onnx` | 41,286,822 | `c42e84ae52eb2e1614c5c9c53b35ac61160ee1e5abbff556699c77c25052ebdd` |
| `text_conditioner.onnx` | 16,388,305 | `f2f2db403a9bf4dd89359aed243b8b9e5eb8789b02dc727277adfbe4d9db73a9` |
| `latent_input.onnx` | 131,537 | `bc76e544854c1fc25169b2c5161f2c087c8f66da3396c7845a248b3a7f4681ce` |
| `tokenizer.model` | 73,639 | `33f5bc407cab4d5277fee30cd880bb637f5d59a2e699938864e166caca95a361` (identical to the upstream SentencePiece file) |
| `athina.state.safetensors` | 6,932,280 | `8a65cf24f476009c0618b4945ca37808616e683c423e3f3d5bce13494df3ca4c` |
| `manifest.json` | 3,036 | `f0891cd30f89108234566ecbc55ca3a161c402e138ec744564bcf9f92854769a` |

Total ≈ 406 MB. **Verify every file against these hashes before use** (the app does so natively and refuses a mismatch). Pin a **commit revision** instead of `main` when downloading; the revision used by the app is recorded in its source.

```bash
# verify a downloaded folder (Linux/macOS)
sha256sum -c <<'EOF'
4ce2e2f501d19adae8a2760287bf04f61ecb6fcb3b3a8fb39c362e13ab5bf127  flow_lm_main.onnx
779de8503d1f1cde48811e1c89bf2a33aac3a080828c47200b77edf6ff96f964  flow_net.onnx
c42e84ae52eb2e1614c5c9c53b35ac61160ee1e5abbff556699c77c25052ebdd  mimi_decoder.onnx
f2f2db403a9bf4dd89359aed243b8b9e5eb8789b02dc727277adfbe4d9db73a9  text_conditioner.onnx
bc76e544854c1fc25169b2c5161f2c087c8f66da3396c7845a248b3a7f4681ce  latent_input.onnx
33f5bc407cab4d5277fee30cd880bb637f5d59a2e699938864e166caca95a361  tokenizer.model
8a65cf24f476009c0618b4945ca37808616e683c423e3f3d5bce13494df3ca4c  athina.state.safetensors
f0891cd30f89108234566ecbc55ca3a161c402e138ec744564bcf9f92854769a  manifest.json
EOF
```

## The graphs and how to run them

Exported with `torch.onnx.export` (legacy TorchScript exporter, opset 17, constant folding), from PyPI `pocket-tts` 4.0.1 and PyTorch; FP32; 40 standard operators, no custom ops, no `Loop`/`If`.

| Graph | Role |
| --- | --- |
| `text_conditioner` | token ids `[1,N]` → embeddings `[1,N,1024]` |
| `latent_input` | previous latent `[1,1,32]` (NaN = start) → backbone input `[1,1,1024]` |
| `flow_lm_main` | 6-layer causal transformer with explicit KV tensors (`past_i` → `present_i`); `S>1` = prefill (text, voice), `S=1` = one step; outputs `cond` and `eos_logit` |
| `flow_net` | one flow-head (LSD) evaluation |
| `mimi_decoder` | latents → 24 kHz audio, streaming conv / conv-transpose / transformer state explicit |

`manifest.json` lists the graph inputs/outputs and the Mimi state layout. The host loop (sampling, EOS rule, chunking) is **not** part of the graphs: tokenize with the included SentencePiece model (capitalise the first letter, no appended punctuation, keep the Greek question mark `;`, chunks of ≤ 50 tokens), load the voice state from `athina.state.safetensors` (per layer a `cache` `[2,1,cap,16,64]` f32 and an `offset`), prefill text, then per frame: `latent_input` → `flow_lm_main` → one `flow_net` step with noise `N(0, √temperature)` → latent; stop at `eos_logit > −4` (after ≥ 6 frames) plus a few frames; decode with `mimi_decoder` (fresh state per chunk), 1920 samples per frame, 24 kHz mono. The app uses **temperature 0.2** by default (0.3 is the upstream default).

## Validation

Validated against the PyTorch reference of the *original* checkpoint (not against other ONNX files):
- per-graph maximum absolute error vs the PyTorch wrappers ≤ 4.3×10⁻⁵ (`text_conditioner` bit-exact; `flow_lm_main` cond ≤ 1×10⁻⁶; `flow_net` 2.3×10⁻⁶; `mimi_decoder` ≤ 1.4×10⁻⁶);
- end to end at temperature 0 on Greek test sentences: identical token ids, EOS positions and audio lengths; audio SNR 62–95 dB on single-chunk sentences and 38 dB on a two-chunk 11 s sentence (the autoregressive loop amplifies 1e-6 float differences; not bit-exact);
- the pack was re-generated from the pinned upstream revision and reproduces the previous export byte for byte (all graph/tokenizer/manifest hashes identical).

## Voice

**Athina** — female, young adult, "clear and professional" (upstream description). Chosen after a blind listening comparison against Eleni and Katerina by the app's author. The voice is a *prompt state*; the model can imitate other voices but only this one is provided.

## Known limitations

- **Very short replies** (a few words) are the weakest case upstream and here; the app therefore never speaks a bare one-sentence reply when a longer true sentence is available.
- Quality is that of the upstream 6-layer model; it was not improved by the conversion. Questions rise weakly at the end; rare words can be misread; write numbers as words for best results.
- Not bit-exact with PyTorch (float summation order); intelligibility was equal in ASR round trips.
- Size and speed: ~0.4 GB of RAM while loaded; on an x86_64 Android emulator real-time factor ≈ 0.6–1.0 (cold model load 1–5 s once files are cached), desktop CPU ≈ 0.3. Not tuned for low-end phones; INT8 was not tried.
- No voice cloning (the encoder is not included).
